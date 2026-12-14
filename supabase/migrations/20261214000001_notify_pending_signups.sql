-- Discord alerts for business signups waiting for approval.
--
-- * one message as soon as a new request arrives
-- * one reminder every morning while requests are still waiting
--
-- The webhook address is a secret: it lives in Supabase Vault, never in this repository. Add it once, in the SQL editor:
--   SELECT vault.create_secret('https://discord.com/api/webhooks/...', 'discord_signup_webhook');
-- Without the secret nothing is sent and signups work as before.

CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE OR REPLACE FUNCTION public.send_discord_alert(p_text text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_url text;
BEGIN
  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'discord_signup_webhook';
  IF v_url IS NULL THEN
    RETURN;
  END IF;

  PERFORM net.http_post(
    url := v_url,
    -- allowed_mentions: a business name such as "@everyone" must not ping anybody
    body := jsonb_build_object('content', left(p_text, 1900), 'allowed_mentions', jsonb_build_object('parse', '[]'::jsonb))
  );
END $$;

-- only the database itself may send messages
REVOKE ALL ON FUNCTION public.send_discord_alert(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.notify_pending_signup()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  BEGIN
    PERFORM public.send_discord_alert(format(
      E'🔔 Nuova attività in attesa di approvazione: **%s** (%s)\nhttps://loyalcard.net/super-admin/dashboard',
      NEW.name, NEW.slug));
  EXCEPTION WHEN OTHERS THEN
    -- an alert must never make a signup fail
    RAISE WARNING 'signup alert not sent: %', SQLERRM;
  END;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS tenants_notify_pending ON public.tenants;
CREATE TRIGGER tenants_notify_pending
  AFTER INSERT ON public.tenants
  FOR EACH ROW WHEN (NEW.approval_status = 'pending')
  EXECUTE FUNCTION public.notify_pending_signup();

CREATE OR REPLACE FUNCTION public.remind_pending_signups()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer;
  v_days integer;
BEGIN
  SELECT count(*), max(extract(day FROM now() - coalesce(signup_requested_at, created_at)))::integer
    INTO v_count, v_days
    FROM public.tenants WHERE approval_status = 'pending';

  IF v_count > 0 THEN
    PERFORM public.send_discord_alert(format(
      E'⏳ Richieste in attesa: %s (la più vecchia da %s giorni)\nhttps://loyalcard.net/super-admin/dashboard',
      v_count, v_days));
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.remind_pending_signups() FROM PUBLIC, anon, authenticated;

-- every day at 07:00 UTC (08:00 in Italy in winter, 09:00 in summer)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule('remind-pending-signups', '0 7 * * *', 'select public.remind_pending_signups()');
  ELSE
    RAISE NOTICE 'pg_cron is not enabled: no daily reminder was scheduled';
  END IF;
END $$;
