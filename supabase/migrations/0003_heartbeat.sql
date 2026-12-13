-- The world's heartbeat: every minute, pg_cron asks the app to advance the world.
-- The bearer secret lives in Supabase Vault (name 'kaju_tick_secret'), never in this file:
--   select vault.create_secret('<TICK_SECRET>', 'kaju_tick_secret', 'Bearer secret for the Kaju heartbeat');
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule('kaju-heartbeat', '* * * * *', $$
  select net.http_post(
    url := 'https://kajus-world.vercel.app/api/tick',
    headers := jsonb_build_object('content-type','application/json','authorization','Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'kaju_tick_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 58000
  );
$$);
