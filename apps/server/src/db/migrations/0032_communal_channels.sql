ALTER TABLE "channel" ADD COLUMN "is_communal" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "channel" ADD CONSTRAINT "channel_communal_is_public" CHECK (not "channel"."is_communal" or "channel"."visibility" = 'public');--> statement-breakpoint

-- Communal and Local channels (#132). Hand-written after the generated DDL.
--
-- A Public channel is Communal (listed on Browse channels) or Local. It says where the Channel
-- is listed, never who can read it, so no policy looks at it. The default makes every existing
-- Public channel Local. The check keeps a Private channel neither.
--
-- ping_app gets no UPDATE on is_communal: set_channel_communal below is the only way to change
-- it, because a company Admin who isn't Channel admin can't pass the channel_update policy.

-- Turning a Channel Private, as in 0031, and now it also stops being Communal.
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

    UPDATE public.channel SET visibility = 'private', is_communal = false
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

-- Creating a Channel, now Communal or Local. The three-argument create_channel (0001) stays
-- for the previous release's code, and creates Local channels. No default here, or a call with
-- three arguments would match both. Returns the new Channel's ID, or null (inserting nothing)
-- when app.staff_id is unset or isn't an active Staff member.
CREATE FUNCTION public.create_channel(
  channel_name text,
  channel_description text,
  channel_visibility public.channel_visibility,
  communal boolean
) RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog
  AS $$
  DECLARE
    actor uuid := public.current_staff_id();
    new_id uuid;
  BEGIN
    IF actor IS NULL OR NOT public.current_staff_is_active() THEN
      RETURN NULL;
    END IF;
    INSERT INTO public.channel (name, description, visibility, is_communal, created_by)
      VALUES (channel_name, channel_description, channel_visibility, communal, actor)
      RETURNING id INTO new_id;
    INSERT INTO public.channel_member (channel_id, staff_id, is_channel_admin)
      VALUES (new_id, actor, true);
    RETURN new_id;
  END
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.create_channel(text, text, public.channel_visibility, boolean) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.create_channel(text, text, public.channel_visibility, boolean) TO ping_app;--> statement-breakpoint

-- System function (permissions.md › System functions): makes a Public channel Communal or
-- Local. It starts no System thread and Pings nobody.
--
-- It guards itself, because any ping_app connection can call it: it acts only for an active
-- Channel admin of that Channel, or an active company Admin, in app.staff_id, on a Public
-- channel that isn't Archived. Those checks are in the UPDATE itself, so a Channel turning
-- Private or being archived at the same moment isn't changed. Returns whether it changed
-- anything.
CREATE FUNCTION public.set_channel_communal(target_channel_id uuid, communal boolean)
  RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog
  AS $$
  BEGIN
    IF NOT (
      public.current_staff_is_admin()
      OR target_channel_id IN (SELECT public.current_staff_admin_channel_ids())
    ) THEN
      RETURN false;
    END IF;

    UPDATE public.channel SET is_communal = communal
     WHERE id = target_channel_id
       AND visibility = 'public'
       AND archived_at IS NULL
       AND is_communal <> communal;
    RETURN FOUND;
  END
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.set_channel_communal(uuid, boolean) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.set_channel_communal(uuid, boolean) TO ping_app;
