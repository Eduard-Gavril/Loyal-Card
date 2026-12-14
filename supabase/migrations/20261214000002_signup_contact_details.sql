-- Phone number and message of a signup request, shown to the super admin next to Approve / Deny.
--
-- They stay in the owner's login record (auth.users metadata, filled at signup), NOT in public.tenants,
-- which is readable by everybody. Only this function, restricted to super admins, returns them, and they
-- disappear with the login when a request is denied or the business is deleted.

-- the returned columns change, so the function has to be dropped first
DROP FUNCTION IF EXISTS public.list_pending_signups();

CREATE FUNCTION public.list_pending_signups()
RETURNS TABLE (tenant_id uuid, name text, slug text, owner_email text, requested_at timestamptz, terms_version text,
               contact_phone text, contact_note text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_super_admin_caller() THEN
    RAISE EXCEPTION 'NOT_SUPER_ADMIN' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT t.id, t.name::text, t.slug::text, o.email,
         coalesce(t.signup_requested_at, t.created_at), t.terms_version, o.phone, o.note
  FROM public.tenants t
  LEFT JOIN LATERAL (
    SELECT u.email::text AS email,
           left(u.raw_user_meta_data ->> 'contact_phone', 20) AS phone,
           left(u.raw_user_meta_data ->> 'contact_note', 500) AS note
    FROM public.admins a JOIN auth.users u ON u.id = a.user_id
    WHERE a.tenant_id = t.id AND a.role = 'owner'
    LIMIT 1
  ) o ON true
  WHERE t.approval_status = 'pending'
  ORDER BY coalesce(t.signup_requested_at, t.created_at) DESC;
END $$;

REVOKE ALL ON FUNCTION public.list_pending_signups() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_pending_signups() TO authenticated;
