-- Deshace verde_satelite.sql: borra la tabla (y sus fotos, que se pueden volver a bajar con --desde).
begin;
drop table if exists public.verde_satelite;
commit;
