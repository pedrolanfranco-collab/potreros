/*
 * Panel "Clima" de la copia de PRUEBA la-vuelta-test (9/12/2026).
 *
 * El clima sale del motor de Cloudflare (solo lectura, sin Supabase). Esta prueba usa un fetch falso: no hay red.
 * Controla:
 *   - las 9 apps reales no tienen nada del clima (ni la ruta del motor, ni la clave, ni el botón, ni el origen en CSP);
 *   - la copia de prueba sí, y su connect-src deja salir SOLO a ese origen (además de 'self');
 *   - sin clave no se pide nada;
 *   - con clave y 200: alertas vigentes (nivel, desde/hasta, aviso fijo, enlace INUMET), lluvia 24/48/72 h,
 *     días futuros (no pasados), atribuciones y potreros en la zona (geometría viva de POTREROS_GEO);
 *   - 401 y 503 muestran su mensaje y conservan la caché; error de red muestra la caché con su fecha;
 *   - un aviso vencido no figura como vigente y no se pinta en el mapa;
 *   - el texto remoto va escapado (<img onerror> no se crea);
 *   - la clave no sale en el Backup JSON ni en estado;
 *   - la intersección de polígonos detecta un potrero que solo se cruza por los lados.
 *   - sección "Medido en INIA" (observado), comparación campo vs INIA y pedido a /observado (con la clave).
 *
 * Uso: node tests/probar_clima_prueba.js   (sin argumentos; lee las carpetas del repo)
 */
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');

const raiz = path.join(__dirname, '..');
const TEST = 'la-vuelta-test/index.html';
/* Desde el 13/12/2026 La Vuelta y María Laura tienen el panel del clima (con la clave del CAMPO): lo controla
   tests/probar_clima.js. Acá solo se mira que no lleven la clave propia de la copia de prueba. */
const REALES = ['pone-chico-pc', 'pone-chico-movil', 'pone-chico-movil-campo'];
const REALES_LV_ML = ['la-vuelta-pc', 'la-vuelta-movil', 'la-vuelta-movil-campo', 'maria-laura-pc', 'maria-laura-movil',
  'maria-laura-movil-campo'];
const WORKER = 'https://potreros-clima-prueba.potreros-clima.workers.dev';
const CLAVE = 'claveclimaprueba0001';   // clave de prueba inventada: no es la real
const CLAVE_ESTABLECIMIENTO = 'clave_clima_la_vuelta_test';

const configLV = require(path.join(raiz, 'template', 'configs', 'la-vuelta.js'));

let fallas = 0;
const chequear = (n, c, d) => { console.log((c ? '  OK  ' : '  MAL ') + n + (c ? '' : ' — ' + (d || ''))); if (!c) fallas++; };
const dormir = ms => new Promise(r => setTimeout(r, ms));
const leer = r => fs.readFileSync(path.join(raiz, r), 'utf-8');
const p2 = n => String(n).padStart(2, '0');
const fechaIso = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const diaIso = n => { const h = new Date(); return fechaIso(new Date(h.getFullYear(), h.getMonth(), h.getDate() + n)); };
const ddmm = iso => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const ahoraIso = ms => new Date(Date.now() + ms).toISOString();

/* Un cuadrado chico en el centro de CERRO (solo CERRO cae ahí; EMBARCADERO queda a ~2 km). */
const centroide = coords => {
  const v = coords.slice(0, -1);
  return [v.reduce((s, q) => s + q[0], 0) / v.length, v.reduce((s, q) => s + q[1], 0) / v.length];
};
const CERRO = configLV.potrerosGeo.find(p => p.nombre === 'CERRO').coords;
const [clat, clon] = centroide(CERRO);
const CUADRADO = [[clat - 0.002, clon - 0.002], [clat - 0.002, clon + 0.002], [clat + 0.002, clon + 0.002], [clat + 0.002, clon - 0.002], [clat - 0.002, clon - 0.002]];
/* Franja finita que cruza CERRO solo por sus lados: ningún vértice de la franja cae dentro de CERRO y ningún vértice de CERRO cae en la franja. */
const FRANJA = [[clat - 0.0001, clon - 0.01], [clat - 0.0001, clon + 0.01], [clat + 0.0001, clon + 0.01], [clat + 0.0001, clon - 0.01], [clat - 0.0001, clon - 0.01]];

function alerta(extra) {
  return Object.assign({
    identifier: 'inumet-prueba-1', event: 'Tormentas fuertes', headline: 'Tormentas fuertes en Rivera', description: 'texto largo del aviso',
    severity: 'Severe', color: '#ff8800', nota_color: null, onset: ahoraIso(-3600e3), expires: ahoraIso(86400e3),
    estado: 'vigente', vencida: false, area_desc: 'Rivera', poligonos: [CUADRADO], nivel_afectacion: 'zona_comprende_campo',
    aviso: 'Tormenta fuerte: precaución con animales en potreros bajos.', url: 'https://www.inumet.gub.uy/aviso-prueba',
    fuente: 'INUMET', tipo_dato: 'alerta_oficial',
  }, extra || {});
}
/* INIA (GRAS) como lo entrega el motor: el resumen trae los últimos 10 días; /observado hasta 35. */
const INIA_NOMBRE = 'INIA Tacuarembó - La Magnolia';
function diasINIA(n, fin, lluvia){
  const [y, m, d] = fin.split('-').map(Number);
  const salida = [];
  for(let i = n - 1; i >= 0; i--){
    const iso = new Date(Date.UTC(y, m - 1, d - i)).toISOString().slice(0, 10);
    salida.push({fecha: iso, lluvia_mm: lluvia(iso), temp_max: 20, temp_min: 10, etp_mm: 3.5, helada: false});
  }
  return salida;
}
function inia(extra){
  return Object.assign({
    fuente: 'inia-gras', tipo_dato: 'observacion',
    estacion: {nombre: INIA_NOMBRE, distancia_km: 50},
    ultima_fecha: '2026-12-08', vencido: false,
    dias: diasINIA(10, '2026-12-08', iso => (iso === '2026-12-06' ? null : (iso === '2026-12-08' ? 4 : 0))),
    acumulados: {lluvia_7d: {mm: 12.3, dias_con_dato: 7, dias_esperados: 7}, lluvia_30d: {mm: 40.1, dias_con_dato: 30, dias_esperados: 30}, etp_7d: {mm: 18.4, dias_con_dato: 7, dias_esperados: 7}},
    helada_ultimos_7d: false,
    nota: 'Datos medidos en la estación de INIA, a 50 km del campo. No son mediciones del campo.',
    nota_fija: 'No son mediciones del campo.',
  }, extra || {});
}
function respuesta(alertas, obs) {
  return {
    campo: 'la-vuelta', nombre: 'La Vuelta', generado_en: ahoraIso(-600e3),
    pronostico: {
      fuente: 'yr', emitido_en: ahoraIso(-3600e3), bajado_en: ahoraIso(-1800e3), vencido: false, horas: [],
      dias: [
        { fecha: diaIso(-1), temp_min: 1, temp_max: 9, lluvia_mm: 0, lluvia_parcial: false },
        { fecha: diaIso(0), temp_min: 10, temp_max: 20, lluvia_mm: 12.5, lluvia_parcial: false },
        { fecha: diaIso(1), temp_min: 8, temp_max: 15, lluvia_mm: 3, lluvia_parcial: true },
      ],
      acumulados: { h24: { mm: 12.5, cobertura_parcial: false }, h48: { mm: null, cobertura_parcial: true }, h72: { mm: 20, cobertura_parcial: false } },
      huecos: [],
    },
    agro: null,
    alertas,
    observado: obs || null,
    fuentes: [
      { id: 'yr', atribucion: 'Data from MET Norway (CC BY 4.0)', ultima_ok: ahoraIso(-600e3), ultimo_error: null },
      { id: 'inumet', atribucion: 'Fuente: INUMET', ultima_ok: ahoraIso(-600e3), ultimo_error: null },
      ...(obs ? [{ id: 'inia-gras', atribucion: 'Fuente: INIA GRAS – Banco de Datos Agroclimáticos (gras.inia.uy)', ultima_ok: ahoraIso(-600e3), ultimo_error: null }] : []),
    ],
  };
}

