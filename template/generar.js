/*
 * generar.js — genera las 9 apps (3 establecimientos × PC / móvil / Campo) y la copia de prueba
 * la-vuelta-test a partir de potreros.template.html + configs/*.js.
 *
 * Uso:
 *   node template/generar.js            escribe los 6 archivos (OneDrive + repo)
 *   node template/generar.js --check    no escribe nada; sale con código 1 si
 *                                        lo que generaría no coincide con lo
 *                                        que ya está en el repo (detecta un
 *                                        index.html tocado a mano en vez del
 *                                        template), o si el CACHE de algún
 *                                        sw.js quedó desalineado de la
 *                                        versión del config.
 *
 * El `CACHE` de cada `sw.js` (el resto del archivo no se toca -- no sale
 * del template, cada uno tiene su propia lista de PRECACHE_URLS) se
 * mantiene igual a `<establecimiento>-<pc|movil>-v<versión>` acá mismo,
 * para no depender de acordarse de subirlo a mano en cada deploy (12/9/2026,
 * P1 de la auditoría de 3 IAs -- antes de esto, un deploy con HTML nuevo y
 * CACHE viejo dejaba a los dispositivos que ya instalaron la PWA sirviendo
 * la versión vieja indefinidamente, sin que --check lo detectara).
 *
 * Cada establecimiento tiene su config en configs/<nombre>.js. El template usa
 * dos mecanismos:
 *   - Marcadores por comentario (@nombre:start / @nombre:end, HTML o JS) que
 *     este script agrega o quita según la lista de "activos" de cada
 *     generación -- inmune a que el archivo crezca (a diferencia del recorte
 *     por rango de línea que se abandonó antes de este template).
 *   - CONFIG.<campo> en vez de literales -- una sola línea
 *     "const CONFIG = {...};" inyectada al toque, con placeholders __X__ para
 *     lo que no puede vivir dentro del objeto JS (título de la página, meta
 *     theme-color, etc).
 */
const fs = require('fs');
const path = require('path');

const TEMPLATE_PATH = path.join(__dirname, 'potreros.template.html');
// Los overrides por variable de entorno son solo para probar el generador
// contra una carpeta descartable antes de tocar los archivos reales.
const ONEDRIVE_DIR = process.env.POTREROS_ONEDRIVE_DIR || 'C:\\Users\\Pedro\\OneDrive\\Proyecto Gestion ganadera';
const REPO_DIR = process.env.POTREROS_REPO_DIR || path.join(__dirname, '..');

// Versión propia de la copia de prueba (9/12/2026): su CACHE del sw.js y el número que muestra la app. Así la copia
// de prueba cambia de versión sin tocar la Campo real de La Vuelta (que sigue en versionMovilSimple del config).
const versionPrueba = '3.5-clima';
const fechaVersionPrueba = '13/12/2026';
// Motor de clima (Worker de Cloudflare, solo lectura). La copia de prueba lo lleva con su clave propia; La Vuelta y
// María Laura lo llevan en sus configs (climaUrl / climaCampo) con la clave del campo. Pone Chico no lo tiene.
const CLIMA_URL_PRUEBA = 'https://potreros-clima.potreros-clima.workers.dev';

