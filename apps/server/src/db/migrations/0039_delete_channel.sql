ALTER TABLE "audit_event" ADD COLUMN "channel_name" text;--> statement-breakpoint
ALTER TABLE "audit_event" ADD CONSTRAINT "audit_event_channel_name_when_deleted" CHECK (("audit_event"."kind" = 'channel_deleted') = ("audit_event"."channel_name" is not null));--> statement-breakpoint

-- Company Admins delete a Channel (#223). Hand-written after the generated DDL. ping_app has no
-- DELETE grant on channel and can't touch other people's rows in it, so this function is the
-- only way.
--
-- Who may (permissions.md › Channels): an active company Admin, on a Public channel or on a
-- Private one they're a member of, Archived or not. Viewing a Private channel, or having one of
-- its Threads shared with them, isn't enough. The server decides first, but any ping_app
-- connection can call this, so it guards itself on app.staff_id with the same rule.
--
-- One fixed job, in the request's transaction: queue every file in the Channel for deletion,
-- record the deletion with the Channel's name, and delete the Channel. Its Threads take their
-- Thread Responses, reactions, Mentions, Attachments, Pings, Saved entries and shares with them,
-- by cascade. Returns whether it deleted anything.
CREATE FUNCTION public.delete_channel(target_channel_id uuid) RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog
  AS $$
  DECLARE
    actor uuid := public.current_staff_id();
    deleted_name text;
  BEGIN
    IF actor IS NULL OR NOT public.current_staff_is_admin() THEN
      RETURN false;
    END IF;

    -- Starting a Thread updates the Channel's row (thread_assign_number), so this waits for
    -- those under way and holds off new ones.
    SELECT c.name INTO deleted_name
      FROM public.channel c
     WHERE c.id = target_channel_id
       AND (
         c.visibility = 'public' OR EXISTS (
           SELECT 1 FROM public.channel_member m
            WHERE m.channel_id = c.id AND m.staff_id = actor
         )
       )
       FOR UPDATE OF c;
    IF NOT FOUND THEN
      RETURN false;
    END IF;

    -- The same for posting in its Threads, which locks the Thread first. Without it, an
    -- Attachment posted between queueing the files and deleting its row would leave its file
    -- behind for good.
    PERFORM 1 FROM public.thread t
      WHERE t.channel_id = target_channel_id ORDER BY t.id FOR UPDATE;

    -- Files of removed Attachments may have been deleted already. Deleting one again is harmless.
    INSERT INTO public.pending_file_deletion (object_key)
      SELECT a.object_key FROM public.attachment a WHERE a.channel_id = target_channel_id
      ON CONFLICT DO NOTHING;

    INSERT INTO public.audit_event (actor_id, kind, channel_id, channel_name)
      VALUES (actor, 'channel_deleted', target_channel_id, deleted_name);

    DELETE FROM public.section_channel WHERE channel_id = target_channel_id;
    DELETE FROM public.channel_member WHERE channel_id = target_channel_id;
    DELETE FROM public.thread WHERE channel_id = target_channel_id;
    DELETE FROM public.channel WHERE id = target_channel_id;
    RETURN true;
  END
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.delete_channel(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.delete_channel(uuid) TO ping_app;--> statement-breakpoint

-- Nothing is left of a deleted Channel but its record, so only delete_channel writes one. The
-- function runs as the owner, so this doesn't hold it back.
CREATE POLICY audit_event_no_forged_deletion ON "audit_event" AS RESTRICTIVE FOR INSERT TO ping_app
  WITH CHECK (kind <> 'channel_deleted');--> statement-breakpoint

-- As in 0037, but it takes the membership lock of each of the person's Channels first.
CREATE OR REPLACE FUNCTION public.deactivate_staff_member(target uuid)
  RETURNS TABLE (channel_id uuid, promoted_staff_id uuid, archived boolean, shared_with uuid[])
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog
  AS $$
  #variable_conflict use_column
  DECLARE
    actor uuid := public.current_staff_id();
    lost record;
    promoted uuid;
    was_archived boolean;
    member_of uuid;
  BEGIN
    IF actor IS NULL
      OR NOT EXISTS (
        SELECT 1 FROM public.staff_member a
         WHERE a.id = actor AND a.role = 'admin' AND a.deactivated_at IS NULL
      )
      OR NOT EXISTS (
        SELECT 1 FROM public.staff_member t
         WHERE t.id = target AND t.deactivated_by = actor AND t.deactivated_at = now()
      )
    THEN
      RAISE EXCEPTION 'deactivate_staff_member refused: app.staff_id must be an active Admin who Deactivated this Staff member in this transaction';
    END IF;

    -- Each of their Channels' membership lock (lock-channel-membership.ts), before touching
    -- anything in them. Deleting a Channel takes it, then the Channel, then its Pings, which is
    -- the other way round from here: without this, the two could deadlock.
    FOR member_of IN
      SELECT m.channel_id FROM public.channel_member m
       WHERE m.staff_id = target ORDER BY m.channel_id
    LOOP
      PERFORM pg_advisory_xact_lock(
        hashtext('ping.channel_membership'), hashtext(member_of::text));
    END LOOP;

    -- Their Pings, Saved list and Section placement go with their access
    -- (data-model.md › The clean-up routine). Reactivating them back-fills nothing.
    DELETE FROM public.ping p WHERE p.staff_id = target;
    DELETE FROM public.saved_thread st WHERE st.staff_id = target;
    DELETE FROM public.saved_thread_response sr WHERE sr.staff_id = target;
    DELETE FROM public.section_channel sc WHERE sc.staff_id = target;

    FOR lost IN
      SELECT m.channel_id AS id, m.is_channel_admin, c.archived_at
        FROM public.channel_member m
        JOIN public.channel c ON c.id = m.channel_id
       WHERE m.staff_id = target
       ORDER BY m.channel_id
    LOOP
      promoted := NULL;
      was_archived := false;

      IF lost.is_channel_admin AND NOT EXISTS (
        SELECT 1 FROM public.channel_member m
          JOIN public.staff_member s ON s.id = m.staff_id
         WHERE m.channel_id = lost.id AND m.is_channel_admin AND s.deactivated_at IS NULL
      ) THEN
        SELECT m.staff_id INTO promoted
          FROM public.channel_member m
          JOIN public.staff_member s ON s.id = m.staff_id
         WHERE m.channel_id = lost.id AND s.deactivated_at IS NULL
         ORDER BY m.joined_at, s.created_at, s.id
         LIMIT 1;
        IF promoted IS NOT NULL THEN
          UPDATE public.channel_member m SET is_channel_admin = true
           WHERE m.channel_id = lost.id AND m.staff_id = promoted;
        END IF;
      END IF;

      IF lost.archived_at IS NULL AND NOT EXISTS (
        SELECT 1 FROM public.channel_member m
          JOIN public.staff_member s ON s.id = m.staff_id
         WHERE m.channel_id = lost.id AND s.deactivated_at IS NULL
      ) THEN
        UPDATE public.channel c SET archived_at = now(), archived_by = actor WHERE c.id = lost.id;
        was_archived := true;
      END IF;

      IF promoted IS NOT NULL OR was_archived THEN
        channel_id := lost.id;
        promoted_staff_id := promoted;
        archived := was_archived;
        shared_with := ARRAY(
          SELECT DISTINCT ts.staff_id
            FROM public.thread_share ts
            JOIN public.channel c ON c.id = ts.channel_id
           WHERE was_archived
             AND ts.channel_id = lost.id
             AND c.visibility = 'private'
             AND NOT EXISTS (
               SELECT 1 FROM public.channel_member m
                WHERE m.channel_id = ts.channel_id AND m.staff_id = ts.staff_id
             )
        );
        RETURN NEXT;
      END IF;
    END LOOP;
  END
  $$;
