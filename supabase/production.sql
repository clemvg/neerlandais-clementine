-- À exécuter UNE fois dans Supabase > SQL Editor, après la migration 0001_init.sql.
-- Remplace les deux valeurs entre < > avant de lancer.

create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret('<https://ton-projet.vercel.app>', 'pit_app_url');
select vault.create_secret('<la-valeur-de-CRON_SECRET>', 'pit_cron_secret');

-- Bucket privé pour les photos et vidéos (20 Mo max par fichier)
insert into storage.buckets (id, name, public, file_size_limit)
values ('media', 'media', false, 20971520)
on conflict (id) do nothing;

-- Un « tic » toutes les 5 minutes. pg_cron tourne en UTC, mais c'est l'application qui
-- convertit en heure belge : le passage à l'heure d'été est donc automatique.
select cron.schedule('pit-tick', '*/5 * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'pit_app_url') || '/api/cron',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'pit_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
$$);

-- Ménage hebdomadaire des journaux
select cron.schedule('pit-menage', '17 3 * * 1', $$
  delete from cron.job_run_details where end_time < now() - interval '7 days';
  delete from public.once where created_at < now() - interval '60 days';
  delete from public.jobs where status = 'done' and created_at < now() - interval '60 days';
$$);
