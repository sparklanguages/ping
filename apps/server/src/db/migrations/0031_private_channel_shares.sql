ALTER TABLE "audit_event" ADD COLUMN "thread_id" uuid;--> statement-breakpoint

-- Shared Threads in Private channels (#221, ADR 0015). Hand-written after the generated DDL.
--
-- The visibility rule stays as it is: Public, or you're a member. What a share gives in a
-- Private channel is a set of permissive policies of its own, which Postgres combines with
-- the existing ones using OR. They're all TO ping_app, so ping_reader reaches none of it.

-- Policy helpers: the acting Staff member's live shares in Private channels, as Thread IDs and
-- as Channel IDs. Live means they aren't a member and the Channel isn't Archived. SECURITY
-- DEFINER, because a policy on channel that read thread_share would recurse; set-returning, so
-- a policy runs them once per statement (ADR 0005).
CREATE FUNCTION public.current_staff_private_shared_thread_ids() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog
  AS $$
    SELECT ts.thread_id
      FROM public.thread_share ts
      JOIN public.channel c ON c.id = ts.channel_id
      JOIN public.staff_member s ON s.id = ts.staff_id
     WHERE ts.staff_id = public.current_staff_id()
       AND s.deactivated_at IS NULL
       AND c.visibility = 'private'
       AND c.archived_at IS NULL
       AND NOT EXISTS (
         SELECT 1 FROM public.channel_member m
          WHERE m.channel_id = ts.channel_id AND m.staff_id = ts.staff_id
       )
  $$;--> statement-breakpoint
CREATE FUNCTION public.current_staff_private_shared_channel_ids() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog
  AS $$
    SELECT DISTINCT ts.channel_id
      FROM public.thread_share ts
     WHERE ts.staff_id = public.current_staff_id()
       AND ts.thread_id IN (SELECT public.current_staff_private_shared_thread_ids())
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.current_staff_private_shared_thread_ids() FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.current_staff_private_shared_channel_ids() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.current_staff_private_shared_thread_ids() TO ping_app;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.current_staff_private_shared_channel_ids() TO ping_app;--> statement-breakpoint

-- The Channel's details and its members: read only.
CREATE POLICY channel_shared_select ON "channel" FOR SELECT TO ping_app
  USING (id = ANY (ARRAY(SELECT public.current_staff_private_shared_channel_ids())));--> statement-breakpoint
CREATE POLICY channel_member_shared_select ON "channel_member" FOR SELECT TO ping_app
  USING (channel_id = ANY (ARRAY(SELECT public.current_staff_private_shared_channel_ids())));--> statement-breakpoint

-- The Thread itself. No INSERT: nobody outside a Private channel starts a Thread in it.
CREATE POLICY thread_shared_select ON "thread" FOR SELECT TO ping_app
  USING (id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids())));--> statement-breakpoint
CREATE POLICY thread_shared_update ON "thread" FOR UPDATE TO ping_app
  USING (id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids())))
  WITH CHECK (id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids())));--> statement-breakpoint
CREATE POLICY thread_shared_delete ON "thread" FOR DELETE TO ping_app
  USING (
    id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids()))
    AND author_id = (SELECT public.current_staff_id())
  );--> statement-breakpoint

-- Its Thread Responses. They change only their own: a company Admin's power over other
-- people's posts takes membership here.
CREATE POLICY thread_response_shared_select ON "thread_response" FOR SELECT TO ping_app
  USING (thread_id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids())));--> statement-breakpoint
CREATE POLICY thread_response_shared_insert ON "thread_response" FOR INSERT TO ping_app
  WITH CHECK (
    thread_id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids()))
    AND author_id = (SELECT public.current_staff_id())
  );--> statement-breakpoint
CREATE POLICY thread_response_shared_update ON "thread_response" FOR UPDATE TO ping_app
  USING (
    thread_id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids()))
    AND author_id = (SELECT public.current_staff_id())
  )
  WITH CHECK (
    thread_id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids()))
    AND author_id = (SELECT public.current_staff_id())
  );--> statement-breakpoint

-- Reactions, Mentions and Attachments sit on the Thread or on one of its Thread Responses. A
-- row on a Thread Response names no Thread, so the policy finds it. The outer columns are
-- qualified: a bare one inside a subquery would be the subquery's own.
CREATE POLICY reaction_shared_select ON "reaction" FOR SELECT TO ping_app
  USING (
    reaction.thread_id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids()))
    OR reaction.thread_response_id IN (
      SELECT r.id FROM public.thread_response r
       WHERE r.thread_id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids()))
    )
  );--> statement-breakpoint
