-- Deshace caravanas_disponibles.sql: borra la tabla. Los datos se vuelven a subir desde la PC
-- (snig_hermes.py caravanas-disponibles). Correrlo solo si ninguna app publicada la lee.
begin;
drop table if exists public.caravanas_disponibles;
commit;
