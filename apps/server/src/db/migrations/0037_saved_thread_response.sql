CREATE TABLE "saved_thread_response" (
	"staff_id" uuid NOT NULL,
	"thread_response_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"saved_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "saved_thread_response_staff_id_thread_response_id_pk" PRIMARY KEY("staff_id","thread_response_id")
);
--> statement-breakpoint
ALTER TABLE "saved_thread_response" ADD CONSTRAINT "saved_thread_response_staff_id_staff_member_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff_member"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_thread_response" ADD CONSTRAINT "saved_thread_response_thread_response_fk" FOREIGN KEY ("thread_response_id","channel_id") REFERENCES "public"."thread_response"("id","channel_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "saved_thread_response_staff_id_saved_at_idx" ON "saved_thread_response" USING btree ("staff_id","saved_at");--> statement-breakpoint

-- Row-level security, as saved_thread: a Staff member's own rows, in Channels they can read.
-- ping_app never updates one. Other people's rows go through the system functions below.
GRANT SELECT, INSERT, DELETE ON "saved_thread_response" TO ping_app;--> statement-breakpoint
ALTER TABLE "saved_thread_response" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "saved_thread_response" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY saved_thread_response_own ON "saved_thread_response" FOR ALL TO ping_app
  USING (
    staff_id = (SELECT public.current_staff_id())
    AND (SELECT public.current_staff_is_active())
    AND (
      channel_id = ANY (ARRAY(SELECT public.current_staff_channel_ids()))
      OR channel_id IN (SELECT c.id FROM public.channel c WHERE c.visibility = 'public')
    )
  )
  WITH CHECK (
    staff_id = (SELECT public.current_staff_id())
    AND (SELECT public.current_staff_is_active())
    AND (
      channel_id = ANY (ARRAY(SELECT public.current_staff_channel_ids()))
      OR channel_id IN (SELECT c.id FROM public.channel c WHERE c.visibility = 'public')
    )
  );--> statement-breakpoint

-- And their own rows in a Private channel's Thread shared with them (ADR 0015). The Thread is
-- read from the Thread Response, so a row can't claim another one.
CREATE POLICY saved_thread_response_shared_own ON "saved_thread_response" FOR ALL TO ping_app
  USING (
    staff_id = (SELECT public.current_staff_id())
    AND thread_response_id IN (
      SELECT r.id FROM public.thread_response r
       WHERE r.thread_id = ANY (ARRAY(SELECT public.current_staff_private_shared_thread_ids()))
    )
  );--> statement-breakpoint

-- Deleting a Thread Response keeps its row as the placeholder, so no foreign key takes it off
-- people's Saved lists, and ping_app can't see who Saved it. It acts only for whoever deleted
-- the Thread Response, in the transaction that did. Returns how many rows it dropped.
CREATE FUNCTION public.drop_deleted_thread_response_saves(target_thread_response_id uuid)
  RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog
  AS $$
  DECLARE
    actor uuid := public.current_staff_id();
    dropped integer;
  BEGIN
    DELETE FROM public.saved_thread_response sr
     USING public.thread_response tr
     WHERE tr.id = target_thread_response_id
       AND tr.deleted_by = actor
       AND tr.deleted_at = now()
       AND sr.thread_response_id = tr.id;
    GET DIAGNOSTICS dropped = ROW_COUNT;
    RETURN dropped;
  END
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.drop_deleted_thread_response_saves(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.drop_deleted_thread_response_saves(uuid) TO ping_app;--> statement-breakpoint

-- The losing-access clean-up (0031's function) drops Saved Thread Responses in the same cases
-- as Saved Threads.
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

    DELETE FROM public.saved_thread_response sr
     WHERE sr.channel_id = target_channel_id
       AND NOT EXISTS (
         SELECT 1 FROM public.channel_member m
          WHERE m.channel_id = target_channel_id AND m.staff_id = sr.staff_id
       )
       AND NOT EXISTS (
         SELECT 1 FROM public.thread_response tr
           JOIN public.thread_share ts ON ts.thread_id = tr.thread_id
          WHERE tr.id = sr.thread_response_id AND ts.staff_id = sr.staff_id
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

-- So does the Deactivation clean-up (0035's function).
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