CREATE POLICY reaction_shared_insert ON "reaction" FOR INSERT TO ping_app
  WITH CHECK (
    staff_id = (SELECT public.current_staff_id())
    AND (
    reaction.thread_id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids()))
    OR reaction.thread_response_id IN (
      SELECT r.id FROM public.thread_response r
       WHERE r.thread_id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids()))
    )
    )
  );--> statement-breakpoint
-- Other people's too, because deleting a Thread Response clears its reactions. The
-- restrictive reaction_delete_own_or_deleted_target still says when.
CREATE POLICY reaction_shared_delete ON "reaction" FOR DELETE TO ping_app
  USING (
    reaction.thread_id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids()))
    OR reaction.thread_response_id IN (
      SELECT r.id FROM public.thread_response r
       WHERE r.thread_id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids()))
    )
  );--> statement-breakpoint

CREATE POLICY mention_shared_select ON "mention" FOR SELECT TO ping_app
  USING (
    mention.thread_id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids()))
    OR mention.thread_response_id IN (
      SELECT r.id FROM public.thread_response r
       WHERE r.thread_id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids()))
    )
  );--> statement-breakpoint
-- Only on their own posts. The restrictive policies on editable posts let any Admin through,
-- so these can't lean on them.
CREATE POLICY mention_shared_insert ON "mention" FOR INSERT TO ping_app
  WITH CHECK (
    mention.thread_id IN (
      SELECT t.id FROM public.thread t
       WHERE t.id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids()))
         AND t.author_id = (SELECT public.current_staff_id())
    )
    OR mention.thread_response_id IN (
      SELECT r.id FROM public.thread_response r
       WHERE r.thread_id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids()))
         AND r.author_id = (SELECT public.current_staff_id())
    )
  );--> statement-breakpoint
CREATE POLICY mention_shared_delete ON "mention" FOR DELETE TO ping_app
  USING (
    mention.thread_id IN (
      SELECT t.id FROM public.thread t
       WHERE t.id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids()))
         AND t.author_id = (SELECT public.current_staff_id())
    )
    OR mention.thread_response_id IN (
      SELECT r.id FROM public.thread_response r
       WHERE r.thread_id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids()))
         AND r.author_id = (SELECT public.current_staff_id())
    )
  );--> statement-breakpoint

CREATE POLICY attachment_shared_select ON "attachment" FOR SELECT TO ping_app
  USING (
    attachment.thread_id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids()))
    OR attachment.thread_response_id IN (
      SELECT r.id FROM public.thread_response r
       WHERE r.thread_id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids()))
    )
  );--> statement-breakpoint
-- Attach their own pending file to their own post, and remove a file they added.
CREATE POLICY attachment_shared_attach ON "attachment" FOR UPDATE TO ping_app
  USING (
    channel_id IS NULL
    AND uploader_id = (SELECT public.current_staff_id())
  )
  WITH CHECK (
    uploader_id = (SELECT public.current_staff_id())
    AND (
    attachment.thread_id IN (
      SELECT t.id FROM public.thread t
       WHERE t.id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids()))
         AND t.author_id = (SELECT public.current_staff_id())
    )
    OR attachment.thread_response_id IN (
      SELECT r.id FROM public.thread_response r
       WHERE r.thread_id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids()))
         AND r.author_id = (SELECT public.current_staff_id())
         AND r.deleted_at IS NULL
    )
    )
  );--> statement-breakpoint
CREATE POLICY attachment_shared_remove ON "attachment" FOR UPDATE TO ping_app
  USING (
    removed_at IS NULL
    AND uploader_id = (SELECT public.current_staff_id())
    AND (
    attachment.thread_id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids()))
    OR attachment.thread_response_id IN (
      SELECT r.id FROM public.thread_response r
       WHERE r.thread_id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids()))
    )
    )
  )
  WITH CHECK (
    removed_at IS NOT NULL
    AND removed_by = (SELECT public.current_staff_id())
    AND uploader_id = (SELECT public.current_staff_id())
    AND (
    attachment.thread_id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids()))
    OR attachment.thread_response_id IN (
      SELECT r.id FROM public.thread_response r
       WHERE r.thread_id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids()))
    )
    )
  );--> statement-breakpoint

-- Their own Ping on the Thread, and their own Saved row for it.
CREATE POLICY ping_shared_own ON "ping" FOR ALL TO ping_app
  USING (
    staff_id = (SELECT public.current_staff_id())
    AND thread_id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids()))
  );--> statement-breakpoint
