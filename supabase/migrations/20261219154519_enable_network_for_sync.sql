-- pg_net is used by Supabase Cron to dispatch the daily Edge Function request.
create schema if not exists net;
create extension if not exists pg_net with schema net;