/* Fetch falso: registra cada pedido al motor y responde lo que diga `ctl.resp` (o falla si `ctl.error`). */
function fabricarFetch(ctl) {
  return async (url, opts) => {
    const u = String(url);
    const esObs = u.endsWith('/observado');
    if (u.includes('/clima/v1/')) ctl.llamadas.push({ url: u, clave: opts && opts.headers ? opts.headers['x-clave-clima'] : undefined });
    if (ctl.error || (esObs && ctl.errorObs)) throw new TypeError('Failed to fetch');
    if (esObs && ctl.obsPendiente) await new Promise(res => { ctl.liberarObs = res; });
    const noEsta = { status: 404, body: { error: { codigo: 'no_encontrado', mensaje: 'no' } } };
    const r = esObs ? (ctl.respObs || noEsta) : (ctl.resp || noEsta);
    return { status: r.status, ok: r.status === 200, json: async () => JSON.parse(JSON.stringify(r.body)) };
  };
}

function stubLeaflet(win, registro) {
  const estilos = []; win.__estilos = estilos;   // cada setStyle de una capa, para ver el resaltado
  const b = { getCenter() { return { lat: clat, lng: clon }; }, extend() { return b; }, isValid() { return true; }, pad() { return b; },
    getNorth() { return -31.9; }, getSouth() { return -32.0; }, getEast() { return -56.3; }, getWest() { return -56.4; }, contains() { return true; } };
  const capa = () => { const o = new Proxy({ __capa: true }, { get(t, p) { if (p in t) return t[p]; if (typeof p !== 'string') return undefined;
    if (p === 'setStyle') return st => { estilos.push({ capa: o, st: Object.assign({}, st) }); return o; };
    if (p === 'getBounds') return () => b; if (p === 'getLatLng') return () => ({ lat: clat, lng: clon });
    if (p === 'getElement') return () => win.document.createElement('div'); return () => o; }, has() { return true; } }); return o; };
  const mapa = { _c: new Set(), setView() { return mapa; }, fitBounds() { return mapa; }, on() { return mapa; },
    addLayer(l) { mapa._c.add(l); return mapa; }, removeLayer(l) { mapa._c.delete(l); return mapa; }, hasLayer(l) { return mapa._c.has(l); },
    getZoom() { return 14; }, invalidateSize() { return mapa; }, setMaxBounds() { return mapa; }, doubleClickZoom: { disable() {}, enable() {} } };
  win.L = { map() { return mapa; }, tileLayer() { const c = capa(); mapa._c.add(c); return c; },
    polygon(coords, opts) { registro.push({ coords, opts }); return capa(); }, marker() { return capa(); }, circleMarker() { return capa(); },
    circle() { return capa(); }, divIcon() { return {}; }, latLng(a, c) { return { lat: a, lng: c }; }, latLngBounds() { return b; }, DomEvent: { stopPropagation() {} } };
  win.JSZip = function () { return { file() {}, generateAsync() { return Promise.resolve(new win.Blob([])); } }; };
}

/* Abre la copia de prueba como en el celular (sin Supabase). Devuelve la ventana y los registros de prueba. */
async function abrirApp({ clave, resp, error, respObs, errorObs, obsPendiente } = {}) {
  const html = leer(TEST).replace(/<script src="https?:\/\/[^"]*"[^>]*><\/script>/g, '');
  const errores = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errores.push(e.stack || e.message));
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://local.test/', virtualConsole: vc });
  const win = dom.window;
  const poligonos = [];
  const blobs = [];
  stubLeaflet(win, poligonos);
  win.supabase = { createClient() { return null; } };
  Object.defineProperty(win.navigator, 'onLine', { value: true, configurable: true });
  win.alert = () => {}; win.confirm = () => true; win.prompt = () => null;
  win.URL.createObjectURL = () => 'blob:clima-prueba'; win.URL.revokeObjectURL = () => {};
  win.HTMLAnchorElement.prototype.click = function () {};
  const BlobOriginal = win.Blob;
  win.Blob = class extends BlobOriginal { constructor(partes, opts) { super(partes, opts); blobs.push(partes.map(String).join('')); } };
  if (clave) win.localStorage.setItem(CLAVE_ESTABLECIMIENTO, clave);
  const ctl = { resp: resp || null, error: !!error, llamadas: [], respObs: respObs || null, errorObs: !!errorObs, obsPendiente: !!obsPendiente };
  win.fetch = fabricarFetch(ctl);
  const codigo = Array.from(win.document.querySelectorAll('script')).map(s => s.textContent).filter(Boolean).join('\n');
  // Las variables let/const del script no se ven desde un eval aparte: se exponen dentro del mismo eval (como en probar_test_aislado.js).
  try { win.eval(codigo + ';window.__geo = POTREROS_GEO; window.__climaCapas = () => _climaCapas; window.__estado = () => estado; window.__poligonos = () => poligonos; window.__config = () => CONFIG; window.__climaLeyendo = () => _climaLeyendo;'); }
  catch (e) { errores.push('ERROR AL CARGAR: ' + e.stack); }
  await dormir(150);
  return { win, dom, errores, ctl, poligonos, blobs };
}
const textoPanel = win => { const c = win.document.getElementById('clima-contenido'); return c ? c.textContent.replace(/\s+/g, ' ') : ''; };
const llamadasClima = ctl => ctl.llamadas.length;
const clic = (win, id) => { const e = win.document.getElementById(id); if (e) e.click(); return !!e; };
const evalSeguro = (win, codigo) => { try { return win.eval(codigo); } catch (e) { return null; } };
const capasMapa = win => (typeof win.__climaCapas === 'function' ? win.__climaCapas().length : -1);

