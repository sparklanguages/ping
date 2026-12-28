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
  WITH CHECK (kind <> 'channel_deleted');
