CREATE INDEX "audit_event_private_opening_idx" ON "audit_event" USING btree ("actor_id","channel_id","created_at") WHERE "audit_event"."kind" = 'admin_opened_private_channel';--> statement-breakpoint

-- Company Admins read Private channels they aren't in (#131, ADR 0015). Hand-written after the
-- generated DDL.
--
-- The visibility rule stays as it is. This exception is one read-only policy per table, all
-- TO ping_app, so ping_reader reaches none of it. It's off until open_private_channel opens one
-- Channel for one transaction, and it never opens without a record in audit_event.

-- Policy helper: the Channel this transaction opened, for an active Admin with a record of
-- opening it in the last 24 hours. The setting alone gives nothing: any code can set it.
-- SECURITY DEFINER because ping_app can't read audit_event; set-returning, so a policy runs it
-- once per statement (ADR 0005). A record may be later than now(), which is when the
-- transaction began: another request can have written it while this one waited.
CREATE FUNCTION public.current_staff_opened_channel_ids() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog
  AS $$
    SELECT c.id
      FROM public.channel c
     WHERE c.id = nullif(current_setting('app.opened_channel_id', true), '')::uuid
       AND c.visibility = 'private'
       AND public.current_staff_is_admin()
       AND EXISTS (
         SELECT 1 FROM public.audit_event e
          WHERE e.kind = 'admin_opened_private_channel'
            AND e.actor_id = public.current_staff_id()
            AND e.channel_id = c.id
            AND e.created_at > now() - interval '24 hours'
       )
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.current_staff_opened_channel_ids() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.current_staff_opened_channel_ids() TO ping_app;--> statement-breakpoint

-- That record now opens a Channel, so only open_private_channel writes it: ping_app could
-- otherwise insert one itself, dated years ahead. The function runs as the owner, so this
-- doesn't hold it back.
CREATE POLICY audit_event_no_forged_opening ON "audit_event" AS RESTRICTIVE FOR INSERT TO ping_app
  WITH CHECK (kind <> 'admin_opened_private_channel');--> statement-breakpoint

