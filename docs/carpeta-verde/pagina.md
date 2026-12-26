# Gestión — página `gestion/` (Fase 2): especificación

Página hecha a mano para la PC (y legible en el celular), publicada en GitHub Pages como las demás:
`pedrolanfranco-collab.github.io/potreros/gestion/`. Usa el motor `gestion/calculo.js` (ya probado) y el Supabase
real con **login** (ver `diseno.md` §5 y `docs/guia/11-seguridad-supabase.md`, "Login de gestión").

## Archivos

| Archivo | Qué es |
|---|---|
| `gestion/index.html` | La página. HTML + CSS + un `<script>` en línea. Carga `calculo.js` y `datos-campos.js` con `<script src>` del mismo origen |
| `gestion/datos-campos.js` | **Generado** por `gestion/generar.js` desde `template/configs/la-vuelta.js` y `maria-laura.js`. Define `window.GESTION_CAMPOS` |
| `gestion/generar.js` | El generador. Con `--check` no escribe y sale con 1 si `datos-campos.js` está desfasado (como `tablero-campos/generar.js`) |
| `tests/probar_gestion_pagina.js` | Prueba en jsdom con un `fetch` falso |

**Contenido de `GESTION_CAMPOS`**, por campo (`la_vuelta`, `maria_laura`):
- `nombre`: el `CONFIG.nombre`, que es lo que la app pone en `potrero` para los eventos del establecimiento.
- `seed`: el `cargaInicialSeed`.
- `potreros`: `[{nombre, ha}]`, con `ha` = `area` declarada, o si falta, `calcAreaHa(coords)` copiado de la app.
- `dobles`: los potreros dobles (`1+2`, `19+20`), para no sumarlos dos veces. Ver `haFisicas()` y `potrerosFisicos()`
  en el template.
- `duenosPropios`:
  - La Vuelta: `['Pedro Lanfranco', 'Silvia Dutra', 'Fideicomiso', '']`.
  - María Laura: `['Silvia', 'Silvia Dutra']`.
  - Esto lo fija el generador, no el config de la app.
- `cargaHasta`: `'2026-09-30'` para los dos.

## Seguridad (obligatorio)

- **Login** sin librería, con `fetch` a la API de Auth de Supabase:
  - Entrar: `POST {url}/auth/v1/token?grant_type=password` con `apikey: {clave pública}` y el body
    `{email, password}`.
  - Renovar: `grant_type=refresh_token` antes de que venza.
  - Salir: `POST /auth/v1/logout`.
  - La sesión se guarda en **`sessionStorage`** (se borra al cerrar la pestaña), **nunca** en `localStorage`, que es
    el mismo origen que las apps.
  - La contraseña no se guarda en ningún lado.
- **Lecturas y escrituras** con `apikey` + `Authorization: Bearer {access_token}` a `/rest/v1/...`. Nunca la clave
  del campo, nunca la clave privada.
- **Paginar todo** (`eventos_sync`, `stock_potreros`):
  - `order=creado_en.asc,id.asc` y encabezado `Range` de a 1000, hasta que venga menos de 1000.
  - En `eventos_sync`, `select=id,event_id,establecimiento,tipo,potrero,detalle,fecha_cliente,creado_en`
    (incluye `potrero`, regla 9 de CLAUDE.md).
  - Tenencia se pagina por establecimiento con `desde.asc,id.asc`. Se leen renglones de todos los ejercicios
    y se guardan en memoria los que siguen sin anular.
- **Escrituras** (`gestion_parametros`, `gestion_tramo_manual`, `gestion_tenencia`):
  - Van con `Prefer: return=representation` y se dan por hechas **solo si vuelve la fila** (regla 12).
  - Parámetros con upsert: `Prefer: resolution=merge-duplicates`.
  - Tramo: insert; para "borrar", `PATCH` con `anulado=true`.
- **Sin `onclick=` en el HTML ni `innerHTML` con datos sin escapar.** Usar `addEventListener` y una función `esc()`.
- **CSP**: agregar `'gestion/index.html'` a `PAGINAS` en `template/csp_paginas.js` y correr
  `node template/csp_paginas.js`. Nada de CDN.
- Al entrar, `POST /rest/v1/rpc/es_usuario_gestion`: si da `false`, "Tu usuario no está habilitado para la gestión" y no se carga nada. Un 401/403 vuelve al login. Las lecturas vacías NO desloguean (un campo puede no tener datos).

## Pantalla

**Arriba:**
- Campo: La Vuelta / María Laura. La Consolidada es la Fase 5; poner el botón deshabilitado con "próximamente".
- Ejercicio: lista desde 2026-27, el actual por defecto según la fecha de hoy.
- El mail del usuario y el botón Salir.

**Pestañas:**