const ESTABLECIMIENTOS = [
  {
    nombre: 'la-vuelta',
    config: require('./configs/la-vuelta.js'),
    onedrive: { pc: 'potreros_la_vuelta_pc.html', movil: 'potreros_la_vuelta_movil.html', 'movil-simple': 'potreros_la_vuelta_movil_simple.html' },
    repoDir: { pc: 'la-vuelta-pc', movil: 'la-vuelta-movil', 'movil-simple': 'la-vuelta-movil-campo' },
  },
  {
    nombre: 'maria-laura',
    config: require('./configs/maria-laura.js'),
    onedrive: { pc: 'maria_laura_pc.html', movil: 'maria_laura_movil.html', 'movil-simple': 'maria_laura_movil_simple.html' },
    repoDir: { pc: 'maria-laura-pc', movil: 'maria-laura-movil', 'movil-simple': 'maria-laura-movil-campo' },
  },
  {
    nombre: 'pone-chico',
    config: require('./configs/pone-chico.js'),
    onedrive: { pc: 'pone_chico_pc.html', movil: 'pone_chico_movil.html', 'movil-simple': 'pone_chico_movil_simple.html' },
    repoDir: { pc: 'pone-chico-pc', movil: 'pone-chico-movil', 'movil-simple': 'pone-chico-movil-campo' },
  },
  {
    // Copia de PRUEBA (12/11/2026): antes era un clon a mano de la app Campo de La Vuelta que quedó en la v1.8.
    // Ahora sale del template como una variante más (la Campo de La Vuelta), con el marcador @prueba: sin la URL ni
    // la llave de Supabase, clienteSupabase() devuelve null y lleva el cartel rojo "MODO PRUEBA". Usa su propio
    // establecimiento y su propio storageKey (comparte origen con las apps reales: no puede pisar sus datos).
    // Lo comprueba tests/probar_test_aislado.js.
    nombre: 'la-vuelta-test',
    config: Object.assign({}, require('./configs/la-vuelta.js'), {
      prueba: true,
      establecimiento: 'la_vuelta_test',
      storageKey: 'la_vuelta_test_potreros_v1',
      titulo: 'La Vuelta PRUEBA — Mapa de Potreros',
      nombre: 'La Vuelta PRUEBA',
      subtitulo: 'Copia de prueba · no afecta los datos reales',
      themeColor: '#c42a2a',
      claveCampo: false,
      stockSupabase: false,
      versionMovilSimple: versionPrueba,
      fechaVersionMovilSimple: fechaVersionPrueba,
      climaUrl: CLIMA_URL_PRUEBA,
      climaCampo: 'la-vuelta',
    }),
    variantes: ['movil-simple'],
    repoDir: { 'movil-simple': 'la-vuelta-test' },
    cache: (config) => `la-vuelta-test-v${config.versionMovilSimple}`,
  },
];

const CABECERA_GENERADO = '<!-- ARCHIVO GENERADO por template/generar.js -- no editar a mano. Editar template/potreros.template.html o template/configs/*.js y correr `node template/generar.js`. -->\n';

function stripMarkers(text, activos) {
  const nombres = new Set();
  const re = /(?:<!--|\/\/)\s*@(\w+):start/g;
  let m;
  while ((m = re.exec(text))) nombres.add(m[1]);

  for (const nombre of nombres) {
    const bloqueHtml = new RegExp(`<!-- @${nombre}:start -->\\n[\\s\\S]*?<!-- @${nombre}:end -->\\n`, 'g');
    const bloqueJs = new RegExp(`([ \\t]*)// @${nombre}:start\\n[\\s\\S]*?\\1// @${nombre}:end\\n`, 'g');
    if (activos.includes(nombre)) {
      text = text.replace(new RegExp(`<!-- @${nombre}:start -->\\n`, 'g'), '');
      text = text.replace(new RegExp(`<!-- @${nombre}:end -->\\n`, 'g'), '');
      text = text.replace(new RegExp(`([ \\t]*)// @${nombre}:start\\n`, 'g'), '');
      text = text.replace(new RegExp(`([ \\t]*)// @${nombre}:end\\n`, 'g'), '');
    } else {
      text = text.replace(bloqueHtml, '');
      text = text.replace(bloqueJs, '');
    }
  }
  return text;
}

