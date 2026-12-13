/*
 * Panel "Clima" en las apps REALES (13/12/2026): La Vuelta y María Laura, en sus 3 variantes (PC, móvil y Campo),
 * y ausencia total del clima en Pone Chico.
 *
 * Uso: node tests/probar_clima.js <index.html> [<index.html> ...]
 *
 * Decide por el NOMBRE DE LA CARPETA (la-vuelta-*, maria-laura-*, pone-chico-*), no por el CONFIG: así la prueba
 * también corre contra un index.html viejo (sin el clima) y lo marca como MAL.
 *
 * Controla, en cada app de La Vuelta / María Laura:
 *   - la entrada "Clima" abre el panel (PC: en el menú de la izquierda; móvil y Campo: el botón del encabezado);
 *   - el pedido va a <worker>/clima/v1/<campo>/resumen con x-clave-clima = la clave del campo de este equipo
 *     (localStorage clave_campo_<establecimiento>; clave de juguete);
 *   - no hay botón ni ventana de "clave del clima" (eso es solo de la copia de prueba);
 *   - sin clave del campo: una sola línea que lo dice, un botón que abre la ventana de la clave del campo, y ningún pedido;
 *   - el banner del aviso aparece con un aviso vigente de mentira;
 *   - la sección "Medido en INIA" y la comparación "Lluvia: campo vs INIA" salen con estado.lluvias;
 *   - la CSP deja salir connect-src SOLO al origen del motor, además de 'self'.
 * Y en cada app de Pone Chico: nada del clima (ni entrada, ni ruta, ni clave, ni origen en la CSP).
 */
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');

const raiz = path.join(__dirname, '..');
const WORKER = 'https://potreros-clima-prueba.potreros-clima.workers.dev';
const CLAVE_CAMPO = 'claveprueba0001';   // clave de juguete: no es la real

let fallas = 0;
const chequear = (n, c, d) => { console.log((c ? '  OK  ' : '  MAL ') + n + (c ? '' : ' — ' + (d || ''))); if (!c) fallas++; };
const dormir = ms => new Promise(r => setTimeout(r, ms));
const p2 = n => String(n).padStart(2, '0');
const fechaIso = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const diaIso = n => { const h = new Date(); return fechaIso(new Date(h.getFullYear(), h.getMonth(), h.getDate() + n)); };
const ahoraIso = ms => new Date(Date.now() + ms).toISOString();

/* Carpeta -> campo (climaCampo) y establecimiento (ESTABLECIMIENTO). */
function datosDeCarpeta(carpeta) {
  const m = /^(la-vuelta|maria-laura)-(pc|movil|movil-campo)$/.exec(carpeta);
  if (!m) return null;
  return { campo: m[1], est: m[1].replace('-', '_'), variante: m[2] };
}
const esPone = carpeta => /^pone-chico-(pc|movil|movil-campo)$/.test(carpeta);

/* Un cuadrado chico en el centro de CERRO (La Vuelta). En María Laura no importa: el aviso cubre el campo igual. */
const CUADRADO = [[-31.39, -55.43], [-31.39, -55.42], [-31.38, -55.42], [-31.38, -55.43], [-31.39, -55.43]];
function alerta(extra) {
  return Object.assign({
    identifier: 'inumet-prueba-1', event: 'Tormentas fuertes', headline: 'Tormentas fuertes', description: 'texto',
    severity: 'Severe', color: '#ff8800', nota_color: null, onset: ahoraIso(-3600e3), expires: ahoraIso(86400e3),
    estado: 'vigente', vencida: false, area_desc: 'Rivera', poligonos: [CUADRADO], nivel_afectacion: 'zona_comprende_campo',
    aviso: 'Tormenta fuerte: precaución con animales en potreros bajos.', url: 'https://www.inumet.gub.uy/aviso-prueba',
    fuente: 'INUMET', tipo_dato: 'alerta_oficial',
  }, extra || {});
}
function diasINIA(n, fin, lluvia) {
  const [y, m, d] = fin.split('-').map(Number);
  const salida = [];
  for (let i = n - 1; i >= 0; i--) {
    const iso = new Date(Date.UTC(y, m - 1, d - i)).toISOString().slice(0, 10);
    salida.push({ fecha: iso, lluvia_mm: lluvia(iso), temp_max: 20, temp_min: 10, etp_mm: 3.5, helada: false });
  }
  return salida;
}
function inia() {
  return {
    fuente: 'inia-gras', tipo_dato: 'observacion', estacion: { nombre: 'INIA Tacuarembó - La Magnolia', distancia_km: 50 },
    ultima_fecha: '2026-12-08', vencido: false,
    dias: diasINIA(10, '2026-12-08', iso => (iso === '2026-12-07' ? 4 : 0)),
    acumulados: { lluvia_7d: { mm: 4, dias_con_dato: 7, dias_esperados: 7 }, lluvia_30d: { mm: 4, dias_con_dato: 30, dias_esperados: 30 }, etp_7d: { mm: 18.4, dias_con_dato: 7, dias_esperados: 7 } },
    helada_ultimos_7d: false,
    nota: 'Datos medidos en la estación de INIA, a 50 km del campo. No son mediciones del campo.',
    nota_fija: 'No son mediciones del campo.',
  };
}
function respuesta(alertas, obs) {
  return {
    campo: 'x', nombre: 'x', generado_en: ahoraIso(-600e3),
    pronostico: { fuente: 'yr', emitido_en: ahoraIso(-3600e3), bajado_en: ahoraIso(-1800e3), vencido: false, horas: [],
      dias: [{ fecha: diaIso(0), temp_min: 10, temp_max: 20, lluvia_mm: 12.5, lluvia_parcial: false }],
      acumulados: { h24: { mm: 12.5, cobertura_parcial: false }, h48: { mm: null, cobertura_parcial: true }, h72: { mm: 20, cobertura_parcial: false } },
      huecos: [] },
    agro: null, alertas: alertas, observado: obs || null,
    fuentes: [{ id: 'yr', atribucion: 'Data from MET Norway (CC BY 4.0)', ultima_ok: ahoraIso(-600e3), ultimo_error: null }],
  };
}

