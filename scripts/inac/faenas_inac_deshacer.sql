-- Deshace faenas_inac.sql: borra la tabla faenas_inac y la columna animales_caravana.faena.
-- Los datos se pueden volver a subir desde la PC (los CSV de INAC quedan en el Lector).
-- OJO: correrlo solo si ninguna app publicada pide la columna "faena" (las apps nuevas la
-- leen con respaldo si falta, pero mejor deshacer primero el codigo y despues esto).
begin;
drop table if exists public.faenas_inac;
alter table public.animales_caravana drop column if exists faena;
commit;