function generar(templateText, config, variant) {
  const esPc = variant === 'pc';
  const esSimple = variant === 'movil-simple';
  // La variante "movil-simple" reusa el shell de móvil (GPS, "Quién soy",
  // etc, marcados @movil) -- solo el nuevo eje @completo/@simple, más
  // abajo, decide qué pantallas de ese shell quedan.
  const activos = [esPc ? 'pc' : 'movil'];
  activos.push(esSimple ? 'simple' : 'completo');
  // "＋ Agregar animales" hoy es exclusivo de PC; la variante simple lo
  // suma también (único caso invertido respecto al eje @completo/@simple).
  if (esPc || esSimple) activos.push('agregarInicialBoton');
  activos.push(config.mapLabels ? 'mapLabels' : 'noMapLabels');
  activos.push(config.usaExcelBridge ? 'sanidadExcel' : 'sanidadNativa');
  activos.push(config.duenoObligatorio ? 'duenoVoz' : 'sinDuenoVoz');
  // Desglose de Stock total por dueño: alcanza con tener más de un dueño
  // configurado, sea o no obligatorio cargarlo (19/9/2026 -- antes exigía
  // duenoObligatorio, lo que dejaba afuera a La Vuelta pese a tener 4+
  // dueños, porque ahí la Firma es opcional a propósito).
  activos.push(config.duenos.length > 1 ? 'multiDueno' : 'unDueno');
  // Copia de prueba (la-vuelta-test): sin Supabase y con el cartel "MODO PRUEBA". Las 9 apps reales llevan @real.
  activos.push(config.prueba ? 'prueba' : 'real');
  // Panel del clima (motor de Cloudflare): lo tienen las apps con climaUrl (La Vuelta, María Laura y la copia de prueba).
  // Pone Chico no lo lleva: sin climaUrl el bloque @clima se quita entero.
  if (config.climaUrl) activos.push('clima');
  // Red de agua del Monitor Hidráulico (botón "🚰 Red" del mapa): solo en la PC del campo que tiene su archivo (La Vuelta).
  const redAgua = esPc && config.redAguaArchivo ? require(path.join(__dirname, 'configs', config.redAguaArchivo)) : null;
  if (redAgua) activos.push('redAgua');

  let texto = stripMarkers(templateText, activos);

  // El dato va solo en la app que lo usa; el nombre del archivo es cosa del generador y no viaja en ninguna.
  const { redAguaArchivo, ...configApp } = config;
  if (redAgua) configApp.redAgua = redAgua;
  if (redAgua) {
    const { convertir } = require('./importar_red_agua.js');
    if (!texto.includes('// __CONVERTIR_RED_AGUA__\n')) throw new Error('falta el marcador __CONVERTIR_RED_AGUA__ en el template');
    texto = texto.replace('// __CONVERTIR_RED_AGUA__\n', () => `const convertirRedAgua = ${convertir.toString().replace(/\r\n/g, '\n')};\n`);
  }
  const configJson = JSON.stringify(configApp);
  texto = texto.replace('<script>\n', `<script>\nconst CONFIG = ${configJson};\n`);

  texto = texto.replace('__TITULO__', config.titulo);
  texto = texto.replace(/__THEME_COLOR__/g, config.themeColor);
  texto = texto.replace(/__NOMBRE__/g, config.nombre);
  texto = texto.replace('__SUBTITULO__', config.subtitulo);
  // La variante simple reusa el placeholder __VERSION_MOVIL__ del shell
  // (no tiene su propio marcador en el header) pero con el valor de
  // versionMovilSimple, así la app muestra su propio número de versión.
  const placeholderVersion = esPc ? '__VERSION_PC__' : '__VERSION_MOVIL__';
  const valorVersion = esPc ? config.versionPc : esSimple ? config.versionMovilSimple : config.versionMovil;
  // en todas las apariciones (el encabezado y la constante VERSION_APP del script), no solo la primera
  texto = texto.split(placeholderVersion).join(valorVersion);
  // 8/12/2026: la fecha de la versión sale de la config (fechaVersionPc / fechaVersionMovil / fechaVersionMovilSimple),
  // NUNCA del reloj: así `--check` da lo mismo siempre. Sin fecha en la config, no se genera.
  const valorFecha = esPc ? config.fechaVersionPc : esSimple ? config.fechaVersionMovilSimple : config.fechaVersionMovil;
  if(!valorFecha) throw new Error(`${config.nombre} (${variant}): falta la fecha de versión en la config (fechaVersion...)`);
  texto = texto.split('__FECHA_VERSION__').join(valorFecha);
  if(texto.includes('__FECHA_VERSION__')) throw new Error(`${config.nombre} (${variant}): quedó sin reemplazar el marcador __FECHA_VERSION__`);

  texto = texto.replace('<!DOCTYPE html>\n', `<!DOCTYPE html>\n${CABECERA_GENERADO}`);

  texto = texto.replace('__CSP__', politicaCsp(texto));

  return texto;
}