/* Leaflet no se carga en jsdom: un L falso que acepta cualquier llamada (el mapa no se mira acá). */
function stubLeaflet(win) {
  const capa = () => { const o = new Proxy({}, { get(t, p) { if (p in t) return t[p]; if (typeof p !== 'string') return undefined; return () => o; }, has() { return true; } }); return o; };
  const mapa = new Proxy({}, { get(t, p) { if (p in t) return t[p]; if (typeof p !== 'string') return undefined; if (p === 'doubleClickZoom') return { disable() {}, enable() {} }; if (p === 'getZoom') return () => 14; if (p === 'getCenter') return () => ({ lat: -31.385, lng: -55.426 }); return () => mapa; } });
  win.L = { map() { return mapa; }, tileLayer() { return capa(); }, polygon() { return capa(); }, marker() { return capa(); },
    circleMarker() { return capa(); }, circle() { return capa(); }, divIcon() { return {}; }, latLng(a, c) { return { lat: a, lng: c }; },
    latLngBounds() { return capa(); }, DomEvent: { stopPropagation() {} }, icon() { return {}; } };
  win.JSZip = function () { return { file() {}, generateAsync() { return Promise.resolve(new win.Blob([])); } }; };
}

/* Abre la app real como en el navegador, sin red: el fetch solo contesta al motor de clima. */
async function abrirApp(ruta, datos, { clave, resp } = {}) {
  const html = fs.readFileSync(ruta, 'utf-8').replace(/<script src="https?:\/\/[^"]*"[^>]*><\/script>/g, '');
  const errores = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errores.push(e.stack || e.message));
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://local.test/', virtualConsole: vc });
  const win = dom.window;
  stubLeaflet(win);
  win.supabase = { createClient() { return null; } };
  Object.defineProperty(win.navigator, 'onLine', { value: true, configurable: true });
  win.alert = () => {}; win.confirm = () => true; win.prompt = () => null;
  win.URL.createObjectURL = () => 'blob:clima-prueba'; win.URL.revokeObjectURL = () => {};
  if (clave) win.localStorage.setItem('clave_campo_' + datos.est, clave);
  const ctl = { resp: resp || null, llamadas: [] };
  win.fetch = async (url, opts) => {
    const u = String(url);
    if (u.includes('/clima/v1/')) {
      ctl.llamadas.push({ url: u, clave: opts && opts.headers ? opts.headers['x-clave-clima'] : undefined });
      const r = ctl.resp || { status: 404, body: { error: { codigo: 'no_encontrado', mensaje: 'no' } } };
      return { status: r.status, ok: r.status === 200, json: async () => JSON.parse(JSON.stringify(r.body)) };
    }
    throw new TypeError('Failed to fetch');   // ninguna otra red: la app de prueba no habla con Supabase
  };
  const codigo = Array.from(win.document.querySelectorAll('script')).map(s => s.textContent).filter(Boolean).join('\n');
  try { win.eval(codigo + ';window.__estado = () => estado;'); }
  catch (e) { errores.push('ERROR AL CARGAR: ' + e.stack); }
  await dormir(150);
  return { win, dom, errores, ctl };
}
const textoDe = (win, id) => { const c = win.document.getElementById(id); return c ? c.textContent.replace(/\s+/g, ' ') : ''; };
const visible = (win, id) => { const e = win.document.getElementById(id); return !!e && e.style.display !== 'none'; };
const clic = (win, id) => { const e = win.document.getElementById(id); if (e) e.click(); return !!e; };
const connectSrc = html => {
  const meta = (html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/) || [])[1] || '';
  return ((meta.match(/connect-src ([^;]*)/) || [])[1] || '').trim().split(/\s+/);
};

