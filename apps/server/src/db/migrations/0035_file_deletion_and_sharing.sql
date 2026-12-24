-- Queueing and removing files, and Shared Threads when a Deactivation archives a Channel.
-- Written by hand: the schema doesn't change.

-- A file is queued for deletion only as part of what deletes it, by whoever may do that: its
-- Attachment or its Thread Response, marked in this transaction, or its whole Thread, whose
-- files are queued before its rows go. An uploader may also queue a file still pending. The
-- Admin case names the Channels they can read, so being able to see a Thread some other way
-- isn't enough.
DROP POLICY pending_file_deletion_insert ON "pending_file_deletion";--> statement-breakpoint
CREATE POLICY pending_file_deletion_insert ON "pending_file_deletion" FOR INSERT TO ping_app
  WITH CHECK (
    (SELECT public.current_staff_is_active())
    AND object_key IN (
      WITH deletable_thread AS (
        SELECT t.id FROM public.thread t
         WHERE t.author_id = (SELECT public.current_staff_id())
            OR (
              (SELECT public.current_staff_is_admin())
              AND (
                t.channel_id = ANY (ARRAY(SELECT public.current_staff_channel_ids()))
                OR t.channel_id IN (SELECT c.id FROM public.channel c WHERE c.visibility = 'public')
              )
            )
      )
      SELECT a.object_key FROM public.attachment a
       WHERE (a.channel_id IS NULL AND a.uploader_id = (SELECT public.current_staff_id()))
          OR (a.removed_at = now() AND a.removed_by = (SELECT public.current_staff_id()))
          OR a.thread_id IN (SELECT d.id FROM deletable_thread d)
          OR a.thread_response_id IN (
            SELECT r.id FROM public.thread_response r
             WHERE (r.deleted_at = now() AND r.deleted_by = (SELECT public.current_staff_id()))
                OR r.thread_id IN (SELECT d.id FROM deletable_thread d)
          )
    )
  );--> statement-breakpoint

-- The trigger that keeps an attached Attachment on its post also keeps a removal to attached
-- ones: a pending Attachment is attached first, under the attaching policies. A redefinition
-- of 0018's function.
CREATE OR REPLACE FUNCTION public.attachment_keep_target() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF OLD.channel_id IS NULL AND NEW.removed_at IS NOT NULL THEN
    RAISE EXCEPTION 'An Attachment is removed only once it''s attached';
  END IF;
  IF OLD.channel_id IS NOT NULL AND (
    NEW.channel_id IS DISTINCT FROM OLD.channel_id
    OR NEW.thread_id IS DISTINCT FROM OLD.thread_id
    OR NEW.thread_response_id IS DISTINCT FROM OLD.thread_response_id
  ) THEN
    RAISE EXCEPTION 'An attached Attachment can''t move to another post';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint

-- The Deactivation clean-up also answers who a Private channel it archives had Threads shared
-- with, outside the Channel, so the app can tell them: the Admin may not be able to see the
-- Channel. 0026's function otherwise. A new result column needs a drop, so the grants are
-- given again; the previous release names the columns it reads, so it still works.
DROP FUNCTION public.deactivate_staff_member(uuid);--> statement-breakpoint
CREATE FUNCTION public.deactivate_staff_member(target uuid)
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

    -- Their Pings, Saved Threads and Section placement go with their access
    -- (data-model.md › The clean-up routine). Reactivating them back-fills nothing.
    DELETE FROM public.ping p WHERE p.staff_id = target;
    DELETE FROM public.saved_thread st WHERE st.staff_id = target;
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
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.deactivate_staff_member(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.deactivate_staff_member(uuid) TO ping_app;