-- System function: opens a Private channel for the acting Admin, who isn't a member, until the
-- transaction ends, and records it unless they've opened it in the last 24 hours. Returns
-- whether it's open. A page asks for several things at once, so the lock keeps that to one
-- record; it's only taken when there is none yet.
CREATE FUNCTION public.open_private_channel(target_channel_id uuid) RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog
  AS $$
  DECLARE
    actor uuid := public.current_staff_id();
  BEGIN
    IF NOT public.current_staff_is_admin() OR NOT EXISTS (
      SELECT 1 FROM public.channel c
       WHERE c.id = target_channel_id
         AND c.visibility = 'private'
         AND NOT EXISTS (
           SELECT 1 FROM public.channel_member m
            WHERE m.channel_id = c.id AND m.staff_id = actor
         )
    ) THEN
      RETURN false;
    END IF;

    PERFORM set_config('app.opened_channel_id', target_channel_id::text, true);
    IF EXISTS (SELECT 1 FROM public.current_staff_opened_channel_ids()) THEN
      RETURN true;
    END IF;

    PERFORM pg_advisory_xact_lock(
      hashtext('channel.open_private'), hashtext(actor::text || target_channel_id::text)
    );
    IF NOT EXISTS (SELECT 1 FROM public.current_staff_opened_channel_ids()) THEN
      INSERT INTO public.audit_event (actor_id, kind, channel_id)
        VALUES (actor, 'admin_opened_private_channel', target_channel_id);
    END IF;
    RETURN true;
  END
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.open_private_channel(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.open_private_channel(uuid) TO ping_app;--> statement-breakpoint

-- System function: the same, for a link that names only an Attachment. Row-level security hides
-- its row until the Channel is open, so this finds the Channel. It answers false alike for a
-- file that doesn't exist, one that isn't showing any more, and anyone who isn't an Admin.
CREATE FUNCTION public.open_private_channel_of_attachment(target_attachment_id uuid)
  RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog
  AS $$
  DECLARE
    target_channel uuid;
  BEGIN
    IF NOT public.current_staff_is_admin() THEN
      RETURN false;
    END IF;
    SELECT a.channel_id INTO target_channel
      FROM public.attachment a
      LEFT JOIN public.thread_response r ON r.id = a.thread_response_id
     WHERE a.id = target_attachment_id AND a.removed_at IS NULL AND r.deleted_at IS NULL;
    IF target_channel IS NULL THEN
      RETURN false;
    END IF;
    RETURN public.open_private_channel(target_channel);
  END
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.open_private_channel_of_attachment(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.open_private_channel_of_attachment(uuid) TO ping_app;--> statement-breakpoint

-- System function: the "See Private channels" list, for an active Admin: every Private channel's
-- name and members, Archived ones and their own included. It opens none of them and records
-- nothing.
CREATE FUNCTION public.list_private_channels()
  RETURNS TABLE (id uuid, name text, is_archived boolean, is_member boolean, members jsonb)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog
  AS $$
    SELECT c.id, c.name, c.archived_at IS NOT NULL,
           EXISTS (
             SELECT 1 FROM public.channel_member m
              WHERE m.channel_id = c.id AND m.staff_id = public.current_staff_id()
           ),
           coalesce((
             SELECT jsonb_agg(
                      jsonb_build_object(
                        'staffId', s.id, 'name', u.name,
                        'isDeactivated', s.deactivated_at IS NOT NULL
                      )
                      ORDER BY s.deactivated_at IS NOT NULL, u.name, s.id
                    )
               FROM public.channel_member m
               JOIN public.staff_member s ON s.id = m.staff_id
               JOIN public."user" u ON u.id = s.id
              WHERE m.channel_id = c.id
           ), '[]'::jsonb)
      FROM public.channel c
     WHERE c.visibility = 'private' AND public.current_staff_is_admin()
     ORDER BY c.name, c.id
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.list_private_channels() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.list_private_channels() TO ping_app;--> statement-breakpoint

-- What an open Channel shows: read only, and nothing personal (ping, saved_thread,
-- saved_thread_response). The catalog
-- guard fails if a policy that calls the helper is anything but SELECT, for ping_app alone.
CREATE POLICY channel_admin_view ON "channel" FOR SELECT TO ping_app
  USING (id = ANY (ARRAY(SELECT public.current_staff_opened_channel_ids())));--> statement-breakpoint
CREATE POLICY channel_member_admin_view ON "channel_member" FOR SELECT TO ping_app
  USING (channel_id = ANY (ARRAY(SELECT public.current_staff_opened_channel_ids())));--> statement-breakpoint
CREATE POLICY thread_admin_view ON "thread" FOR SELECT TO ping_app
  USING (channel_id = ANY (ARRAY(SELECT public.current_staff_opened_channel_ids())));--> statement-breakpoint
CREATE POLICY thread_response_admin_view ON "thread_response" FOR SELECT TO ping_app
  USING (channel_id = ANY (ARRAY(SELECT public.current_staff_opened_channel_ids())));--> statement-breakpoint
CREATE POLICY reaction_admin_view ON "reaction" FOR SELECT TO ping_app
  USING (channel_id = ANY (ARRAY(SELECT public.current_staff_opened_channel_ids())));--> statement-breakpoint
CREATE POLICY mention_admin_view ON "mention" FOR SELECT TO ping_app
  USING (channel_id = ANY (ARRAY(SELECT public.current_staff_opened_channel_ids())));--> statement-breakpoint
CREATE POLICY thread_share_admin_view ON "thread_share" FOR SELECT TO ping_app
  USING (channel_id = ANY (ARRAY(SELECT public.current_staff_opened_channel_ids())));--> statement-breakpoint
-- A pending Attachment has no Channel, so this never matches one.
CREATE POLICY attachment_admin_view ON "attachment" FOR SELECT TO ping_app
  USING (channel_id = ANY (ARRAY(SELECT public.current_staff_opened_channel_ids())));--> statement-breakpoint

-- Queueing a file for deletion (0035's policy) let anyone queue the files on a Thread they
-- started, and counted on the thread policies to hide it once they'd left a Private channel. An
-- Admin who opens that Channel sees it again, so both cases now name the Channels, and a share
-- names the Thread.
DROP POLICY pending_file_deletion_insert ON "pending_file_deletion";--> statement-breakpoint
CREATE POLICY pending_file_deletion_insert ON "pending_file_deletion" FOR INSERT TO ping_app
  WITH CHECK (
    (SELECT public.current_staff_is_active())
    AND object_key IN (
      WITH deletable_thread AS (
        SELECT t.id FROM public.thread t
         WHERE (
             (
               t.author_id = (SELECT public.current_staff_id())
               OR (SELECT public.current_staff_is_admin())
             )
             AND (
               t.channel_id = ANY (ARRAY(SELECT public.current_staff_channel_ids()))
               OR t.channel_id IN (SELECT c.id FROM public.channel c WHERE c.visibility = 'public')
             )
           )
           OR (
             t.author_id = (SELECT public.current_staff_id())
             AND t.id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids()))
           )
      )
      SELECT a.object_key FROM public.attachment a
       WHERE (a.removed_at = now() AND a.removed_by = (SELECT public.current_staff_id()))
          OR a.thread_id IN (SELECT d.id FROM deletable_thread d)
          OR a.thread_response_id IN (
            SELECT r.id FROM public.thread_response r
             WHERE (r.deleted_at = now() AND r.deleted_by = (SELECT public.current_staff_id()))
                OR r.thread_id IN (SELECT d.id FROM deletable_thread d)
          )
    )
  );--> statement-breakpoint

-- "Make me Channel admin" (0006's function) now works in a Private channel too, Archived or not,
-- so that a stranded one can be recovered: for the acting Admin only, and only to appoint. In a
-- Public channel nothing changes. In a Private one it writes its own audit records, so nobody
-- steps in without one. The route still records Public ones: the release before this one does
-- too, and runs on this schema for a while. The grants and the pinned search_path carry over.
CREATE OR REPLACE FUNCTION public.admin_set_channel_admin(
  target_channel_id uuid,
  target_staff_id uuid,
  make_channel_admin boolean
) RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog
  AS $$
  DECLARE
    actor uuid := public.current_staff_id();
    was_member boolean;
    is_private boolean;
  BEGIN
    IF NOT public.current_staff_is_admin() THEN
      RETURN false;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.channel
       WHERE id = target_channel_id
         AND (
           (visibility = 'public' AND archived_at IS NULL)
           OR (
             visibility = 'private'
             AND make_channel_admin
             AND target_staff_id = public.current_staff_id()
           )
         )
    ) THEN
      RETURN false;
    END IF;

    is_private := EXISTS (
      SELECT 1 FROM public.channel WHERE id = target_channel_id AND visibility = 'private'
    );
    IF make_channel_admin THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.staff_member
         WHERE id = target_staff_id AND joined_at IS NOT NULL AND deactivated_at IS NULL
      ) THEN
        RETURN false;
      END IF;
      was_member := EXISTS (
        SELECT 1 FROM public.channel_member
         WHERE channel_id = target_channel_id AND staff_id = target_staff_id
      );
      INSERT INTO public.channel_member (channel_id, staff_id, is_channel_admin)
        VALUES (target_channel_id, target_staff_id, true)
        ON CONFLICT (channel_id, staff_id) DO UPDATE SET is_channel_admin = true
        WHERE NOT public.channel_member.is_channel_admin;
      IF NOT FOUND THEN
        RETURN false;
      END IF;
      IF is_private AND NOT was_member THEN
        INSERT INTO public.audit_event (actor_id, kind, channel_id, target_staff_id)
          VALUES (actor, 'channel_member_added', target_channel_id, target_staff_id);
      END IF;
      IF is_private THEN
        INSERT INTO public.audit_event (actor_id, kind, channel_id, target_staff_id)
          VALUES (actor, 'channel_admin_appointed', target_channel_id, target_staff_id);
      END IF;
      RETURN true;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.channel_member m
        JOIN public.staff_member s ON s.id = m.staff_id
       WHERE m.channel_id = target_channel_id
         AND m.staff_id <> target_staff_id
         AND m.is_channel_admin
         AND s.deactivated_at IS NULL
    ) THEN
      RETURN false;
    END IF;
    UPDATE public.channel_member SET is_channel_admin = false
     WHERE channel_id = target_channel_id AND staff_id = target_staff_id AND is_channel_admin;
    RETURN FOUND;
  END
  $$;