(async () => {
  /* ---------- 1. Pone Chico no tiene nada del clima; La Vuelta y María Laura no usan la clave de la copia ---------- */
  console.log('\n[1] Pone Chico no tiene el clima; La Vuelta y María Laura no llevan la clave de la copia');
  for (const d of REALES_LV_ML) {
    const html = leer(path.join(d, 'index.html'));
    chequear(`${d}: sin "clave_clima_" (la clave propia es solo de la copia de prueba)`, !html.includes('clave_clima_'));
    chequear(`${d}: sin ventana "clave del clima"`, !html.includes('id="modal-clave-clima"') && !html.includes('id="clima-clave"'));
  }
  for (const d of REALES) {
    const html = leer(path.join(d, 'index.html'));
    const meta = (html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/) || [])[1] || '';
    chequear(`${d}: sin "clima/v1"`, !html.includes('clima/v1'));
    chequear(`${d}: sin "clave_clima_"`, !html.includes('clave_clima_'));
    chequear(`${d}: sin el botón ni el panel del clima`, !html.includes('id="btn-clima"') && !html.includes('modal-clima'));
    chequear(`${d}: el motor de clima no está en la CSP`, !meta.includes(WORKER) && !meta.includes('potreros-clima'));
  }

  /* ---------- 2. la copia de prueba sí, y solo ese origen extra en connect-src ---------- */
  console.log('\n[2] la copia de prueba tiene el clima y su CSP deja salir solo al motor');
  const testHtml = leer(TEST);
  chequear('la-vuelta-test: tiene la ruta del motor', testHtml.includes('clima/v1'));
  chequear('la-vuelta-test: versión 3.3-clima (sin 3.2-clima)', testHtml.includes('3.3-clima') && !testHtml.includes('3.2-clima'));
  chequear('la-vuelta-test: CONFIG trae climaUrl y climaCampo', testHtml.includes(`"climaUrl":"${WORKER}"`) && testHtml.includes('"climaCampo":"la-vuelta"'));
  const metaTest = (testHtml.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/) || [])[1] || '';
  const connect = ((metaTest.match(/connect-src ([^;]*)/) || [])[1] || '').trim().split(/\s+/);
  chequear("la-vuelta-test: connect-src = 'self' + el origen del motor, nada más",
    connect.length === 2 && connect[0] === "'self'" && connect[1] === new URL(WORKER).origin, connect.join(' '));

  /* ---------- 3. sin clave no se pide nada ---------- */
  console.log('\n[3] sin clave, ningún pedido al motor');
  const sinClave = await abrirApp({});
  chequear('al abrir no hay pedido al motor', llamadasClima(sinClave.ctl) === 0, 'pedidos: ' + llamadasClima(sinClave.ctl));
  if (typeof sinClave.win.climaLeer === 'function') {
    await sinClave.win.climaLeer('manual');
    chequear('climaLeer() sin clave tampoco pide nada', llamadasClima(sinClave.ctl) === 0);
  } else chequear('existe climaLeer()', false, 'falta la función');
  sinClave.dom.window.close();

  /* ---------- 4. con clave y 200 ---------- */
  console.log('\n[4] con clave y 200: el panel muestra el aviso, la lluvia, los días, las fuentes y el potrero');
  const ok = await abrirApp({ clave: CLAVE, resp: { status: 200, body: respuesta([alerta()]) } });
  chequear('sin errores al cargar la app', ok.errores.length === 0, ok.errores[0]);
  chequear('el pedido va al motor con la ruta y la clave en el encabezado',
    ok.ctl.llamadas.length >= 1 && ok.ctl.llamadas[0].url === WORKER + '/clima/v1/la-vuelta/resumen' && ok.ctl.llamadas[0].clave === CLAVE,
    JSON.stringify(ok.ctl.llamadas[0]));
  let t = textoPanel(ok.win);
  chequear('muestra la fecha de los datos ("Datos al ...")', /Datos al \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/.test(t), t.slice(0, 160));
  chequear('muestra el nombre del aviso', t.includes('Tormentas fuertes'));
  chequear('muestra el aviso fijo', t.includes('Tormenta fuerte: precaución con animales en potreros bajos.'));
  chequear('nivel: la zona del aviso cubre el campo', t.includes('La zona del aviso cubre el campo'));
  chequear('desde / hasta en hora local', /Desde \d{2}\/\d{2} \d{2}:\d{2} hasta \d{2}\/\d{2} \d{2}:\d{2}/.test(t));
  const enlace = ok.win.document.querySelector('#clima-contenido a[href="https://www.inumet.gub.uy/aviso-prueba"]');
  chequear('enlace "Ver en INUMET"', !!enlace && enlace.textContent.includes('Ver en INUMET'));
  chequear('lluvia 24 h en mm', t.includes('12,5 mm'), t.slice(0, 300));
  chequear('lluvia 48 h sin dato: guion', /48 h[^0-9]*—/.test(t) || t.includes('—'));
  chequear('lluvia 48 h incompleta: "(pronóstico incompleto)"', t.includes('(pronóstico incompleto)'));
  const filas = [...ok.win.document.querySelectorAll('#clima-contenido table tbody tr')].map(r => r.textContent);
  chequear('tabla de días: hoy y mañana', filas.some(f => f.includes(ddmm(diaIso(0)))) && filas.some(f => f.includes(ddmm(diaIso(1)))), filas.join(' | '));
  chequear('tabla de días: no muestra el día de ayer', !filas.some(f => f.includes(ddmm(diaIso(-1)))), filas.join(' | '));
  chequear('día con lluvia parcial marcado con *', filas.some(f => f.includes('*')));
  chequear('atribución MET Norway', t.includes('Data from MET Norway (CC BY 4.0)'));
  chequear('atribución INUMET', t.includes('Fuente: INUMET'));
  chequear('potrero de la zona listado (CERRO)', t.includes('Potreros en la zona: CERRO'), t.slice(0, 400));
  chequear('potrero fuera de la zona no listado (EMBARCADERO)', !t.includes('EMBARCADERO'));
  chequear('el aviso se pinta como polígono en el mapa', ok.poligonos.some(r => JSON.stringify(r.coords) === JSON.stringify(CUADRADO)),
    'polígonos: ' + ok.poligonos.length);
  chequear('el botón del clima abre el panel', (() => {
    const btn = ok.win.document.getElementById('btn-clima');
    const modal = ok.win.document.getElementById('modal-clima');
    if (!btn || !modal) return false;
    btn.click();
    return modal.style.display !== 'none';
  })());

  /* ---------- 5. geometría viva: un potrero nuevo entra en la zona ---------- */
  console.log('\n[5] potreros en la zona usan la geometría viva (POTREROS_GEO)');
  ok.win.__geo.push({ nombre: 'PIQUETE NUEVO', area: '1', coords: CUADRADO });
  ok.ctl.resp = { status: 200, body: respuesta([alerta()]) };
  if (typeof ok.win.climaLeer === 'function') await ok.win.climaLeer('manual');
  t = textoPanel(ok.win);
  chequear('un potrero dibujado después entra en la lista', t.includes('PIQUETE NUEVO'), t.slice(0, 400));

  /* ---------- 6. franja que solo cruza por los lados ---------- */
  console.log('\n[6] la intersección detecta un potrero cruzado solo por sus lados');
  const cruce = typeof ok.win.climaPotrerosEnZona === 'function' ? evalSeguro(ok.win, 'climaPotrerosEnZona') && ok.win.climaPotrerosEnZona([FRANJA]) : null;
  chequear('climaPotrerosEnZona existe', cruce !== null);
  chequear('la franja cruza CERRO aunque no haya vértices adentro', !!cruce && cruce.includes('CERRO'), JSON.stringify(cruce));
  chequear('la franja no toca EMBARCADERO', !!cruce && !cruce.includes('EMBARCADERO'));

  /* ---------- 7. el botón del mapa oculta y muestra los avisos ---------- */
  console.log('\n[7] mapa: el botón oculta y vuelve a mostrar los avisos');
  const antes = capasMapa(ok.win);
  clic(ok.win, 'clima-mapa');
  chequear('ocultar quita las capas de avisos del mapa', antes > 0 && capasMapa(ok.win) === 0, 'antes ' + antes + ', despues ' + capasMapa(ok.win));
  clic(ok.win, 'clima-mapa');
  chequear('mostrar las vuelve a poner', capasMapa(ok.win) > 0, 'capas ' + capasMapa(ok.win));
  ok.dom.window.close();

  /* ---------- 8. vencido: no figura como vigente ni se pinta ---------- */
  console.log('\n[8] un aviso con expires ya pasado no figura como vigente');
  const venc = await abrirApp({ clave: CLAVE, resp: { status: 200, body: respuesta([alerta({ event: 'Viento vencido', expires: ahoraIso(-3600e3) })]) } });
  t = textoPanel(venc.win);
  chequear('dice "Sin avisos de INUMET vigentes"', t.includes('Sin avisos de INUMET vigentes'), t.slice(0, 200));
  chequear('el aviso vencido no aparece en el panel (ni como vigente ni como vencido)', !t.includes('Viento vencido') && !t.includes('Aviso vencido'), t.slice(0, 300));
  const pintadosAviso = venc.poligonos.filter(r => JSON.stringify(r.coords) === JSON.stringify(CUADRADO)).length;
  chequear('el aviso vencido no tiene zona ni se pinta en el mapa', !t.includes('La zona del aviso cubre el campo') && pintadosAviso === 0,
    'polígonos del aviso: ' + pintadosAviso);
  venc.dom.window.close();

  /* ---------- 9. 401 conserva la caché y avisa ---------- */
  console.log('\n[9] 401: avisa y conserva la caché');
  const c401 = await abrirApp({ clave: CLAVE, resp: { status: 200, body: respuesta([alerta()]) } });
  c401.ctl.resp = { status: 401, body: { error: { codigo: 'clave_invalida', mensaje: 'no' } } };
  if (typeof c401.win.climaLeer === 'function') await c401.win.climaLeer('manual');
  t = textoPanel(c401.win);
  chequear('muestra "La clave del clima no es válida"', t.includes('La clave del clima no es válida'), t.slice(0, 200));
  chequear('la caché sigue: se ve el aviso anterior', t.includes('Tormentas fuertes'));
  c401.dom.window.close();

  /* ---------- 10. 503 sin datos ---------- */
  console.log('\n[10] 503: el motor todavía no tiene datos');
  const c503 = await abrirApp({ clave: CLAVE, resp: { status: 503, body: { error: { codigo: 'sin_datos', mensaje: 'no' } } } });
  chequear('muestra "El motor todavía no tiene datos"', textoPanel(c503.win).includes('El motor todavía no tiene datos'));
  c503.dom.window.close();

  /* ---------- 11. error de red: caché con su fecha ---------- */
  console.log('\n[11] sin señal: se muestra la caché con su fecha');
  const red = await abrirApp({ clave: CLAVE, resp: { status: 200, body: respuesta([alerta()]) } });
  red.ctl.error = true;
  if (typeof red.win.climaLeer === 'function') await red.win.climaLeer('manual');
  t = textoPanel(red.win);
  chequear('muestra "Sin conexión: se muestran los datos guardados"', t.includes('Sin conexión: se muestran los datos guardados'), t.slice(0, 200));
  chequear('sigue mostrando el aviso y la fecha de los datos', t.includes('Tormentas fuertes') && /Datos al \d{2}\/\d{2}\/\d{4}/.test(t));
  red.dom.window.close();

  /* ---------- 12. texto remoto escapado ---------- */
  console.log('\n[12] texto que llega del motor va escapado');
  const esc = await abrirApp({ clave: CLAVE, resp: { status: 200, body: respuesta([alerta({ event: '<img src=x onerror="alert(1)">', aviso: '<b>negrita</b>' })]) } });
  const cont = esc.win.document.getElementById('clima-contenido');
  chequear('no se crea ningún <img> desde el texto remoto', !!cont && cont.querySelector('img') === null);
  chequear('el texto se muestra literal', !!cont && cont.textContent.includes('<img src=x onerror="alert(1)">') && cont.textContent.includes('<b>negrita</b>'));
  esc.dom.window.close();

  /* ---------- 13. la clave no sale en el Backup JSON ni en estado; se guarda por la ventana ---------- */
  console.log('\n[13] la clave no sale en exportaciones ni en el estado');
  const bk = await abrirApp({ resp: { status: 200, body: respuesta([alerta()]) } });
  const campo = bk.win.document.getElementById('clave-clima-input');
  chequear('la ventana "Clave del clima" tiene campo tipo contraseña', !!campo && campo.type === 'password');
  if (campo) {
    campo.value = CLAVE;
    clic(bk.win, 'clave-clima-guardar');
    await dormir(120);
  }
  chequear('la clave se guardó en este equipo', bk.win.localStorage.getItem(CLAVE_ESTABLECIMIENTO) === CLAVE);
  chequear('el campo de la ventana queda vacío (la clave no se queda en pantalla)', !campo || campo.value === '');
  chequear('la clave no está en el HTML de la página', !bk.win.document.body.innerHTML.includes(CLAVE));
  // La copia de prueba (variante Campo) no tiene el botón "Hacer backup" (solo lo tienen la PC y la móvil completa, que son
  // apps reales). El backup es el JSON del estado: se mira lo que la app guarda con su STORAGE_KEY y el estado en memoria.
  const guardado = bk.win.localStorage.getItem('la_vuelta_test_potreros_v1') || '';
  chequear('la app guardó su estado (STORAGE_KEY)', guardado.length > 0);
  chequear('lo que se guarda de la app (base del backup) no contiene la clave', !guardado.includes(CLAVE));
  chequear('lo que se guarda de la app no contiene "clave_clima_" ni "clima_v1"', !guardado.includes('clave_clima_') && !guardado.includes('clima_v1'));
  chequear('el estado en memoria no contiene la clave', typeof bk.win.__estado === 'function' && !JSON.stringify(bk.win.__estado()).includes(CLAVE));
  bk.dom.window.close();

  /* ---------- 14. el borrado de la clave no pide nada ---------- */
  console.log('\n[14] borrar la clave: no se pide nada más');
  const bo = await abrirApp({ clave: CLAVE, resp: { status: 200, body: respuesta([alerta()]) } });
  const antesBorrar = bo.ctl.llamadas.length;
  clic(bo.win, 'clave-clima-borrar');
  await dormir(50);
  chequear('borrar quita la clave de este equipo', bo.win.localStorage.getItem(CLAVE_ESTABLECIMIENTO) === null);
  chequear('después de borrar no hay pedidos al motor', bo.ctl.llamadas.length === antesBorrar);
  bo.dom.window.close();

  /* ---------- 15. resaltado: el color del aviso llega a la capa del potrero ---------- */
  console.log('\n[15] el aviso resalta los potreros de su zona y el resaltado se quita al ocultar');
  const hl = await abrirApp({ clave: CLAVE, resp: { status: 200, body: respuesta([alerta()]) } });
  const capaDe = n => (hl.win.__poligonos()[n] || {}).layer;
  const estilosDe = capa => hl.win.__estilos.filter(e => e.capa === capa);
  const esResaltado = e => !!e && e.st.fillOpacity >= 0.4 && e.st.weight === 3;
  const ultimoEstilo = capa => { const l = estilosDe(capa); return l.length ? l[l.length - 1] : null; };
  chequear('CERRO (en la zona) recibe el color del aviso', !!capaDe('CERRO') && estilosDe(capaDe('CERRO')).some(esResaltado));
  chequear('EMBARCADERO (fuera de la zona) no recibe el color del aviso', !!capaDe('EMBARCADERO') && !estilosDe(capaDe('EMBARCADERO')).some(esResaltado));
  hl.win.refrescarColoresMapa();
  chequear('un repintado del mapa con el aviso visible conserva el resaltado', esResaltado(ultimoEstilo(capaDe('CERRO'))), JSON.stringify(ultimoEstilo(capaDe('CERRO'))));
  clic(hl.win, 'clima-mapa');
  chequear('al ocultar los avisos, CERRO vuelve al estilo de la app', !!ultimoEstilo(capaDe('CERRO')) && !esResaltado(ultimoEstilo(capaDe('CERRO'))), JSON.stringify(ultimoEstilo(capaDe('CERRO'))));
  hl.dom.window.close();

  /* ---------- 16. el enlace solo va a INUMET ---------- */
  console.log('\n[16] el enlace solo se crea para www.inumet.gub.uy');
  const otroDominio = await abrirApp({ clave: CLAVE, resp: { status: 200, body: respuesta([alerta({ url: 'https://otro.ejemplo.com/aviso' })]) } });
  chequear('una url https de otro dominio no produce ningún enlace', otroDominio.win.document.querySelectorAll('#clima-contenido a').length === 0,
    otroDominio.win.document.querySelectorAll('#clima-contenido a').length + ' enlace(s)');
  otroDominio.dom.window.close();

  /* ---------- 17. "viejos" sale de la fecha de los datos ---------- */
  console.log('\n[17] "viejos" sale de la fecha de los datos (generado_en)');
  const viejos = await abrirApp({ clave: CLAVE, resp: { status: 200, body: Object.assign(respuesta([alerta()]), { generado_en: ahoraIso(-13 * 3600e3) }) } });
  chequear('datos de hace 13 h, leídos ahora: dice "(viejos)"', textoPanel(viejos.win).includes('(viejos)'), textoPanel(viejos.win).slice(0, 160));
  viejos.dom.window.close();
  const frescos = await abrirApp({ clave: CLAVE, resp: { status: 200, body: respuesta([alerta()]) } });
  chequear('datos de hace 10 min: no dice "(viejos)"', !textoPanel(frescos.win).includes('(viejos)'), textoPanel(frescos.win).slice(0, 160));
  frescos.dom.window.close();

  /* ---------- 18. sin climaUrl o climaCampo no se pide nada ---------- */
  console.log('\n[18] sin climaUrl o climaCampo en el CONFIG, climaLeer no pide nada');
  const sinUrl = await abrirApp({ clave: CLAVE, resp: { status: 200, body: respuesta([alerta()]) } });
  const cfg = sinUrl.win.__config();
  const urlOriginal = cfg.climaUrl, campoOriginal = cfg.climaCampo;
  const antesSinUrl = sinUrl.ctl.llamadas.length;
  cfg.climaUrl = '';
  const retSinUrl = await sinUrl.win.climaLeer();
  chequear('sin climaUrl: devuelve false y no pide nada', retSinUrl === false && sinUrl.ctl.llamadas.length === antesSinUrl, 'devuelve ' + retSinUrl + ', pedidos ' + (sinUrl.ctl.llamadas.length - antesSinUrl));
  cfg.climaUrl = urlOriginal; cfg.climaCampo = '';
  const retSinCampo = await sinUrl.win.climaLeer();
  chequear('sin climaCampo: devuelve false y no pide nada', retSinCampo === false && sinUrl.ctl.llamadas.length === antesSinUrl, 'devuelve ' + retSinCampo + ', pedidos ' + (sinUrl.ctl.llamadas.length - antesSinUrl));
  cfg.climaCampo = campoOriginal;
  sinUrl.dom.window.close();

  /* ---------- 19. mensajes: HTTP 500 no es "sin conexión" ---------- */
  console.log('\n[19] HTTP 500: mensaje de error del motor (no de sin conexión)');
  const e500 = await abrirApp({ clave: CLAVE, resp: { status: 500, body: { error: { codigo: 'interno', mensaje: 'no' } } } });
  const t500 = textoPanel(e500.win);
  chequear('muestra "El motor del clima tuvo un error: se muestran los datos guardados"', t500.includes('El motor del clima tuvo un error: se muestran los datos guardados'), t500.slice(0, 200));
  chequear('HTTP 500 no dice "Sin conexión"', !t500.includes('Sin conexión'), t500.slice(0, 200));
  e500.dom.window.close();

  /* ---------- 20. cruce: anillo abierto cuyo único cruce está en su arista de cierre ---------- */
  console.log('\n[20] la intersección también prueba la arista de cierre de un anillo abierto');
  const cierre = await abrirApp({});
  const PADDOCK_ABIERTO = [[-3, -3], [-3, -2], [-1, -2]];   // geometría de prueba con enteros exactos (no es un potrero real)
  const ANILLO_ABIERTO = [[-2, -3], [-1, -3], [2, 1]];      // no repite el primer vértice; sus cruces con el paddock son con su arista de cierre
  cierre.win.__geo.push({ nombre: 'PRUEBA CIERRE', area: '1', coords: PADDOCK_ABIERTO });
  const zAbierto = cierre.win.climaPotrerosEnZona([ANILLO_ABIERTO]);
  chequear('anillo abierto: el potrero entra en la zona por la arista de cierre', zAbierto.includes('PRUEBA CIERRE'), JSON.stringify(zAbierto));
  const zCerrado = cierre.win.climaPotrerosEnZona([[...ANILLO_ABIERTO, ANILLO_ABIERTO[0]]]);
  chequear('anillo cerrado (repite el primer vértice): el mismo resultado', zCerrado.includes('PRUEBA CIERRE'), JSON.stringify(zCerrado));
  cierre.dom.window.close();

  /* ---------- 21. banner del aviso: color por nivel, texto, visibilidad, botón ---------- */
  console.log('\n[21] banner del aviso: color por nivel, texto y visibilidad');
  const rgb = hex => { const n = parseInt(hex.slice(1), 16); return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`; };
  const bannerDe = w => w.document.getElementById('clima-banner');
  const bannerVisible = w => { const b = bannerDe(w); return !!b && b.style.display !== 'none'; };
  const fondoBanner = w => { const b = bannerDe(w); return b ? b.style.backgroundColor : null; };
  const bannerTxt = w => { const b = bannerDe(w); return b ? b.textContent.replace(/\s+/g, ' ') : ''; };
  const abrirCon = alertas => abrirApp({ clave: CLAVE, resp: { status: 200, body: respuesta(alertas) } });
  for (const [nivel, nombre, fondo, texto] of [['amarilla', 'AMARILLO', '#f5c400', '#1a1a1a'], ['naranja', 'NARANJA', '#f08c00', '#1a1a1a'], ['roja', 'ROJO', '#c92a2a', '#ffffff']]) {
    const w = await abrirCon([alerta({ color: nivel })]);
    const b = bannerDe(w.win);
    chequear(`${nivel}: el banner se ve con su fondo`, bannerVisible(w.win) && fondoBanner(w.win) === rgb(fondo), fondoBanner(w.win));
    chequear(`${nivel}: el texto del banner es ${texto}`, !!b && b.style.color === rgb(texto), b ? b.style.color : null);
    chequear(`${nivel}: dice "Aviso ${nombre} de INUMET"`, bannerTxt(w.win).includes(`Aviso ${nombre} de INUMET`), bannerTxt(w.win));
    w.dom.window.close();
  }
  const sinColor = await abrirCon([alerta({ color: '', severity: 'Severe' })]);
  chequear('severity Severe sin color: banner naranja', fondoBanner(sinColor.win) === rgb('#f08c00'), fondoBanner(sinColor.win));
  chequear('color estimado: el panel lo dice', textoPanel(sinColor.win).includes('color estimado por severidad (INUMET no publica tabla)'), textoPanel(sinColor.win).slice(0, 200));
  chequear('color estimado: la nota no sale en el banner', !bannerTxt(sinColor.win).includes('color estimado'));
  sinColor.dom.window.close();
  const conColor = await abrirCon([alerta({ color: 'roja', severity: 'Minor' })]);
  chequear('color enviado gana sobre la severidad', fondoBanner(conColor.win) === rgb('#c92a2a'), fondoBanner(conColor.win));
  chequear('color enviado: el panel no pone la nota de estimado', !textoPanel(conColor.win).includes('color estimado'));
  conColor.dom.window.close();
  const dos = await abrirCon([alerta({ color: 'amarilla', event: 'Lluvia leve', identifier: 'inumet-prueba-0' }), alerta({ color: 'roja', event: 'Tormenta roja', identifier: 'inumet-prueba-2' })]);
  chequear('dos avisos: banner con el color más grave y su evento', fondoBanner(dos.win) === rgb('#c92a2a') && bannerTxt(dos.win).includes('Tormenta roja'), bannerTxt(dos.win));
  chequear('dos avisos: "(+1 más)"', bannerTxt(dos.win).includes('(+1 más)'), bannerTxt(dos.win));
  dos.dom.window.close();
  const escBanner = await abrirCon([alerta({ color: 'roja', event: '<img src=x onerror="alert(1)">' })]);
  chequear('banner: el texto remoto no crea ningún <img>', !!bannerDe(escBanner.win) && bannerDe(escBanner.win).querySelector('img') === null);
  chequear('banner: el texto remoto se muestra literal', bannerTxt(escBanner.win).includes('<img src=x'), bannerTxt(escBanner.win));
  escBanner.dom.window.close();
  const sinAvisos = await abrirCon([]);
  chequear('sin avisos: el banner está oculto', !bannerVisible(sinAvisos.win));
  sinAvisos.dom.window.close();
  const vencBanner = await abrirCon([alerta({ expires: ahoraIso(-3600e3) })]);
  chequear('aviso vencido: el banner está oculto', !bannerVisible(vencBanner.win));
  vencBanner.dom.window.close();
  const ban = await abrirCon([alerta({ color: 'roja' })]);
  chequear('banner: dice la hora (hh:mm) y los potreros en la zona', /hasta \d{2}:\d{2} · \d+ potreros en la zona/.test(bannerTxt(ban.win)), bannerTxt(ban.win));
  clic(ban.win, 'clima-mapa');
  chequear('con los avisos ocultos en el mapa, el banner sigue visible', bannerVisible(ban.win));
  clic(ban.win, 'clima-banner');
  chequear('tocar el banner abre el panel del clima', ban.win.document.getElementById('modal-clima').style.display !== 'none');
  ban.dom.window.close();
  const btnCon = await abrirCon([alerta({ color: 'roja' })]);
  chequear('botón: "🌦️ Clima ⚠️" con aviso vigente', btnCon.win.document.getElementById('btn-clima').textContent.includes('⚠️'), btnCon.win.document.getElementById('btn-clima').textContent);
  btnCon.dom.window.close();
  const btnSin = await abrirCon([]);
  chequear('botón: sin aviso no tiene ⚠️', !btnSin.win.document.getElementById('btn-clima').textContent.includes('⚠️'));
  btnSin.dom.window.close();

  /* ---------- 22. resaltado por nivel, restauración, color más grave, arranque tardío ---------- */
  console.log('\n[22] resaltado por nivel; el color más grave gana; se restaura al ocultar; potreros que llegan tarde');
  const AMPLIO = [[clat - 0.02, clon - 0.02], [clat - 0.02, clon + 0.02], [clat + 0.02, clon + 0.02], [clat + 0.02, clon - 0.02], [clat - 0.02, clon - 0.02]];
  const estilosDe2 = (w, n) => { const it = w.__poligonos()[n]; return it && it.layer ? w.__estilos.filter(e => e.capa === it.layer) : []; };
  const ultimo2 = (w, n) => { const l = estilosDe2(w, n); return l.length ? l[l.length - 1].st : null; };
  const resaltado = st => !!st && st.fillOpacity >= 0.4 && st.weight === 3;
  for (const [nivel, relleno, borde] of [['amarilla', '#ffd43b', '#a68400'], ['naranja', '#ff922b', '#b35c00'], ['roja', '#e03131', '#8f1d1d']]) {
    const w = await abrirCon([alerta({ color: nivel })]);
    const st = ultimo2(w.win, 'CERRO');
    chequear(`${nivel}: CERRO se resalta con su relleno y su borde`, resaltado(st) && st.fillColor === relleno && st.color === borde && st.fillOpacity === 0.45, JSON.stringify(st));
    w.dom.window.close();
  }
  const fuera = await abrirCon([alerta({ color: 'roja' })]);
  chequear('fuera de la zona no hay resaltado (EMBARCADERO)', !resaltado(ultimo2(fuera.win, 'EMBARCADERO')), JSON.stringify(ultimo2(fuera.win, 'EMBARCADERO')));
  clic(fuera.win, 'clima-mapa');
  const tras = ultimo2(fuera.win, 'CERRO');
  chequear('al ocultar, CERRO vuelve al relleno de la app', !!tras && !resaltado(tras) && [0.2, 0.4, 0.55].includes(tras.fillOpacity) && tras.fillColor !== '#e03131', JSON.stringify(tras));
  clic(fuera.win, 'clima-mapa');
  fuera.dom.window.close();
  const mix = await abrirCon([alerta({ color: 'amarilla', poligonos: [AMPLIO], identifier: 'inumet-prueba-a' }), alerta({ color: 'roja', identifier: 'inumet-prueba-b' })]);
  chequear('potrero en zona amarilla y roja toma el rojo', ultimo2(mix.win, 'CERRO').fillColor === '#e03131', JSON.stringify(ultimo2(mix.win, 'CERRO')));
  mix.dom.window.close();
  const reg = await abrirCon([alerta({ color: 'roja' })]);
  chequear('polígono regional: contorno punteado del color del nivel y relleno suave',
    reg.poligonos.some(r => r.opts.dashArray === '6 4' && r.opts.fillOpacity === 0.06 && r.opts.color === '#8f1d1d' && r.opts.weight === 2),
    JSON.stringify(reg.poligonos.map(r => r.opts).slice(-3)));
  reg.dom.window.close();
  const tarde = await abrirCon([alerta({ color: 'roja' })]);
  const PP = tarde.win.__poligonos();
  const guardados = Object.assign({}, PP);
  Object.keys(PP).forEach(k => { delete PP[k]; });
  tarde.win.climaPintarMapa();
  Object.assign(PP, guardados);
  tarde.win.refrescarColoresMapa();
  chequear('potrero dibujado después del arranque se resalta igual', resaltado(ultimo2(tarde.win, 'CERRO')) && ultimo2(tarde.win, 'CERRO').fillColor === '#e03131', JSON.stringify(ultimo2(tarde.win, 'CERRO')));
  tarde.dom.window.close();

  /* ---------- 23. el polígono regional no roba toques; el reloj repinta solo si cambia algo; partes tapadas ---------- */
  console.log('\n[23] polígono regional no interactivo; reloj con firma; partes tapadas y ocultas sin resaltar');
  const reg2 = await abrirCon([alerta({ color: 'roja' })]);
  chequear('polígono regional creado con interactive:false', reg2.poligonos.some(r => r.opts.dashArray === '6 4' && r.opts.interactive === false),
    JSON.stringify(reg2.poligonos.filter(r => r.opts.dashArray === '6 4').map(r => r.opts)));
  const tick = w => { if (typeof w.climaTick === 'function') w.climaTick(); else chequear('climaTick existe', false, 'falta la función'); };
  const n0 = reg2.poligonos.length;
  tick(reg2.win);
  tick(reg2.win);
  chequear('dos ticks con los mismos datos no repintan el mapa', reg2.poligonos.length === n0, 'polígonos nuevos: ' + (reg2.poligonos.length - n0));
  const claveCache = 'la_vuelta_test_clima_v1';   // CLIMA_CACHE_KEY = ESTABLECIMIENTO + '_clima_v1'
  const cambiar = fn => { const obj = JSON.parse(reg2.win.localStorage.getItem(claveCache)); fn(obj.datos.alertas[0]); reg2.win.localStorage.setItem(claveCache, JSON.stringify(obj)); };
  const antesCambio = reg2.poligonos.length;
  cambiar(a => { a.expires = ahoraIso(3 * 3600e3); });
  tick(reg2.win);
  chequear('cambia el vencimiento de un aviso vigente: un tick repinta', reg2.poligonos.length > antesCambio, 'polígonos nuevos: ' + (reg2.poligonos.length - antesCambio));
  const trasCambio = reg2.poligonos.length;
  tick(reg2.win);
  chequear('el tick siguiente con los mismos datos no repinta', reg2.poligonos.length === trasCambio, 'polígonos nuevos: ' + (reg2.poligonos.length - trasCambio));
  cambiar(a => { a.expires = ahoraIso(-1000); });
  tick(reg2.win);
  chequear('un aviso que vence entre ticks: el banner se oculta', !bannerVisible(reg2.win));
  chequear('un aviso que vence entre ticks: sale del mapa', capasMapa(reg2.win) === 0, 'capas ' + capasMapa(reg2.win));
  reg2.dom.window.close();
  const oc = await abrirCon([alerta({ color: 'roja' })]);
  oc.win.__poligonos().CERRO.oculto = true;
  oc.win.refrescarColoresMapa();
  const stOc = ultimo2(oc.win, 'CERRO');
  chequear('potrero oculto (doble no visible) no recibe el resaltado', !!stOc && !resaltado(stOc), JSON.stringify(stOc));
  oc.dom.window.close();
  const tp = await abrirCon([alerta({ color: 'roja' })]);
  tp.win.parteTapada = n => n === 'CERRO';
  tp.win.refrescarColoresMapa();
  const stTp = ultimo2(tp.win, 'CERRO');
  chequear('parte tapada: conserva su estilo punteado de la app', !!stTp && stTp.dashArray === '4 4' && !resaltado(stTp), JSON.stringify(stTp));
  tp.dom.window.close();

  /* ---------- 24. sección "Medido en INIA": nombre, distancia, lluvia, ETP, tabla y nota ---------- */
  console.log('\n[24] sección "Medido en INIA"');
  const ini = await abrirApp({ clave: CLAVE, resp: { status: 200, body: respuesta([alerta()], inia()) } });
  const ti = textoPanel(ini.win);
  chequear('muestra "Medido en INIA (INIA Tacuarembó - La Magnolia, 50 km)"', ti.includes('Medido en INIA (INIA Tacuarembó - La Magnolia, 50 km)'), ti.slice(0, 300));
  chequear('último dato 08/12, sin "(atrasado)"', ti.includes('Último dato: 08/12') && !ti.includes('(atrasado)'), ti.slice(0, 300));
  chequear('lluvia de los últimos 7 días', ti.includes('Lluvia últimos 7 días: 12,3 mm'), ti.slice(0, 300));
  chequear('lluvia de los últimos 30 días', ti.includes('Lluvia últimos 30 días: 40,1 mm'), ti.slice(0, 300));
  chequear('agua que pierde el pasto (ETP) 7 días', ti.includes('Agua que pierde el pasto (ETP) 7 días: 18,4 mm'), ti.slice(0, 300));
  chequear('sin helada: no aparece la línea', !ti.includes('Hubo helada'));
  const tablaIni = ini.win.document.querySelector('#clima-contenido table.clima-tabla-inia');
  const filasIni = tablaIni ? [...tablaIni.querySelectorAll('tbody tr')].map(r => r.textContent.replace(/\s+/g, ' ').trim()) : [];
  chequear('tabla de INIA: últimos 7 días', filasIni.length === 7, filasIni.join(' | ') || 'sin tabla');
  chequear('tabla de INIA: el día sin dato muestra —', filasIni.length === 7 && filasIni[4].includes('06/12/2026') && filasIni[4].includes('—'), filasIni.join(' | '));
  chequear('tabla de INIA: el último día trae sus mm', filasIni.length === 7 && filasIni[6].includes('08/12/2026') && filasIni[6].includes('4 mm'), filasIni.join(' | '));
  chequear('nota fija con la distancia', ti.includes('Medido a 50 km. No son mediciones del campo.'), ti.slice(0, 300));
  chequear('la sección va después de los días del pronóstico y antes de la atribución',
    ti.indexOf('Medido en INIA') > ti.indexOf('Próximas 72 h') && ti.indexOf('Medido en INIA') < ti.indexOf('Data from MET Norway'), ti.slice(0, 300));
  chequear('atribución "Fuente: INIA GRAS…" cuando hay observado', ti.includes('Fuente: INIA GRAS – Banco de Datos Agroclimáticos (gras.inia.uy)'), ti.slice(-300));
  ini.dom.window.close();

  /* ---------- 24b. casos del bloque INIA ---------- */
  const nulo = await abrirApp({ clave: CLAVE, resp: { status: 200, body: respuesta([alerta()]) } });
  chequear('observado null: "Sin datos de INIA por ahora"', textoPanel(nulo.win).includes('Sin datos de INIA por ahora'), textoPanel(nulo.win).slice(0, 200));
  chequear('observado null: no hay sección de INIA', !textoPanel(nulo.win).includes('Medido en INIA'));
  nulo.dom.window.close();
  const atrasado = await abrirApp({ clave: CLAVE, resp: { status: 200, body: respuesta([alerta()], inia({ vencido: true })) } });
  chequear('vencido: "Último dato: 08/12 (atrasado)"', textoPanel(atrasado.win).includes('Último dato: 08/12 (atrasado)'), textoPanel(atrasado.win).slice(0, 300));
  atrasado.dom.window.close();
  const helada = await abrirApp({ clave: CLAVE, resp: { status: 200, body: respuesta([alerta()], inia({ helada_ultimos_7d: true })) } });
  chequear('helada en 7 días: "Hubo helada en los últimos 7 días"', textoPanel(helada.win).includes('Hubo helada en los últimos 7 días'), textoPanel(helada.win).slice(0, 300));
  helada.dom.window.close();
  const faltan = await abrirApp({ clave: CLAVE, resp: { status: 200, body: respuesta([alerta()], inia({ acumulados: {
    lluvia_7d: { mm: 12.3, dias_con_dato: 7, dias_esperados: 7 }, lluvia_30d: { mm: 30.5, dias_con_dato: 28, dias_esperados: 30 }, etp_7d: { mm: 18.4, dias_con_dato: 7, dias_esperados: 7 } } })) } });
  chequear('30 días con 28 de 30 datos: "(faltan 2 días)"', textoPanel(faltan.win).includes('Lluvia últimos 30 días: 30,5 mm (faltan 2 días)'), textoPanel(faltan.win).slice(0, 300));
  faltan.dom.window.close();
  const escIni = await abrirApp({ clave: CLAVE, resp: { status: 200, body: respuesta([alerta()], inia({ estacion: { nombre: '<img src=x onerror="alert(1)">', distancia_km: 50 } })) } });
  const contEsc = escIni.win.document.getElementById('clima-contenido');
  chequear('nombre de la estación: no se crea ningún <img>', !!contEsc && contEsc.querySelector('img') === null);
  chequear('nombre de la estación: se muestra literal', !!contEsc && contEsc.textContent.includes('<img src=x onerror="alert(1)">'));
  escIni.dom.window.close();
  const sinObsAtrib = respuesta([alerta()], null);
  sinObsAtrib.fuentes.push({ id: 'inia-gras', atribucion: 'Fuente: INIA GRAS – Banco de Datos Agroclimáticos (gras.inia.uy)', ultima_ok: null, ultimo_error: null });
  const sa = await abrirApp({ clave: CLAVE, resp: { status: 200, body: sinObsAtrib } });
  chequear('sin observado, la atribución de INIA no aparece', !textoPanel(sa.win).includes('INIA GRAS'), textoPanel(sa.win).slice(0, 200));
  sa.dom.window.close();

  /* ---------- 25. "Lluvia: campo vs INIA (últimos 30 días)" ---------- */
  console.log('\n[25] "Lluvia: campo vs INIA (últimos 30 días)"');
  const LLUVIA_INIA = { '2026-11-03': 20.3, '2026-11-04': 0.5, '2026-11-07': 3, '2026-11-10': 10 };
  const largo = diasINIA(10, '2026-11-10', iso => (iso in LLUVIA_INIA ? LLUVIA_INIA[iso] : 0));
  const regLluvia = (fecha, mm) => ({ id: 'r' + fecha + '-' + mm, fecha: fecha, mm: mm, dispositivo: 'celu', usuario: 'Pedro' });
  const respCmp = { status: 200, body: respuesta([alerta()], inia()) };
  const obsLargo = { status: 200, body: { observado: inia({ dias: largo }) } };
  const cmp = await abrirApp({ clave: CLAVE, resp: respCmp, respObs: obsLargo });
  cmp.win.__estado().lluvias.push(regLluvia('04/11/2026', 40), regLluvia('06/11/2026', 5), regLluvia('06/11/2026', 2.5));
  cmp.win.climaRender();
  const filasL = w => [...w.document.querySelectorAll('#clima-contenido .clima-fila-lluvia')].map(e => e.textContent.replace(/\s+/g, ' ').trim());
  const L = filasL(cmp.win);
  const tc = textoPanel(cmp.win);
  chequear('encabezado "Lluvia: campo vs INIA (últimos 10 días)" (INIA de 10 días)', tc.includes('Lluvia: campo vs INIA (últimos 10 días)'), tc.slice(0, 200));
  chequear('línea de explicación de la mañana siguiente', tc.includes('El campo anota la lluvia a la mañana siguiente; por eso se compara con INIA del día anterior y ese día.'));
  chequear('04/11: "Campo 40 mm · INIA 20,8 mm" (INIA 03/11 + 04/11)', L.some(f => f.includes('Campo 40 mm · INIA 20,8 mm')), L.join(' | '));
  chequear('06/11: dos registros se suman ("Campo 7,5 mm")', L.some(f => f.startsWith('06/11 · Campo 7,5 mm · INIA 0 mm')), L.join(' | '));
  chequear('10/11: INIA 10 mm sin registro en el campo', L.some(f => f.includes('10/11 · Campo — · INIA 10 mm (sin registro en el campo)')), L.join(' | '));
  chequear('07/11: INIA 3 mm sin registro no da fila', !L.some(f => f.startsWith('07/11')), L.join(' | '));
  chequear('03/11: INIA 20,3 mm cubierto por el registro del 04/11, no da fila', !L.some(f => f.startsWith('03/11')), L.join(' | '));
  chequear('orden: más nuevas primero (10/11, 06/11, 04/11)', L.length === 3 && L[0].startsWith('10/11') && L[1].startsWith('06/11') && L[2].startsWith('04/11'), L.join(' | '));
  chequear('totales: "Total campo: 47,5 mm · Total INIA: 33,8 mm"', tc.includes('Total campo: 47,5 mm · Total INIA: 33,8 mm'), tc.slice(0, 400));
  chequear('con registros no aparece el aviso de "no hay lluvias"', !tc.includes('No hay lluvias registradas en el campo en estos días'));
  cmp.dom.window.close();

  const sinReg = await abrirApp({ clave: CLAVE, resp: respCmp, respObs: obsLargo });
  chequear('sin registros del campo en la ventana: lo dice', textoPanel(sinReg.win).includes('No hay lluvias registradas en el campo en estos días'), textoPanel(sinReg.win).slice(0, 200));
  sinReg.dom.window.close();

  const muchos = await abrirApp({ clave: CLAVE, resp: respCmp, respObs: { status: 200, body: { observado: inia({ dias: diasINIA(22, '2026-11-10', () => 0) }) } } });
  for(let i = 0; i < 22; i++){
    const d = new Date(Date.UTC(2026, 9, 20 + i));
    muchos.win.__estado().lluvias.push(regLluvia(`${p2(d.getUTCDate())}/${p2(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`, 1));
  }
  muchos.win.climaRender();
  const LM = filasL(muchos.win);
  chequear('como máximo 15 filas', LM.length === 15, 'filas: ' + LM.length);
  chequear('las 15 filas son las más nuevas (empieza 10/11 y termina 27/10)', LM.length === 15 && LM[0].startsWith('10/11') && LM[14].startsWith('27/10'), LM.join(' | '));
  chequear('los totales cuentan todas las filas, no solo las 15 (el 20/10 queda fuera: su día anterior no está)', textoPanel(muchos.win).includes('Total campo: 21 mm'), textoPanel(muchos.win).slice(0, 400));
  muchos.dom.window.close();

  /* ---------- 26. /observado va después de /resumen, con la clave; si falla se conserva el anterior ---------- */
  console.log('\n[26] /observado después de /resumen, con la clave; si falla se conserva el anterior');
  const CLAVE_CACHE_LV = 'la_vuelta_test_clima_v1';
  const fo = await abrirApp({ clave: CLAVE, resp: respCmp, respObs: obsLargo });
  chequear('el segundo pedido es /observado, con la clave',
    fo.ctl.llamadas.length >= 2 && fo.ctl.llamadas[0].url === WORKER + '/clima/v1/la-vuelta/resumen'
      && fo.ctl.llamadas[1].url === WORKER + '/clima/v1/la-vuelta/observado' && fo.ctl.llamadas[1].clave === CLAVE,
    JSON.stringify(fo.ctl.llamadas.slice(0, 2)));
  const cacheFo = () => JSON.parse(fo.win.localStorage.getItem(CLAVE_CACHE_LV) || 'null');
  chequear('observado_largo queda dentro de cache.datos (10 días)', !!cacheFo() && !!cacheFo().datos.observado_largo && cacheFo().datos.observado_largo.dias.length === 10,
    JSON.stringify(cacheFo() && cacheFo().datos.observado_largo || null).slice(0, 200));
  fo.ctl.errorObs = true;
  await fo.win.climaLeer('manual');
  chequear('si /observado falla, se conserva el observado_largo anterior', !!cacheFo() && !!cacheFo().datos.observado_largo && cacheFo().datos.observado_largo.dias.length === 10);
  chequear('si solo falla /observado, no hay mensaje de error',
    !textoPanel(fo.win).includes('Sin conexión') && !textoPanel(fo.win).includes('tuvo un error') && textoPanel(fo.win).includes('Tormentas fuertes'), textoPanel(fo.win).slice(0, 200));
  fo.dom.window.close();
  const bare = await abrirApp({ clave: CLAVE, resp: respCmp, respObs: { status: 200, body: inia({ dias: largo }) } });
  const cb = JSON.parse(bare.win.localStorage.getItem(CLAVE_CACHE_LV) || 'null');
  chequear('si /observado trae el bloque sin envoltorio, también se guarda', !!cb && !!cb.datos.observado_largo && cb.datos.observado_largo.dias.length === 10);
  bare.dom.window.close();
  const f401 = await abrirApp({ clave: CLAVE, resp: { status: 401, body: { error: { codigo: 'clave_invalida', mensaje: 'no' } } }, respObs: obsLargo });
  chequear('con resumen 401 no se pide /observado', f401.ctl.llamadas.length === 1, 'pedidos: ' + f401.ctl.llamadas.length);
  f401.dom.window.close();

  /* ---------- 27. /observado no frena el resumen: se pinta igual, la marca se libera; si llega después, aparece la comparación ---------- */
  console.log('\n[27] /observado pendiente: el resumen ya se ve, la marca se libera y la comparación aparece cuando llega');
  const nb = await abrirApp({ clave: CLAVE, resp: { status: 200, body: respuesta([alerta()]) }, respObs: { status: 200, body: { observado: inia({ dias: largo }) } }, obsPendiente: true });
  const tNb = textoPanel(nb.win);
  chequear('con /observado pendiente, el resumen ya se ve', tNb.includes('Tormentas fuertes') && /Datos al \d{2}\/\d{2}\/\d{4}/.test(tNb), tNb.slice(0, 200));
  chequear('con /observado pendiente, la marca de lectura ya está libre', nb.win.__climaLeyendo() === false, String(nb.win.__climaLeyendo()));
  chequear('con /observado pendiente, todavía no hay comparación', !tNb.includes('Lluvia: campo vs INIA'), tNb.slice(0, 200));
  nb.win.__estado().lluvias.push(regLluvia('04/11/2026', 40));
  nb.win.climaRender();
  chequear('/observado quedó pedido (una sola vez, con la clave)', nb.ctl.llamadas.filter(c => c.url.endsWith('/observado')).length === 1, JSON.stringify(nb.ctl.llamadas));
  if (typeof nb.ctl.liberarObs === 'function') nb.ctl.liberarObs();
  await dormir(80);
  chequear('cuando llega /observado, aparece la comparación', textoPanel(nb.win).includes('Lluvia: campo vs INIA (últimos 10 días)'), textoPanel(nb.win).slice(0, 200));
  chequear('la marca de lectura sigue libre después de /observado', nb.win.__climaLeyendo() === false);
  nb.dom.window.close();

  /* ---------- 27b. /observado que nunca responde: se corta por tiempo, sin error y sin frenar ---------- */
  console.log('\n[27b] /observado que nunca responde: corte por tiempo, sin error');
  const to = await abrirApp({ clave: CLAVE, resp: { status: 200, body: respuesta([alerta()]) }, obsPendiente: true });
  to.win.CLIMA_OBS_TIMEOUT_MS = 60;
  const retTo = await Promise.race([to.win.climaLeer('manual'), dormir(1000).then(() => 'colgado')]);
  chequear('climaLeer vuelve sin esperar a /observado', retTo === true, String(retTo));
  chequear('la marca de lectura queda libre al volver', to.win.__climaLeyendo() === false);
  await dormir(150);
  const tTo = textoPanel(to.win);
  chequear('tras el corte: el resumen sigue en pantalla, sin mensaje de error', tTo.includes('Tormentas fuertes') && !tTo.includes('Sin conexión') && !tTo.includes('tuvo un error'), tTo.slice(0, 200));
  const cTo = JSON.parse(to.win.localStorage.getItem(CLAVE_CACHE_LV) || 'null');
  chequear('tras el corte: la caché no trae observado_largo', !!cTo && cTo.datos.observado_largo === undefined, JSON.stringify(cTo && cTo.datos.observado_largo));
  to.dom.window.close();

  /* ---------- 25w. ventana: últimos 30 días de INIA; el día D cuenta si D-1 está dentro de la ventana ---------- */
  console.log('\n[25w] ventana de 30 días de INIA; el día D cuenta solo si D-1 está dentro');
  const largo35 = diasINIA(35, '2026-11-10', () => 1);
  const w35 = await abrirApp({ clave: CLAVE, resp: respCmp, respObs: { status: 200, body: { observado: inia({ dias: largo35 }) } } });
  w35.win.__estado().lluvias.push(regLluvia('10/10/2026', 3), regLluvia('12/10/2026', 5), regLluvia('13/10/2026', 2));
  w35.win.climaRender();
  const TW = textoPanel(w35.win);
  const LW = filasL(w35.win);
  chequear('título con 30 días (la ventana se recorta a 30)', TW.includes('Lluvia: campo vs INIA (últimos 30 días)'), TW.slice(0, 200));
  chequear('registro del 10/10, antes de la ventana, no da fila', !LW.some(f => f.startsWith('10/10')), LW.join(' | '));
  chequear('registro del 12/10: su día anterior (11/10) queda fuera, no da fila', !LW.some(f => f.startsWith('12/10')), LW.join(' | '));
  chequear('registro del 13/10: su día anterior (12/10) está dentro, sí da fila', LW.some(f => f.startsWith('13/10 · Campo 2 mm · INIA 2 mm')), LW.join(' | '));
  chequear('totales solo con lo que cae en la ventana', TW.includes('Total campo: 2 mm · Total INIA: 30 mm'), TW.slice(0, 400));
  w35.dom.window.close();

  /* ---------- 25i. registros inválidos del campo se ignoran (fecha, mm) ---------- */
  console.log('\n[25i] registros del campo inválidos se ignoran (fecha, mm)');
  const inv = await abrirApp({ clave: CLAVE, resp: respCmp, respObs: obsLargo });
  inv.win.__estado().lluvias.push(regLluvia('04/11/2026', 40), regLluvia('06/11/2026', 5), regLluvia('06/11/2026', 2.5));
  inv.win.__estado().lluvias.push(regLluvia('45/11/2026', 9), regLluvia('04/13/2026', 9), regLluvia('xx/11/2026', 9),
    regLluvia('07/11/2026', 0), regLluvia('08/11/2026', -3), regLluvia('09/11/2026', 'abc'));
  inv.win.climaRender();
  const LI = filasL(inv.win);
  const TI = textoPanel(inv.win);
  chequear('fecha inválida (día 45, mes 13, texto) no da fila', !LI.some(f => f.includes('Campo 9 mm')), LI.join(' | '));
  chequear('mm 0, negativo o no numérico no dan fila', !LI.some(f => f.startsWith('07/11') || f.startsWith('08/11') || f.startsWith('09/11')), LI.join(' | '));
  chequear('los totales no cambian con los inválidos', TI.includes('Total campo: 47,5 mm · Total INIA: 33,8 mm'), TI.slice(0, 400));
  inv.dom.window.close();

  /* ---------- 28. atribución de INIA cuando hay observado, aunque fuentes no la traiga ---------- */
  console.log('\n[28] atribución de INIA con observado y sin entrada en fuentes');
  const sinEntrada = respuesta([alerta()], inia());
  sinEntrada.fuentes = sinEntrada.fuentes.filter(f => f.id !== 'inia-gras');
  const at = await abrirApp({ clave: CLAVE, resp: { status: 200, body: sinEntrada } });
  chequear('muestra "Fuente: INIA GRAS – Banco de Datos Agroclimáticos (gras.inia.uy)"', textoPanel(at.win).includes('Fuente: INIA GRAS – Banco de Datos Agroclimáticos (gras.inia.uy)'), textoPanel(at.win).slice(-200));
  at.dom.window.close();

  /* ---------- 29. tabla de INIA: los últimos 7 días salen ordenados por fecha ---------- */
  console.log('\n[29] tabla de INIA ordenada por fecha aunque venga desordenada');
  const desordenado = diasINIA(10, '2026-12-08', () => 0).reverse();
  const dsd = await abrirApp({ clave: CLAVE, resp: { status: 200, body: respuesta([alerta()], inia({ dias: desordenado })) } });
  const tb = dsd.win.document.querySelector('#clima-contenido table.clima-tabla-inia');
  const fb = tb ? [...tb.querySelectorAll('tbody tr')].map(r => r.textContent.replace(/\s+/g, ' ').trim()) : [];
  chequear('primera fila 02/12/2026', fb.length === 7 && fb[0].includes('02/12/2026'), fb.join(' | ') || 'sin tabla');
  chequear('última fila 08/12/2026', fb.length === 7 && fb[6].includes('08/12/2026'), fb.join(' | ') || 'sin tabla');
  dsd.dom.window.close();

  console.log('\n' + (fallas ? fallas + ' verificacion(es) fallaron' : 'Todo OK'));
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.log('  MAL  excepción: ' + (e.stack || e)); process.exit(1); });