1. **Resumen físico.** Tarjetas con:
   - superficie de pastoreo (ha);
     con Tenencia cargada muestra el valor al corte y, debajo, la superficie de inicio, la ponderada por días
     de todo el ejercicio y el desglose de lo vigente por forma;
   - existencias propias al inicio y a hoy (o al cierre);
   - **carga UG/ha del último mes y el promedio del ejercicio**, con la parte ajena aparte;
   - nacimientos;
   - marcación %, solo si hay vacas entoradas cargadas;
   - muertes y mortandad %;
   - consumo;
   - señalada %, solo si hay ovejas encarneradas;
   - lana (kg);
   - lluvia del ejercicio (mm).

   Cada número que no se puede calcular muestra **"falta X"** y no un 0. Al pie, la referencia del Plan Agropecuario
   (criadores Norte 2024-25: 0,75 UG/ha, 82 % de marcación) con su fuente.
2. **Existencias.**
   - La tabla de `balance()` por categoría, con todas las columnas, agrupada por especie y con total.
   - Debajo, el **cuadre** por potrero contra `stock_potreros`: solo las diferencias, y "sin diferencias" si no hay.
   - Las celdas negativas, que son lo que faltaba en la app, en rojo.
3. **Carga por mes.** Tabla de los 12 meses: UG total, UG ajena, hectáreas y UG/ha. Con tenencia se usan las
   hectáreas de fin de mes. Los meses sin datos de hacienda (antes del arranque o futuros) se marcan.
4. **Tenencia.** Lista las fracciones sin anular, incluso fuera del período elegido, con días expresados como
   porcentaje del ejercicio, superficie ponderada y pago o cobro pactado. El formulario permite cargar una
   fracción o **Editar** cualquiera de la lista. Se puede borrar la salida para reabrirla y usar coma o punto
   para los decimales. Los mensajes aparecen junto al formulario y al guardar la vista vuelve a la lista.
   **Terminar** pide la fecha dentro de la fila. **Anular** marca el renglón. Los PATCH filtran por id,
   establecimiento y renglón sin anular. María Laura muestra el reparto ponderado por dueño.
   La pestaña avisa por diferencias de superficie con el mapa, exceso de arrendamiento dado, animales en potreros
   arrendados a otro o cierres sin superficie positiva. Los avisos permiten seguir cargando.
5. **Pendientes.** Todo `pendientes` de `armarHechos` + `pendientesDelPeriodo`, agrupado por motivo, con fecha,
   potrero, categoría y cantidad. Sin nombres de terceros más allá de lo que ya muestra la app.
6. **Proyección.** Caja de la empresa.
7. **Datos del año** (formularios de escritura):
   - **Parámetros:**
     - superficie de pastoreo (por defecto, la de los potreros). La lista de Tenencia tiene prioridad si hay
       renglones sin anular;
     - vacas entoradas del entore anterior;
     - ovejas encarneradas;
     - factor de la lana (2,48);
     - pesos por categoría al inicio y al cierre (kg).
     - Se guardan en `gestion_parametros` con claves `superficie`, `vacas_entoradas`, `ovejas_encarneradas`,
       `factor_lana` y `pesos`.
   - **Tramo manual** (del 1/jul al arranque): tabla de renglones con clase, categoría, cantidad, kilos, importe US$,
     fecha y obs, con los botones agregar y anular. Lee y escribe `gestion_tramo_manual`.

**Cálculo.** Se arma con `G.armarHechos`, `G.balance`, `G.existencias`, `G.ugDelMes`, `G.marcacion`, `G.senalada` y
`G.lanaDelEjercicio`. Las lluvias se suman de `lluvia` con `lluvia_editada` y `lluvia_eliminada` por `id` (escribir
esa función en `calculo.js` con su prueba). **La existencia al 1/jul/2026** = existencia de arranque (después de la
carga, al 30/09) − entradas del tramo manual + salidas del tramo manual (`diseno.md` §3). Para otros ejercicios, la
del balance.

**Formato:**
- Números con separador de miles con punto y decimales con coma (es-UY). Fechas dd/mm/aaaa.
- Diseño sobrio, en la línea de `tablero-campos`. Que se lea en un celular: las tablas anchas con scroll horizontal
  propio.

## Pruebas (`tests/probar_gestion_pagina.js`, agregarla a `.github/workflows/probar.yml`)

Se abre `gestion/index.html` en jsdom con `fetch` falso. Comprobar:

1. Sin sesión se ve el login. Un login correcto guarda la sesión en `sessionStorage` (y nada en `localStorage`).
   Uno incorrecto muestra el error.
2. Las lecturas llevan `Authorization: Bearer` y `apikey`, paginan con `Range`, y el `select` de `eventos_sync`
   incluye `potrero`.
3. Con eventos de ejemplo aparecen las pestañas y los números esperados: el balance, una celda negativa marcada y
   "falta" en la marcación sin vacas entoradas.
4. Guardar un parámetro hace un POST con `merge-duplicates`. Si la respuesta vuelve vacía, avisa que **no** se
   guardó.
5. Anular un renglón del tramo hace un PATCH con `anulado=true`.
6. Un 401 vuelve al login.
7. No hay ningún `onclick=` en el HTML, y `node template/csp_paginas.js --check` y `node gestion/generar.js --check`
   dan OK. Agregar esos dos `--check` al CI, junto a los demás.

Ningún agente abre la página contra el Supabase real (regla 17).
