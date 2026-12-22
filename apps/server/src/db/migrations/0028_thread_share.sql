CREATE TABLE "thread_share" (
	"thread_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"shared_by" uuid NOT NULL,
	"shared_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "thread_share_thread_id_staff_id_pk" PRIMARY KEY("thread_id","staff_id")
);
--> statement-breakpoint
ALTER TABLE "thread_share" ADD CONSTRAINT "thread_share_staff_id_staff_member_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff_member"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "thread_share" ADD CONSTRAINT "thread_share_shared_by_staff_member_id_fk" FOREIGN KEY ("shared_by") REFERENCES "public"."staff_member"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "thread_share" ADD CONSTRAINT "thread_share_thread_fk" FOREIGN KEY ("thread_id","channel_id") REFERENCES "public"."thread"("id","channel_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "thread_share_staff_id_idx" ON "thread_share" USING btree ("staff_id");--> statement-breakpoint

-- Shared Threads (#120, ADR 0014). Hand-written after the generated DDL, like 0013.
--
-- Row-level security: a Staff member reads and removes only their own shares, in Channels
-- they can read, with no Admin exception. The only share ping_app may add is the actor's
-- own, on a Thread they are starting in this transaction, in a Public channel they aren't
-- in. ping_app never updates one, and ping_reader gets nothing. Other people's rows go only
-- through clean_up_lost_access.
GRANT SELECT, INSERT, DELETE ON "thread_share" TO ping_app;--> statement-breakpoint
ALTER TABLE "thread_share" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "thread_share" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY thread_share_select_own ON "thread_share" FOR SELECT TO ping_app
  USING (
    staff_id = (SELECT public.current_staff_id())
    AND (SELECT public.current_staff_is_active())
    AND (
      channel_id = ANY (ARRAY(SELECT public.current_staff_channel_ids()))
      OR channel_id IN (SELECT c.id FROM public.channel c WHERE c.visibility = 'public')
    )
  );--> statement-breakpoint
CREATE POLICY thread_share_delete_own ON "thread_share" FOR DELETE TO ping_app
  USING (
    staff_id = (SELECT public.current_staff_id())
    AND (SELECT public.current_staff_is_active())
    AND (
      channel_id = ANY (ARRAY(SELECT public.current_staff_channel_ids()))
      OR channel_id IN (SELECT c.id FROM public.channel c WHERE c.visibility = 'public')
    )
  );--> statement-breakpoint
CREATE POLICY thread_share_insert_when_starting ON "thread_share" FOR INSERT TO ping_app
  WITH CHECK (
    staff_id = (SELECT public.current_staff_id())
    AND shared_by = (SELECT public.current_staff_id())
    AND (SELECT public.current_staff_is_active())
    AND channel_id IN (SELECT c.id FROM public.channel c WHERE c.visibility = 'public')
    AND channel_id <> ALL (ARRAY(SELECT public.current_staff_channel_ids()))
    AND thread_id IN (
      SELECT t.id FROM public.thread t
       WHERE t.author_id = (SELECT public.current_staff_id()) AND t.created_at = now()
    )
  );--> statement-breakpoint

-- Reacting now takes membership, or the Thread shared with you. A reaction on a Thread
-- Response names no Thread, so the policy finds it. reaction_visible still applies, so a
-- share in a Private channel gives nothing to someone who isn't in it. The outer thread_id
-- is qualified: a bare one inside a subquery would be the subquery's own.
DROP POLICY reaction_insert_as_member ON "reaction";--> statement-breakpoint
CREATE POLICY reaction_insert_as_member_or_shared ON "reaction" AS RESTRICTIVE FOR INSERT TO ping_app
  WITH CHECK (
    staff_id = (SELECT public.current_staff_id())
    AND (
      channel_id = ANY (ARRAY(SELECT public.current_staff_channel_ids()))
      OR reaction.thread_id IN (
        SELECT ts.thread_id FROM public.thread_share ts
         WHERE ts.staff_id = (SELECT public.current_staff_id())
      )
      OR reaction.thread_response_id IN (
        SELECT tr.id
          FROM public.thread_response tr
          JOIN public.thread_share ts ON ts.thread_id = tr.thread_id
         WHERE ts.staff_id = (SELECT public.current_staff_id())
      )
    )
  );--> statement-breakpoint

-- Who gets a Ping (product.md › Who gets a Ping). A redefinition of 0027's function; the
-- signature, grants and pinned search_path carry over. Three changes:
-- - Someone the Thread is shared with is Pinged for each new Thread Response in it.
-- - What they do there (starting it, Thread Responses, reactions, resolving and reopening)
--   Pings whoever a member's would.
-- - Saved no longer Pings anyone: it's only a bookmark.
CREATE OR REPLACE FUNCTION public.fan_out_pings(target_thread_id uuid, target_response_id uuid DEFAULT NULL)
  RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog
  AS $$
  DECLARE
    actor uuid := public.current_staff_id();
    target_channel uuid;
    is_new boolean;
    target_public boolean;
    actor_belongs boolean;
    bumped integer;
    target_author uuid;
    thread_author uuid;
  BEGIN
    IF actor IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.staff_member WHERE id = actor AND deactivated_at IS NULL
    ) THEN
      RETURN 0;
    END IF;

    -- One fan-out per Thread at a time. Two people reacting to each other would otherwise
    -- each hold their own Ping (cleared by reacting) and wait for the other's: a deadlock.
    -- So callers fan out first, then Acknowledge the actor's own Ping.
    PERFORM pg_advisory_xact_lock(hashtext('ping.fan_out'), hashtext(target_thread_id::text));

    IF target_response_id IS NULL THEN
      SELECT t.channel_id, t.created_at = now() INTO target_channel, is_new
        FROM public.thread t
       WHERE t.id = target_thread_id
         AND (
           (t.author_id = actor AND t.created_at = now())
           OR (t.edited_by = actor AND t.edited_at = now())
         );
    ELSE
      SELECT r.channel_id, r.created_at = now() INTO target_channel, is_new
        FROM public.thread_response r
       WHERE r.id = target_response_id AND r.thread_id = target_thread_id
         AND r.deleted_at IS NULL
         AND (
           (r.author_id = actor AND r.created_at = now())
           OR (r.edited_by = actor AND r.edited_at = now())
         );
    END IF;

    IF target_channel IS NULL THEN
      -- Not the actor's new post or edit, so perhaps a reaction they just added.
      IF target_response_id IS NULL THEN
        SELECT t.channel_id, t.author_id INTO target_channel, target_author
          FROM public.thread t
         WHERE t.id = target_thread_id
           AND EXISTS (
             SELECT 1 FROM public.reaction x
              WHERE x.thread_id = t.id AND x.staff_id = actor AND x.created_at = now()
           );
      ELSE
        SELECT r.channel_id, r.author_id, t.author_id
          INTO target_channel, target_author, thread_author
          FROM public.thread_response r
          JOIN public.thread t ON t.id = r.thread_id
         WHERE r.id = target_response_id AND r.thread_id = target_thread_id
           AND r.deleted_at IS NULL
           AND EXISTS (
             SELECT 1 FROM public.reaction x
              WHERE x.thread_response_id = r.id AND x.staff_id = actor AND x.created_at = now()
           );
      END IF;

      -- A null author (no reaction either, or a System thread) matches no one.
      INSERT INTO public.ping (staff_id, thread_id, channel_id)
        SELECT s.id, target_thread_id, target_channel
          FROM public.staff_member s
          JOIN public.channel c ON c.id = target_channel
         WHERE s.id IN (target_author, thread_author)
           AND s.id <> actor
           AND s.joined_at IS NOT NULL
           AND s.deactivated_at IS NULL
           -- Reacting takes membership, or the Thread shared with you in a Public channel.
           AND (
             EXISTS (
               SELECT 1 FROM public.channel_member m
                WHERE m.channel_id = c.id AND m.staff_id = actor
             )
             OR (
               c.visibility = 'public'
               AND EXISTS (
                 SELECT 1 FROM public.thread_share ts
                  WHERE ts.thread_id = target_thread_id AND ts.staff_id = actor
               )
             )
           )
           AND (
             c.visibility = 'public'
             OR EXISTS (
               SELECT 1 FROM public.channel_member m
                WHERE m.channel_id = c.id AND m.staff_id = s.id
             )
           )
        ON CONFLICT (staff_id, thread_id) DO UPDATE
          SET count = public.ping.count + 1, last_at = now();
      GET DIAGNOSTICS bumped = ROW_COUNT;
      RETURN bumped;
    END IF;

    SELECT c.visibility = 'public' INTO target_public
      FROM public.channel c WHERE c.id = target_channel;
    actor_belongs := EXISTS (
      SELECT 1 FROM public.channel_member m
       WHERE m.channel_id = target_channel AND m.staff_id = actor
    );
    -- Someone who isn't a member posts only in a Shared Thread, and edits what they once
    -- wrote, both only while the Channel is Public.
    IF NOT actor_belongs AND (
      NOT target_public
      OR (is_new AND NOT EXISTS (
        SELECT 1 FROM public.thread_share ts
         WHERE ts.thread_id = target_thread_id AND ts.staff_id = actor
      ))
    ) THEN
      RETURN 0;
    END IF;

    INSERT INTO public.ping (staff_id, thread_id, channel_id)
      SELECT recipient.staff_id, target_thread_id, target_channel
        FROM (
          -- New posts: every Channel member.
          SELECT m.staff_id
            FROM public.channel_member m
           WHERE is_new
             AND m.channel_id = target_channel
          UNION
          -- New Thread Responses: everyone the Thread is shared with, in a Public channel.
          SELECT ts.staff_id
            FROM public.thread_share ts
           WHERE is_new
             AND target_response_id IS NOT NULL
             AND target_public
             AND ts.thread_id = target_thread_id
          UNION
          -- New posts and edits: the newly Mentioned.
          SELECT n.staff_id
            FROM public.mention n
           WHERE (
               (target_response_id IS NULL AND n.thread_id = target_thread_id)
               OR n.thread_response_id = target_response_id
             )
             AND n.created_at = now()
             AND (
               target_public
               OR EXISTS (
                 SELECT 1 FROM public.channel_member m
                  WHERE m.channel_id = target_channel AND m.staff_id = n.staff_id
               )
             )
        ) recipient
        JOIN public.staff_member s ON s.id = recipient.staff_id
       WHERE recipient.staff_id <> actor
         AND s.joined_at IS NOT NULL
         AND s.deactivated_at IS NULL
      ON CONFLICT (staff_id, thread_id) DO UPDATE
        SET count = public.ping.count + 1, last_at = now();
    GET DIAGNOSTICS bumped = ROW_COUNT;
    RETURN bumped;
  END
  $$;--> statement-breakpoint

-- The losing-access clean-up now drops shares too, when the Channel is Private. A
-- redefinition of 0026's function; grants and the pinned search_path carry over.
--
-- data-model.md › The clean-up routine, worked from the Channel's current state:
-- - Section placement goes for everyone not in the Channel.
-- - A Private channel: everyone not in it also loses their Pings, Saved Threads and shares.
-- - A Public channel: Pings, Saved and shares stay, because they can still read it.
-- deactivate_staff_member leaves shares alone on purpose: they come back on reactivation.
CREATE OR REPLACE FUNCTION public.clean_up_lost_access(target_channel_id uuid)
  RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog
  AS $$
  DECLARE
    actor uuid := public.current_staff_id();
    is_private boolean;
    dropped integer;
  BEGIN
    IF actor IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.staff_member WHERE id = actor AND deactivated_at IS NULL
    ) THEN
      RETURN 0;
    END IF;

    SELECT c.visibility = 'private' INTO is_private
      FROM public.channel c WHERE c.id = target_channel_id;

    DELETE FROM public.section_channel sc
     WHERE sc.channel_id = target_channel_id
       AND NOT EXISTS (
         SELECT 1 FROM public.channel_member m
          WHERE m.channel_id = target_channel_id AND m.staff_id = sc.staff_id
       );

    IF NOT is_private THEN
      RETURN 0;
    END IF;

    DELETE FROM public.saved_thread st
     WHERE st.channel_id = target_channel_id
       AND NOT EXISTS (
         SELECT 1 FROM public.channel_member m
          WHERE m.channel_id = target_channel_id AND m.staff_id = st.staff_id
       );

    DELETE FROM public.thread_share ts
     WHERE ts.channel_id = target_channel_id
       AND NOT EXISTS (
         SELECT 1 FROM public.channel_member m
          WHERE m.channel_id = target_channel_id AND m.staff_id = ts.staff_id
       );

    DELETE FROM public.ping p
     WHERE p.channel_id = target_channel_id
       AND NOT EXISTS (
         SELECT 1 FROM public.channel_member m
          WHERE m.channel_id = target_channel_id AND m.staff_id = p.staff_id
       );
    GET DIAGNOSTICS dropped = ROW_COUNT;
    RETURN dropped;
  END
  $$;
