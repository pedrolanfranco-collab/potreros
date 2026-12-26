# Gestión del ejercicio

Página que lleva el ejercicio ganadero de La Vuelta y María Laura: existencias propias, balance por categoría,
carga por mes, pendientes y los datos que se cargan a mano del año. Calcula todo desde los eventos que cargan las apps
de potreros (`eventos_sync`) y el stock (`stock_potreros`). La página escribe en `gestion_parametros`,
`gestion_tramo_manual`, `gestion_tenencia`, `gestion_proy_saldo` y `gestion_proy_linea`.

## Dónde está y cómo entrar

- Dirección: `pedrolanfranco-collab.github.io/potreros/gestion/`
- Entrar con un usuario de Supabase Auth que esté en la tabla `gestion_usuarios`. El alta (crear el usuario en el panel
  y agregar la fila) está en `scripts/gestion/README.md`.

- **Olvidé mi contraseña** (v1.7): en la pantalla de entrada. Manda un mail con un enlace que vuelve a esta página para
  poner una contraseña nueva. Precisa la dirección cargada en Supabase (`scripts/gestion/README.md`).

## Instalar como app

- **Chrome o Edge (PC):** ícono de instalar en la barra de direcciones (o menú ⋮ → *Instalar Gestión del ejercicio*).
- **Android (Chrome):** menú ⋮ → *Agregar a la pantalla principal* o *Instalar app*.

Se abre en ventana propia (sin barra del navegador). Sin señal, la app shell (la página, sus scripts e iconos)
abre la última versión vista; los datos NO se guardan en el equipo: sin señal no hay cifras ni login.

## Cada cambio de la página sube la versión de sw.js y del título

Cualquier cambio publicado en `gestion/` sube la versión en **dos lugares a la vez**: `CACHE` en `sw.js`
(`gestion-v1.10`) y `VERSION_PAGINA` en `index.html` (que se muestra al lado del título, siempre a la vista). Si no se sube,
los celulares con la app instalada siguen con la versión vieja. La prueba `tests/probar_gestion_pagina.js` falla si no coinciden.

## Qué muestra cada pestaña

- **Resumen físico:** superficie de pastoreo, existencias propias al inicio y a hoy (o al cierre; la nota bajo el total
  separa potreros, vecinos y campo ajeno, y solo potreros es lo que cuenta la app), carga UG/ha del
  último mes cerrado y promedio, nacimientos, marcación, muertes y mortandad, consumo, señalada, lana y lluvia.
  Al pie, la referencia del Plan Agropecuario.
- **Existencias:** el balance por categoría (solo dueños propios: inicial, columnas y final) y el cuadre contra
  `stock_potreros`. Si lo que calcula la app no coincide con la foto de stock, el cuadre lo muestra categoría por
  categoría.
- **Carga por mes:** UG total, UG ajena, hectáreas y UG/ha. Con Tenencia cargada se usan las hectáreas del último
  día de cada mes. El promedio divide la suma de UG por la suma de hectáreas de los cierres con superficie positiva.
  En María Laura también muestra el detalle del último cierre y la dotación mes a mes, con su promedio.
  Silvia, Mili y Perico tienen un tercio de la superficie cada uno. Los demás dueños figuran aparte con sus UG
  y se incluyen en el total del campo.
- **Tenencia:** cargá cada fracción con forma de tenencia, hectáreas y fecha de entrada. Usá
  **Editar** para corregir cualquier renglón, incluso si ya tiene salida. Si borrás la fecha de salida y guardás,
  la fracción vuelve a quedar abierta. El precio puede cargarse en US$/ha/mes y los decimales con coma o punto.
  Al guardar, la vista vuelve a la lista. Para cerrar una fracción abierta, usá
  **Terminar** para cargar la salida. **Anular** retira una fila de la lista y del cálculo. La pestaña muestra
  las hectáreas ponderadas por días de todo el ejercicio y el pago o cobro pactado si se cargó un precio.
  El precio pactado queda separado de los movimientos de Zureo y de los resultados. Si la lista está vacía,
  se usa la superficie de Datos del año o, si falta, la de los potreros.
- **Pendientes:** eventos que el cálculo no pudo aplicar, agrupados por motivo. Se corrigen en la app de potreros, no acá.
- **Proyección:** caja en US$ de toda la empresa (La Vuelta y María Laura propia) a 19 meses desde el actual.
  Se carga al abrir la pestaña. Lee gastos y cuotas de `gestion_proy_base`, toma el stock propio de ambos campos
  y permite guardar saldos y agregar o sacar movimientos. El cálculo vive en `gestion/proyeccion.js`.
  La carga de gastos y cuotas está documentada en `scripts/gestion/README.md`.
- **Datos del año:** parámetros del ejercicio (factor de lana, pesos por categoría), tramo manual del 1/jul al arranque,
  y las cifras que no vienen de eventos (vacas entoradas, ovejas encarneradas).

## Dónde están las fórmulas

- `docs/carpeta-verde/`: `formulas.md` (cada indicador), `motor.md` (cómo cada evento suma o resta, y los pendientes),
  `efectos.md` (efecto por tipo de evento) y `diseno.md`.
- El motor es `gestion/calculo.js`. Sus pruebas: `node tests/probar_gestion.js` y
  `node tests/probar_gestion_pagina.js gestion/index.html`.

## Mantenimiento

- **Regenerar `gestion/datos-campos.js`** (datos de los campos y superficies, desde `template/configs/`), desde la raíz
  del repo:

  ```
  node gestion/generar.js
  ```

  Con `--check` solo verifica que esté al día.
- **CSP:** la página tiene Content-Security-Policy. Después de editar su `<script>`, correr:

  ```
  node template/csp_paginas.js
  ```
  (con `--check` solo verifica). Sin eso, el navegador puede bloquear el script sin avisar.