// Content-Security-Policy de cada app (18/11/2026, punto 9 del informe de auditoría). Va en un <meta> porque GitHub
// Pages no deja poner encabezados. Se calcula al final, sobre el HTML ya generado:
//   - script-src: solo los dos CDN de las librerías y los <script> en línea de ESTA app, por su hash sha256. Un
//     <script> o un onclick="..." que alguien logre meter con innerHTML (p. ej. en el nombre de un potrero que llega
//     de Supabase) no corre. 'unsafe-hashes' + hash solo para el onload="this.media='all'" de las fuentes.
//   - connect-src: solo el propio sitio y el Supabase de esta app (la copia de prueba no tiene). Aunque algo se
//     colara, no puede mandar la clave del campo ni datos a otro servidor con fetch.
//   - img-src: teselas del mapa (arcgisonline), íconos de Leaflet (cdnjs), fotos de Supabase y data:/blob:.
// Si se agrega una librería, una capa de mapa o un servidor nuevo, va acá; tests/probar_csp.js lo controla.
// jsdom no aplica CSP: un cambio acá se prueba en Chromium con la-vuelta-test.
function sha256(texto) {
  return 'sha256-' + require('crypto').createHash('sha256').update(texto, 'utf8').digest('base64');
}
function politicaCsp(html) {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => `'${sha256(m[1])}'`);
  const sinScripts = html.replace(/<script\b[\s\S]*?<\/script>/g, '');
  const manejadores = [...new Set([...sinScripts.matchAll(/\son[a-z]+="([^"]*)"/g)].map(m => m[1]))].map(h => `'${sha256(h)}'`);
  const supa = (html.match(/const SUPABASE_URL = '(https:\/\/[a-z0-9]+\.supabase\.co)';/) || [])[1];
  // Motor de clima: solo si el CONFIG de la app lo trae (la copia de prueba). Sale en connect-src y nada más.
  const clima = (html.match(/"climaUrl":"(https:\/\/[a-z0-9.-]+)"/) || [])[1];
  const directivas = [
    "default-src 'self'",
    ["script-src 'self' https://cdnjs.cloudflare.com https://cdn.jsdelivr.net", ...scripts,
      ...(manejadores.length ? ["'unsafe-hashes'", ...manejadores] : [])].join(' '),
    "style-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    ['img-src', "'self'", 'data:', 'blob:', 'https://server.arcgisonline.com', 'https://cdnjs.cloudflare.com', ...(supa ? [supa] : [])].join(' '),
    ['connect-src', "'self'", ...(supa ? [supa, supa.replace('https://', 'wss://')] : []), ...(clima ? [clima] : [])].join(' '),
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ];
  return directivas.join('; ');
}

function cacheEsperado(est, variant) {
  if (est.cache) return est.cache(est.config);
  if (variant === 'pc') return `${est.nombre}-pc-v${est.config.versionPc}`;
  if (variant === 'movil-simple') return `${est.nombre}-movil-simple-v${est.config.versionMovilSimple}`;
  return `${est.nombre}-movil-v${est.config.versionMovil}`;
}

// Reemplaza solo la línea "const CACHE = '...';" -- el resto de sw.js
// (PRECACHE_URLS, los listeners) no sale del template y no se toca acá.
function actualizarCacheSw(swText, cacheValue) {
  return swText.replace(/const CACHE = '[^']*';/, `const CACHE = '${cacheValue}';`);
}

function main() {
  const check = process.argv.includes('--check');
  // El template puede tener CRLF (se edita en Windows) -- se normaliza a LF
  // para que los marcadores (que buscan "\n") funcionen sin importar eso, y
  // la salida queda en LF siempre. Windows/git pueden mostrar CRLF en la
  // copia local (core.autocrlf) sin que eso importe: es HTML/JS, el fin de
  // línea no afecta nada servido al navegador. Lo que sí importa es no
  // comparar CRLF contra LF en --check -- por eso "actual" también se
  // normaliza antes de comparar (así da lo mismo en qué SO corra CI).
  const templateText = fs.readFileSync(TEMPLATE_PATH, 'utf-8').replace(/\r\n/g, '\n');

  let algunoDistinto = false;
  // Sin la carpeta de OneDrive (por ejemplo, en Linux o en la nube) no se escriben las copias maestras, pero sí los
  // archivos del repo: antes el primer writeFileSync a OneDrive tiraba ENOENT después de escribir un solo index.html.
  // Se avisa en voz alta para que nadie crea que las copias quedaron al día.
  const ondriveDisponible = fs.existsSync(ONEDRIVE_DIR);
  if (!check && !ondriveDisponible) {
    console.warn(`AVISO: no existe la carpeta de OneDrive (${ONEDRIVE_DIR}): se escriben los archivos del repo, pero NO las copias maestras. Para cambiarla, POTREROS_ONEDRIVE_DIR=<carpeta>.`);
  }

  for (const est of ESTABLECIMIENTOS) {
    const variantes = est.variantes || ['pc', 'movil'].concat(est.config.simpleHabilitado ? ['movil-simple'] : []);
    for (const variant of variantes) {
      const salida = generar(templateText, est.config, variant);
      const repoPath = path.join(REPO_DIR, est.repoDir[variant], 'index.html');
      // la copia de prueba no tiene copia maestra en OneDrive
      const onedrivePath = est.onedrive ? path.join(ONEDRIVE_DIR, est.onedrive[variant]) : null;
      const swPath = path.join(REPO_DIR, est.repoDir[variant], 'sw.js');
      const cacheValue = cacheEsperado(est, variant);

      if (check) {
        const actual = fs.existsSync(repoPath) ? fs.readFileSync(repoPath, 'utf-8').replace(/\r\n/g, '\n') : null;
        if (actual !== salida) {
          algunoDistinto = true;
          console.error(`DISTINTO: ${repoPath} no coincide con lo que generaría el template.`);
        } else {
          console.log(`OK: ${repoPath}`);
        }

        const swActual = fs.existsSync(swPath) ? fs.readFileSync(swPath, 'utf-8') : null;
        const cacheActual = swActual && (swActual.match(/const CACHE = '([^']*)';/) || [])[1];
        if (cacheActual !== cacheValue) {
          algunoDistinto = true;
          console.error(`DISTINTO: ${swPath} tiene CACHE='${cacheActual}', esperaba '${cacheValue}'.`);
        } else {
          console.log(`OK: ${swPath}`);
        }
      } else {
        fs.writeFileSync(repoPath, salida, 'utf-8');
        console.log(`escrito: ${repoPath} (${salida.length} caracteres)`);
        if (ondriveDisponible && onedrivePath) {
          fs.writeFileSync(onedrivePath, salida, 'utf-8');
          console.log(`escrito: ${onedrivePath} (${salida.length} caracteres)`);
        }

        if (fs.existsSync(swPath)) {
          const swTextOriginal = fs.readFileSync(swPath, 'utf-8');
          const swTextNuevo = actualizarCacheSw(swTextOriginal, cacheValue);
          if (swTextNuevo !== swTextOriginal) {
            fs.writeFileSync(swPath, swTextNuevo, 'utf-8');
            console.log(`escrito: ${swPath} (CACHE='${cacheValue}')`);
          }
        }
      }
    }
  }

  if (check && algunoDistinto) {
    console.error('\n--check encontró diferencias -- algún index.html se editó a mano en vez de tocar el template, o el template cambió sin regenerar.');
    process.exit(1);
  }
}

main();