CREATE POLICY saved_thread_shared_own ON "saved_thread" FOR ALL TO ping_app
  USING (
    staff_id = (SELECT public.current_staff_id())
    AND thread_id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids()))
  );--> statement-breakpoint

-- Who the Thread is shared with. Being a company Admin adds nothing here.
CREATE POLICY thread_share_shared_select ON "thread_share" FOR SELECT TO ping_app
  USING (thread_id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids())));--> statement-breakpoint
CREATE POLICY thread_share_shared_delete ON "thread_share" FOR DELETE TO ping_app
  USING (
    thread_id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids()))
    AND (
      staff_id = (SELECT public.current_staff_id())
      OR shared_by = (SELECT public.current_staff_id())
      OR thread_id IN (
        SELECT t.id FROM public.thread t WHERE t.author_id = (SELECT public.current_staff_id())
      )
    )
  );--> statement-breakpoint
-- Share a Private channel's Thread, in your own name and only now, with an active Staff member
-- outside the Channel: as a member, or as someone it's shared with. Never with yourself.
CREATE POLICY thread_share_insert_private ON "thread_share" FOR INSERT TO ping_app
  WITH CHECK (
    shared_by = (SELECT public.current_staff_id())
    AND shared_at = now()
    AND staff_id <> (SELECT public.current_staff_id())
    AND (SELECT public.current_staff_is_active())
    AND channel_id IN (
      SELECT c.id FROM public.channel c
       WHERE c.visibility = 'private' AND c.archived_at IS NULL
    )
    AND EXISTS (
      SELECT 1 FROM public.staff_member s
       WHERE s.id = thread_share.staff_id
         AND s.joined_at IS NOT NULL
         AND s.deactivated_at IS NULL
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.channel_member m
       WHERE m.channel_id = thread_share.channel_id AND m.staff_id = thread_share.staff_id
    )
    AND (
      channel_id = ANY (ARRAY(SELECT public.current_staff_channel_ids()))
      OR thread_id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids()))
    )
  );--> statement-breakpoint

-- Anyone active can now be Mentioned in a Private channel too. A Mention gives no access, and
-- fan_out_pings Pings only those who can read the Thread.
DROP POLICY mention_insert_readable_staff ON "mention";--> statement-breakpoint
CREATE POLICY mention_insert_active_staff ON "mention" AS RESTRICTIVE FOR INSERT TO ping_app
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.staff_member s
       WHERE s.id = mention.staff_id AND s.joined_at IS NOT NULL AND s.deactivated_at IS NULL
    )
  );--> statement-breakpoint

-- The four functions below are redefinitions; grants and the pinned search_path carry over.

