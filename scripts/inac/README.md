# Faenas de INAC

Lo que el frigorífico informa a INAC de cada animal faenado (Sitio del ganadero: tropas, lotes y medias reses con
caravana, kilos, dentición y tipificación).

- **Quién lo baja y lo cruza:** el Lector del bastón, en la PC de Pedro (repo privado `lector-xrs2`).
  `bajar_inac.py` entra con la clave del SNIG (la corre Pedro) y deja los CSV en `Lector XRS2\INAC_faenas\`.
  `faenas.py` (paso «4b» de `pipeline.py`) junta las 2 medias de cada caravana, calcula el rendimiento al campo con la
  última pesada del bastón y da de BAJA «faenado» al animal. Los datos de INAC **no** van a este repo público.
- **SQL de Supabase:** `faenas_inac.sql` (aditivo: columna `animales_caravana.faena` y tabla `faenas_inac`, solo
  lectura para `anon` con la clave del campo). Se deshace con `faenas_inac_deshacer.sql`. Se corre **antes** de
  publicar el código que lo usa: se pega entero en el editor SQL de Supabase y se corre.
