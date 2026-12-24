-- Spark channels (#277). Only an Admin chooses which Public channels are Spark channels, so
-- that the list is one Spark has chosen; a Channel admin can no longer add their own. Both
-- functions from 0032 are replaced whole with that one change each, and keep their grants.
--
-- The column is_communal and the function set_channel_communal keep their names until a later
-- release renames them. The previous release's code keeps working against these: a Channel
-- admin's request to switch the setting changes nothing, and creating a Channel still succeeds,
-- as a plain Public one.

-- Creating a Channel, as in 0032, except that only an Admin can make it a Spark channel. For
-- anyone else the choice is ignored.
CREATE OR REPLACE FUNCTION public.create_channel(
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
      VALUES (channel_name, channel_description, channel_visibility,
              communal AND public.current_staff_is_admin(), actor)
      RETURNING id INTO new_id;
    INSERT INTO public.channel_member (channel_id, staff_id, is_channel_admin)
      VALUES (new_id, actor, true);
    RETURN new_id;
  END
  $$;--> statement-breakpoint

-- System function (permissions.md › System functions): makes a Public channel a Spark
-- channel, or stops it being one. It starts no System thread and Pings nobody.
--
-- It guards itself, because any ping_app connection can call it: it acts only for an active
-- Admin in app.staff_id, on a Public channel that isn't Archived. The Channel's state is
-- checked in the UPDATE itself, so a Channel turning Private or being archived at the same
-- moment isn't changed. Returns whether it changed anything.
CREATE OR REPLACE FUNCTION public.set_channel_communal(target_channel_id uuid, communal boolean)
  RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog
  AS $$
  BEGIN
    IF NOT public.current_staff_is_admin() THEN
      RETURN false;
    END IF;

    UPDATE public.channel SET is_communal = communal
     WHERE id = target_channel_id
       AND visibility = 'public'
       AND archived_at IS NULL
       AND is_communal <> communal;
    RETURN FOUND;
  END
  $$;
