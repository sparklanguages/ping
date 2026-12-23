-- For 7 days after someone stops being an Admin, no Admin can change their email in the app
-- (permissions.md › Staff members). admin_until is when they last stopped being an Admin; the
-- 7 days are counted in the permissions module.
--
-- Safe with the previous release running: the column is nullable and nothing there reads it.
-- Nobody is backfilled, so anyone made a Member before this has no hold.
ALTER TABLE "staff_member" ADD COLUMN "admin_until" timestamp with time zone;--> statement-breakpoint

-- Set in the database, so every way of changing a role sets it. ping_app may update only role,
-- deactivated_at and deactivated_by (0004), so it can't write admin_until itself. Not SECURITY
-- DEFINER: a BEFORE trigger changes the new row without needing a grant on the column.
-- Becoming an Admin again leaves the old value, which the next time overwrites.
CREATE FUNCTION public.staff_member_admin_until() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog
  AS $$
BEGIN
  NEW.admin_until := now();
  RETURN NEW;
END;
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.staff_member_admin_until() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER staff_member_admin_until BEFORE UPDATE OF "role" ON "staff_member"
  FOR EACH ROW WHEN (OLD.role = 'admin' AND NEW.role = 'member')
  EXECUTE FUNCTION public.staff_member_admin_until();