(async () => {
  const rutas = process.argv.slice(2);
  if (!rutas.length) { console.log('Uso: node tests/probar_clima.js <index.html> [...]'); process.exit(2); }

  for (const ruta of rutas) {
    const abs = path.resolve(raiz, ruta);
    const carpeta = path.basename(path.dirname(abs));
    const html = fs.readFileSync(abs, 'utf-8');
    const conexion = connectSrc(html);

    /* ---------- Pone Chico: nada del clima ---------- */
    if (esPone(carpeta)) {
      console.log(`\n[${carpeta}] Pone Chico no tiene el clima`);
      chequear(`${carpeta}: sin ruta del motor ni clave del clima`, !html.includes('clima/v1') && !html.includes('clave_clima_') && !html.includes('climaClave'));
      chequear(`${carpeta}: sin botón, panel ni banner del clima`, !html.includes('id="btn-clima"') && !html.includes('modal-clima') && !html.includes('clima-banner'));
      chequear(`${carpeta}: sin entrada "Clima" en el menú de la PC`, !html.includes('data-pc-seccion="clima"'));
      chequear(`${carpeta}: el motor de clima no está en connect-src`, !conexion.some(x => x.includes('potreros-clima')), conexion.join(' '));
      chequear(`${carpeta}: CONFIG sin climaUrl`, !html.includes('"climaUrl"'));
      continue;
    }

    const d = datosDeCarpeta(carpeta);
    if (!d) { chequear(`${carpeta}: carpeta reconocida (la-vuelta-*, maria-laura-*, pone-chico-*)`, false, carpeta); continue; }
    console.log(`\n[${carpeta}] La Vuelta / María Laura: clima en la variante ${d.variante}`);

    /* CSP: el motor solo en connect-src, y nada más que 'self' y el motor. */
    chequear(`${carpeta}: connect-src deja salir al origen del motor (y a self / Supabase de siempre)`,
      conexion.includes("'self'") && conexion.includes(new URL(WORKER).origin) && conexion.filter(x => x.includes('potreros-clima')).length === 1, conexion.join(' '));
    chequear(`${carpeta}: CONFIG trae climaUrl y climaCampo`, html.includes(`"climaUrl":"${WORKER}"`) && html.includes(`"climaCampo":"${d.campo}"`));

    /* Entrada: en PC está en el menú de la izquierda; en móvil y Campo, el botón del encabezado. */
    const ab = await abrirApp(abs, d, { clave: CLAVE_CAMPO, resp: { status: 200, body: respuesta([alerta()]) } });
    const w = ab.win;
    chequear(`${carpeta}: sin errores al cargar`, ab.errores.length === 0, ab.errores[0]);
    chequear(`${carpeta}: existe el botón "🌦️ Clima" (btn-clima)`, !!w.document.getElementById('btn-clima'));
    if (d.variante === 'pc') {
      const rail = w.document.querySelector('#pc-rail [data-pc-seccion="clima"]');
      chequear(`${carpeta}: el menú de la izquierda tiene "🌦️ Clima"`, !!rail && rail.textContent.includes('Clima'));
      if (rail) rail.click();
      chequear(`${carpeta}: el menú de la izquierda abre el panel Clima`, visible(w, 'modal-clima'));
      clic(w, 'clima-cerrar');
    } else {
      clic(w, 'btn-clima');
      chequear(`${carpeta}: el botón del encabezado abre el panel Clima`, visible(w, 'modal-clima'));
      clic(w, 'clima-cerrar');
    }

    /* Pedido al motor con la clave del campo. */
    await dormir(50);
    chequear(`${carpeta}: el pedido va a ${WORKER}/clima/v1/${d.campo}/resumen`,
      ab.ctl.llamadas.length >= 1 && ab.ctl.llamadas[0].url === `${WORKER}/clima/v1/${d.campo}/resumen`,
      JSON.stringify(ab.ctl.llamadas[0] || null));
    chequear(`${carpeta}: x-clave-clima es la clave del campo de este equipo`, ab.ctl.llamadas.length >= 1 && ab.ctl.llamadas[0].clave === CLAVE_CAMPO,
      ab.ctl.llamadas.length ? String(ab.ctl.llamadas[0].clave).slice(0, 4) + '…' : 'sin pedido');

    /* Sin botón ni ventana de "clave del clima". */
    const botonesClima = [...w.document.querySelectorAll('button')].filter(b => /clave del clima/i.test(b.textContent));
    chequear(`${carpeta}: no hay botón ni ventana de "clave del clima"`,
      !w.document.getElementById('clima-clave') && !w.document.getElementById('modal-clave-clima') && botonesClima.length === 0 && !html.includes('clave_clima_'),
      'botones: ' + botonesClima.length);

    /* Banner con el aviso vigente. */
    const banner = w.document.getElementById('clima-banner');
    chequear(`${carpeta}: el banner del aviso se ve con el aviso vigente`, !!banner && banner.style.display !== 'none' && banner.textContent.includes('Aviso NARANJA de INUMET'),
      banner ? banner.textContent.replace(/\s+/g, ' ') : 'sin banner');

    /* Sin clave del campo: una línea, un botón que abre la clave del campo, ningún pedido. */
    const sin = await abrirApp(abs, d, { resp: { status: 200, body: respuesta([alerta()]) } });
    await dormir(50);
    if (typeof sin.win.climaRender === 'function') sin.win.climaRender();
    const tSin = textoDe(sin.win, 'clima-contenido');
    chequear(`${carpeta}: sin clave del campo no hay pedido al motor`, sin.ctl.llamadas.length === 0, 'pedidos: ' + sin.ctl.llamadas.length);
    chequear(`${carpeta}: sin clave del campo dice que hace falta la clave del campo`,
      tSin.includes('Para ver el clima hace falta la clave del campo de este equipo.'), tSin.slice(0, 200));
    const botonClave = sin.win.document.querySelector('#clima-contenido [data-clima-clave-campo]');
    if (botonClave) botonClave.click();
    chequear(`${carpeta}: el botón abre la ventana "clave del campo"`, visible(sin.win, 'modal-clave-campo'));
    sin.dom.window.close();

    /* INIA y comparación campo vs INIA, con estado.lluvias. */
    const obs = respuesta([alerta()], inia());
    const cmp = await abrirApp(abs, d, { clave: CLAVE_CAMPO, resp: { status: 200, body: obs } });
    await dormir(50);
    const lluvias = (cmp.win.__estado && cmp.win.__estado().lluvias) || null;
    if (lluvias) lluvias.push({ id: 'r1', fecha: '06/12/2026', mm: 5, dispositivo: 'celu', usuario: 'Pedro' });
    if (typeof cmp.win.climaRender === 'function') cmp.win.climaRender();
    const tCmp = textoDe(cmp.win, 'clima-contenido');
    chequear(`${carpeta}: sale la sección "Medido en INIA"`, tCmp.includes('Medido en INIA'), tCmp.slice(0, 200));
    chequear(`${carpeta}: sale "Lluvia: campo vs INIA" con total`, tCmp.includes('Lluvia: campo vs INIA') && tCmp.includes('Total campo:'), tCmp.slice(-300));
    /* Orden del panel (13/12/2026, pedido de Pedro): el pronóstico de Yr va primero y con su nombre. */
    const iPron = tCmp.indexOf('Pronóstico (Yr)'), iAvisos = tCmp.indexOf('Avisos de INUMET'), iInia = tCmp.indexOf('Medido en INIA');
    chequear(`${carpeta}: el panel tiene el título "Pronóstico (Yr)"`, iPron >= 0, tCmp.slice(0, 200));
    chequear(`${carpeta}: el pronóstico va antes que los avisos y que INIA`, iPron >= 0 && iPron < iAvisos && iPron < iInia, `pron ${iPron} avisos ${iAvisos} inia ${iInia}`);
    cmp.dom.window.close();

    /* Un aviso que cubre todo el campo dice "Todos los potreros" en vez de la lista entera. */
    const ENORME = [[-33, -58], [-33, -53], [-30, -53], [-30, -58], [-33, -58]];
    const todo = await abrirApp(abs, d, { clave: CLAVE_CAMPO, resp: { status: 200, body: respuesta([alerta({ poligonos: [ENORME] })]) } });
    await dormir(50);
    if (typeof todo.win.climaRender === 'function') todo.win.climaRender();
    const tTodo = textoDe(todo.win, 'clima-contenido');
    chequear(`${carpeta}: aviso sobre todo el campo dice "Todos los potreros"`, tTodo.includes('Potreros en la zona: todos los potreros del mapa') && !tTodo.includes('Potreros en la zona: todos los potreros del mapa,'), tTodo.slice(0, 400));
    todo.dom.window.close();

    ab.dom.window.close();
  }

  console.log('\n' + (fallas ? fallas + ' verificacion(es) fallaron' : 'Todo OK'));
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.log('  MAL  excepción: ' + (e.stack || e)); process.exit(1); });