-- Who gets a Ping (0028's function): a share now counts in a Private channel as in a Public
-- one. Someone Mentioned in a Private channel without being added gets none.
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
           -- Reacting takes membership, or the Thread shared with you.
           AND (
             EXISTS (
               SELECT 1 FROM public.channel_member m
                WHERE m.channel_id = c.id AND m.staff_id = actor
             )
             OR EXISTS (
               SELECT 1 FROM public.thread_share ts
                WHERE ts.thread_id = target_thread_id AND ts.staff_id = actor
             )
           )
           AND (
             c.visibility = 'public'
             OR EXISTS (
               SELECT 1 FROM public.channel_member m
                WHERE m.channel_id = c.id AND m.staff_id = s.id
             )
             OR EXISTS (
               SELECT 1 FROM public.thread_share ts
                WHERE ts.thread_id = target_thread_id AND ts.staff_id = s.id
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
    -- Someone who isn't a member posts only in a Shared Thread. In a Public channel they
    -- also edit what they once wrote; in a Private one that takes the share too.
    IF NOT actor_belongs AND (is_new OR NOT target_public) AND NOT EXISTS (
      SELECT 1 FROM public.thread_share ts
       WHERE ts.thread_id = target_thread_id AND ts.staff_id = actor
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
          -- New Thread Responses: everyone the Thread is shared with.
          SELECT ts.staff_id
            FROM public.thread_share ts
           WHERE is_new
             AND target_response_id IS NOT NULL
             AND ts.thread_id = target_thread_id
          UNION
          -- New posts and edits: the newly Mentioned who can read the Thread.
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
               OR EXISTS (
                 SELECT 1 FROM public.thread_share ts
                  WHERE ts.thread_id = target_thread_id AND ts.staff_id = n.staff_id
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

-- Pinging someone just added (0029's function): in Private channels too.
CREATE OR REPLACE FUNCTION public.ping_newly_shared(target_thread_id uuid) RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog
  AS $$
  DECLARE
    actor uuid := public.current_staff_id();
    bumped integer;
  BEGIN
    IF actor IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.staff_member WHERE id = actor AND deactivated_at IS NULL
    ) THEN
      RETURN 0;
    END IF;

    -- The same queue as fan_out_pings, and for the same reason.
    PERFORM pg_advisory_xact_lock(hashtext('ping.fan_out'), hashtext(target_thread_id::text));

    INSERT INTO public.ping (staff_id, thread_id, channel_id)
      SELECT ts.staff_id, ts.thread_id, ts.channel_id
        FROM public.thread_share ts
        JOIN public.staff_member s ON s.id = ts.staff_id
       WHERE ts.thread_id = target_thread_id
         AND ts.shared_by = actor
         AND ts.shared_at = now()
         AND ts.staff_id <> actor
         AND s.joined_at IS NOT NULL
         AND s.deactivated_at IS NULL
         AND NOT EXISTS (
           SELECT 1 FROM public.channel_member m
            WHERE m.channel_id = ts.channel_id AND m.staff_id = ts.staff_id
         )
    ON CONFLICT (staff_id, thread_id) DO UPDATE
      SET count = public.ping.count + 1, last_at = now();
    GET DIAGNOSTICS bumped = ROW_COUNT;
    RETURN bumped;
  END
  $$;--> statement-breakpoint

-- The losing-access clean-up (0028's function). It no longer deletes shares: one member leaving
-- a Private channel would end everyone else's. People outside keep their Ping and Saved rows
-- for Threads still shared with them. It counts stored shares, not live ones, so nothing is
-- lost while the Channel is Archived. The server also calls it after unsharing.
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
       )
       AND NOT EXISTS (
         SELECT 1 FROM public.thread_share ts
          WHERE ts.thread_id = st.thread_id AND ts.staff_id = st.staff_id
       );

    DELETE FROM public.ping p
     WHERE p.channel_id = target_channel_id
       AND NOT EXISTS (
         SELECT 1 FROM public.channel_member m
          WHERE m.channel_id = target_channel_id AND m.staff_id = p.staff_id
       )
       AND NOT EXISTS (
         SELECT 1 FROM public.thread_share ts
          WHERE ts.thread_id = p.thread_id AND ts.staff_id = p.staff_id
       );
    GET DIAGNOSTICS dropped = ROW_COUNT;
    RETURN dropped;
  END
  $$;--> statement-breakpoint

-- Turning a Channel Private (0015's function) now deletes its shares, members' unused ones
-- included. Someone who added themself while it was Public must not get back in.
CREATE OR REPLACE FUNCTION public.make_channel_private(target_channel_id uuid)
  RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog
  AS $$
  DECLARE
    actor uuid := public.current_staff_id();
    system_thread uuid;
  BEGIN
    IF actor IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.channel_member m
        JOIN public.staff_member s ON s.id = m.staff_id
       WHERE m.channel_id = target_channel_id AND m.staff_id = actor AND m.is_channel_admin
         AND s.deactivated_at IS NULL
    ) THEN
      RETURN NULL;
    END IF;

    UPDATE public.channel SET visibility = 'private'
     WHERE id = target_channel_id AND visibility = 'public' AND archived_at IS NULL;
    IF NOT FOUND THEN
      RETURN NULL;
    END IF;

    DELETE FROM public.thread_share WHERE channel_id = target_channel_id;

    INSERT INTO public.thread
        (channel_id, author_id, is_system, system_kind, system_payload, title, body, body_text)
      VALUES (
        target_channel_id, NULL, true, 'channel_made_private',
        jsonb_build_object('staffId', actor),
        'This Channel was made Private',
        '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Only its members can find and read it now. Everyone else lost access to it."}]}]}'::jsonb,
        'Only its members can find and read it now. Everyone else lost access to it.'
      )
      RETURNING id INTO system_thread;

    INSERT INTO public.ping (staff_id, thread_id, channel_id)
      SELECT m.staff_id, system_thread, target_channel_id
        FROM public.channel_member m
        JOIN public.staff_member s ON s.id = m.staff_id
       WHERE m.channel_id = target_channel_id
         AND m.staff_id <> actor
         AND s.joined_at IS NOT NULL
         AND s.deactivated_at IS NULL;

    RETURN system_thread;
  END
  $$;--> statement-breakpoint

-- For the same reason, the shares Private channels hold today go. Nobody chose them for a
-- Private channel.
DELETE FROM "thread_share" ts USING "channel" c
 WHERE c.id = ts.channel_id AND c.visibility = 'private';
