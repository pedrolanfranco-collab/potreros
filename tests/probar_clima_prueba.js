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
 *
 * Uso: node tests/probar_clima_prueba.js   (sin argumentos; lee las carpetas del repo)
 */
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');

const raiz = path.join(__dirname, '..');
const TEST = 'la-vuelta-test/index.html';
const REALES = ['la-vuelta-pc', 'la-vuelta-movil', 'la-vuelta-movil-campo', 'maria-laura-pc', 'maria-laura-movil',
  'maria-laura-movil-campo', 'pone-chico-pc', 'pone-chico-movil', 'pone-chico-movil-campo'];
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
function respuesta(alertas) {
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
    fuentes: [
      { id: 'yr', atribucion: 'Data from MET Norway (CC BY 4.0)', ultima_ok: ahoraIso(-600e3), ultimo_error: null },
      { id: 'inumet', atribucion: 'Fuente: INUMET', ultima_ok: ahoraIso(-600e3), ultimo_error: null },
    ],
  };
}

/* Fetch falso: registra cada pedido al motor y responde lo que diga `ctl.resp` (o falla si `ctl.error`). */
function fabricarFetch(ctl) {
  return async (url, opts) => {
    const u = String(url);
    if (u.includes('/clima/v1/')) ctl.llamadas.push({ url: u, clave: opts && opts.headers ? opts.headers['x-clave-clima'] : undefined });
    if (ctl.error) throw new TypeError('Failed to fetch');
    const r = ctl.resp || { status: 404, body: { error: { codigo: 'no_encontrado', mensaje: 'no' } } };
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
async function abrirApp({ clave, resp, error } = {}) {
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
  const ctl = { resp: resp || null, error: !!error, llamadas: [] };
  win.fetch = fabricarFetch(ctl);
  const codigo = Array.from(win.document.querySelectorAll('script')).map(s => s.textContent).filter(Boolean).join('\n');
  // Las variables let/const del script no se ven desde un eval aparte: se exponen dentro del mismo eval (como en probar_test_aislado.js).
  try { win.eval(codigo + ';window.__geo = POTREROS_GEO; window.__climaCapas = () => _climaCapas; window.__estado = () => estado; window.__poligonos = () => poligonos; window.__config = () => CONFIG;'); }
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
  /* ---------- 1. las 9 apps reales no tienen nada del clima ---------- */
  console.log('\n[1] las 9 apps reales no tienen el clima');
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
  const esResaltado = e => !!e && e.st.color === '#c42a2a';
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

  console.log('\n' + (fallas ? fallas + ' verificacion(es) fallaron' : 'Todo OK'));
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.log('  MAL  excepción: ' + (e.stack || e)); process.exit(1); });
