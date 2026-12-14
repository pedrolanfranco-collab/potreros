/*
 * Prueba: FAENAS DE INAC en las apps (14/12/2026, a pedido de Pedro; visual aprobado el 14/12/2026).
 *
 * La PC del Lector publica en animales_caravana.faena (jsonb) la faena de cada animal faenado y en la tabla faenas_inac
 * una fila por tropa y lote. La app SOLO LEE. Se verifica:
 *  - Ficha de 🔎 Buscar caravana (PC y móvil completa): el cartel dice "Faenado el ... en ... (tropa ...), guía ..." y
 *    sale el recuadro "🥩 Faena (INAC)" (carcasa, dientes, tipificación, rendimiento al campo o "sin dato").
 *  - Sin faena, el cartel de siempre ("El SNIG lo declara faenado.") y sin recuadro.
 *  - Campo (móvil simple): la ficha queda como estaba (decisión de Pedro), aunque venga la faena.
 *  - PC: botón 🥩 Faenas INAC (La Vuelta y María Laura; Pone Chico no), en la sección Hacienda; la ventana lista las
 *    tropas de la más nueva a la más vieja con carcasa, Rend. INAC (suma carcasa / suma kg en pie de los lotes) y Rend.
 *    campo (promedio de los animales con rend); tocar la tropa abre y cierra sus lotes y animales.
 *  - Columna opcional que falta en Supabase (no corrió el SQL): el padrón se lee sin ella.
 *
 * Uso (desde la raíz, como el CI):
 *   node tests/probar_faenas_inac.js
 */
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');

const RAIZ = path.join(__dirname, '..');
let fallas = 0;
function chequear(nombre, cond, detalle){
  console.log((cond ? '  OK  ' : '  MAL ') + nombre + (cond ? '' : ' — ' + (detalle || '')));
  if(!cond) fallas++;
}
process.on('unhandledRejection', e => { chequear('la app no tiene errores sin atrapar', false, String(e && e.stack || e).split('\n').slice(0, 2).join(' | ')); });

function limites(){
  const b = { getCenter(){ return { lat: -31.98, lng: -56.34 }; }, extend(){ return b; },
    isValid(){ return true; }, pad(){ return b; }, getNorth(){ return -31.9; },
    getSouth(){ return -32.0; }, getEast(){ return -56.3; }, getWest(){ return -56.4; },
    contains(){ return true; } };
  return b;
}
function stubLeaflet(win){
  const conocidos = {
    getBounds: () => limites(), getLatLng: () => ({ lat: -31.98, lng: -56.34 }),
    getElement: () => win.document.createElement('div'),
    getTooltip: () => ({ setContent(){}, getElement(){ return win.document.createElement('div'); } }),
    getPopup: () => ({ setContent(){}, isOpen(){ return false; } }), isPopupOpen: () => false
  };
  const capa = () => {
    const o = new Proxy({ __capa: true }, {
      get(t, prop){
        if(prop in t) return t[prop];
        if(typeof prop !== 'string') return undefined;
        if(conocidos[prop]) return conocidos[prop];
        return () => o;
      }, has(){ return true; } });
    return o;
  };
  const mapa = { _capas: new Set(), setView(){ return mapa; }, fitBounds(){ return mapa; },
    on(){ return mapa; }, addLayer(l){ mapa._capas.add(l); return mapa; },
    removeLayer(l){ mapa._capas.delete(l); return mapa; }, hasLayer(l){ return mapa._capas.has(l); },
    getZoom(){ return 14; }, invalidateSize(){ return mapa; }, setMaxBounds(){ return mapa; } };
  win.L = { map(){ return mapa; }, tileLayer(){ const c = capa(); mapa._capas.add(c); return c; },
    polygon(){ return capa(); }, marker(){ return capa(); }, circleMarker(){ return capa(); },
    circle(){ return capa(); }, divIcon(){ return {}; }, latLng(a, b){ return { lat: a, lng: b }; },
    latLngBounds(){ return limites(); } };
  win.JSZip = function(){ return { file(){}, generateAsync(){ return Promise.resolve(new win.Blob([])); } }; };
}

// Datos INVENTADOS (el repo es público): tropas, caravanas, guía, fechas, kilos y frigoríficos no son reales.
const BASE = { estado_carencia: 'APTO', fecha_apto: null, producto_carencia: null, proximo_tratamiento: null,
  ultimo_peso: 455, peso_fecha: '2025-07-10', ultima_lectura: '2025-07-31', sexo: 'HEMBRA', categoria: 'Vaquillona',
  gen: '1', propietario: 'PEDRO', potrero: null, estado_vida: 'BAJA', baja_motivo: 'faenado', baja_fecha: '2025-06-15',
  baja_guia: 'X000001', rodeo: null, rodeo_fecha: null, nota: null, nota_fecha: null, en_snig: null,
  propietario_snig: null, campo_snig: null, faena: null };
const FAENA = { f: '2025-06-15', tropa: '11110002', lote: 1, frig: 'Frigorífico Dos', kg: 230.4, dent: 8, sub: 'Vaca', conf: 'A-',
  term: '1-', kg_pie: 455, dias_pie: 20, rend: 50.6 };

function padron(est){
  const fila = (id8, extra) => Object.assign({}, BASE, { establecimiento: est, id8, ide: '858000' + id8 }, extra);
  return [
    fila('90000001', { faena: FAENA }),
    fila('90000002', { categoria: 'Vaca', faena: Object.assign({}, FAENA, { lote: 2, kg: 241.3, rend: 47.8, kg_pie: 505 }) }),
    // pesada vieja: sin rend
    fila('50000003', { faena: { f: '2026-03-10', tropa: '11110001', lote: 1, frig: 'Frigorífico Uno', kg: 210, dent: 8,
      sub: 'Vaca', conf: 'C=', term: '1-', kg_pie: 400, dias_pie: 99 } }),
    // sin pesada del bastón
    fila('50000004', { faena: { f: '2026-03-10', tropa: '11110001', lote: 2, frig: 'Frigorífico Uno', kg: 350 } }),
    // faenado según el SNIG, sin datos de INAC
    fila('50000005', { baja_guia: null, faena: null }),
    fila('50000006', { estado_vida: 'ACTIVO', baja_motivo: null, baja_fecha: null, baja_guia: null }),
  ];
}
const LOTES = [
  { frigorifico_id: 1006, tropa: '11110001', lote: 1, establecimiento: 'la_vuelta', fecha: '2026-03-10', frigorifico: 'Frigorífico Uno',
    categoria: 'Vaca', cabezas: 30, muertos: 0, kg_pie: 12000, kg_clasificacion: 5600.4, rend_clasificacion: 46.67, con_caravana: 28 },
  { frigorifico_id: 1006, tropa: '11110001', lote: 2, establecimiento: 'la_vuelta', fecha: '2026-03-10', frigorifico: 'Frigorífico Uno',
    categoria: 'Toro', cabezas: 3, muertos: 0, kg_pie: 2100, kg_clasificacion: 1100, rend_clasificacion: 52.38, con_caravana: 2 },
  { frigorifico_id: 1002, tropa: '11110002', lote: 1, establecimiento: 'la_vuelta', fecha: '2025-06-15', frigorifico: 'Frigorífico Dos',
    categoria: 'Vaca', cabezas: 32, muertos: 0, kg_pie: 13000, kg_clasificacion: 6279, rend_clasificacion: 48.3, con_caravana: 28 },
  { frigorifico_id: 1002, tropa: '11110002', lote: 2, establecimiento: 'la_vuelta', fecha: '2025-06-15', frigorifico: 'Frigorífico Dos',
    categoria: 'Vaquillona', cabezas: 3, muertos: 0, kg_pie: 1200, kg_clasificacion: 600, rend_clasificacion: 50, con_caravana: 2 },
  { frigorifico_id: 1004, tropa: '11110003', lote: 1, establecimiento: 'la_vuelta', fecha: '2024-02-20', frigorifico: 'Frigorífico Tres',
    categoria: 'Vaca', cabezas: 33, muertos: 0, kg_pie: 15000, kg_clasificacion: 7300, rend_clasificacion: 48.67, con_caravana: 33 },
  // de otro campo: no tiene que aparecer
  { frigorifico_id: 1004, tropa: '99999999', lote: 1, establecimiento: 'maria_laura', fecha: '2026-01-01', frigorifico: 'X',
    categoria: 'Vaca', cabezas: 5, muertos: 0, kg_pie: 2000, kg_clasificacion: 1000, rend_clasificacion: 50, con_caravana: 0 },
];

// RED: faenasError = la tabla faenas_inac contesta con error; sinColumna = el padrón no tiene esa columna (42703)
const RED = { faenasError: false, sinColumna: null, animalesError: false };
const CONSULTAS = [];
function crearServidor(filas){
  return { createClient(){ return { from(tabla){
    const q = {
      _filtros: [], _cols: '*',
      insert(){ return Promise.resolve({ error: null }); },
      select(c){ q._cols = c || '*'; return q; },
      eq(col, val){ q._filtros.push(r => r[col] === val); return q; },
      not(col, op, val){ q._filtros.push(r => !(op === 'is' && val === null && (r[col] === null || r[col] === undefined))); return q; },
      gt(){ return q; }, gte(){ return q; }, order(){ return q; }, limit(){ return q; },
      range(d, h){ q._rango = [d, h]; return q; },
      is(col, val){ q._filtros.push(r => val === null ? (r[col] === null || r[col] === undefined) : r[col] === val); return q; },
      in(col, vals){ q._filtros.push(r => vals.indexOf(r[col]) >= 0); return q; },
      then(res){
        CONSULTAS.push({ tabla, cols: q._cols });
        if(tabla === 'faenas_inac' && RED.faenasError) return Promise.resolve(res({ data: null, error: { message: 'permiso' } }));
        if(tabla === 'animales_caravana' && RED.animalesError) return Promise.resolve(res({ data: null, error: { message: 'red' } }));
        if(tabla === 'animales_caravana' && RED.sinColumna && q._cols.split(',').indexOf(RED.sinColumna) >= 0){
          return Promise.resolve(res({ data: null, error: { code: '42703', message: `column animales_caravana.${RED.sinColumna} does not exist` } }));
        }
        let data = (tabla === 'animales_caravana' ? filas : tabla === 'faenas_inac' ? LOTES : []).filter(r => q._filtros.every(f => f(r)));
        if(q._rango) data = data.slice(q._rango[0], q._rango[1] + 1);
        return Promise.resolve(res({ data: JSON.parse(JSON.stringify(data)), error: null }));
      }
    };
    return q;
  } }; } };
}

async function levantar(carpeta, est){
  RED.faenasError = false; RED.sinColumna = null; RED.animalesError = false;
  const html = fs.readFileSync(path.join(RAIZ, carpeta, 'index.html'), 'utf-8').replace(/<script src="https?:\/\/[^"]*"><\/script>/g, '');
  const errores = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errores.push('jsdomError: ' + (e.stack || e.message)));
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://local.test/', virtualConsole: vc });
  const win = dom.window;
  stubLeaflet(win);
  win.supabase = { createClient: crearServidor(padron(est)).createClient };
  Object.defineProperty(win.navigator, 'onLine', { value: true, configurable: true });
  win.alert = () => {}; win.confirm = () => true; win.prompt = () => null;
  win.URL.createObjectURL = () => 'blob:x'; win.URL.revokeObjectURL = () => {};
  win.HTMLElement.prototype.scrollIntoView = function(){};
  win.HTMLAnchorElement.prototype.click = function(){};
  win.console.warn = () => {};
  const codigo = Array.from(win.document.querySelectorAll('script')).map(s => s.textContent).filter(Boolean).join('\n');
  try {
    win.eval(codigo + '\n;window.__cfg = CONFIG; window.__cols = colsPadron; window.__leerPadronCon = leerPadronCon;'
      + ' window.__secciones = (typeof SECCIONES_PC !== "undefined") ? SECCIONES_PC : null;'
      + ' window.__resumenBaja = resumenBaja; window.__agrupar = (typeof agruparFaenasInac === "function") ? agruparFaenasInac : null;');
  } catch(e){ errores.push('ERROR AL CARGAR: ' + e.stack); }
  await esperar(60);
  return { win, errores };
}
const esperar = ms => new Promise(r => setTimeout(r, ms));

function filasDe(nodo){
  return Array.from(nodo.querySelectorAll('tr')).map(tr => Array.from(tr.querySelectorAll('td')).map(td => td.textContent.trim()));
}
async function buscar(win, id8){
  const doc = win.document;
  doc.getElementById('cv-numero').value = id8;
  doc.getElementById('cv-buscar').dispatchEvent(new win.Event('click', { bubbles: true }));
  await esperar(60);
  return doc.getElementById('cv-resultado');
}
function recuadroFaena(caja){
  const cab = Array.from(caja.querySelectorAll('.modal-info')).find(d => d.textContent.indexOf('🥩 Faena (INAC)') === 0);
  if(!cab) return null;
  const tabla = cab.nextElementSibling;
  return { cab: cab.textContent.trim(), filas: tabla && tabla.tagName === 'TABLE' ? filasDe(tabla) : [] };
}

async function probarFicha(carpeta, est, conFaena){
  console.log('\n=== ' + carpeta + ' (ficha) ===');
  const { win, errores } = await levantar(carpeta, est);
  if(errores.length){ chequear('carga sin errores', false, errores[0]); return; }
  chequear('carga sin errores', true);
  let caja = await buscar(win, '90000001');
  const r = recuadroFaena(caja);
  if(conFaena){
    chequear('cartel: "Faenado el 15/06/2025 en Frigorífico Dos (tropa 11110002), guía X000001."',
      caja.textContent.indexOf('Faenado el 15/06/2025 en Frigorífico Dos (tropa 11110002), guía X000001.') >= 0, caja.textContent.slice(0, 200));
    chequear('el cartel ya no dice "El SNIG lo declara faenado"', caja.textContent.indexOf('El SNIG lo declara faenado') < 0);
    chequear('recuadro 🥩 Faena (INAC) con fecha, frigorífico, tropa y lote',
      !!r && r.cab.indexOf('Faenado el 15/06/2025 en Frigorífico Dos (tropa 11110002), lote 1') >= 0, r && r.cab);
    const f = r ? Object.fromEntries(r.filas) : {};
    chequear('carcasa 222,6 kg', f['Carcasa'] === '230,4 kg', JSON.stringify(f));
    chequear('dientes y subcategoría', f['Dientes'] === '8 · Vaca', JSON.stringify(f));
    chequear('tipificación A- / 1-', f['Tipificación'] === 'A- / 1-', JSON.stringify(f));
    chequear('rendimiento al campo con la pesada', f['Rend. al campo'] === '50,6 % (pesada de 455 kg, 20 días antes)', JSON.stringify(f));
    chequear('resumen corto de la baja (formulario)', win.__resumenBaja(padron(est)[0]) === 'faenado el 15/06/2025 en Frigorífico Dos (tropa 11110002)',
      win.__resumenBaja(padron(est)[0]));
    caja = await buscar(win, '50000003');
    let g = Object.fromEntries((recuadroFaena(caja) || { filas: [] }).filas);
    chequear('pesada de más de 60 días: "sin dato" con los días', g['Rend. al campo'] === 'sin dato: la última pesada es de 99 días antes', JSON.stringify(g));
    caja = await buscar(win, '50000004');
    g = Object.fromEntries((recuadroFaena(caja) || { filas: [] }).filas);
    chequear('sin pesada: "sin dato: no hay pesada del bastón"', g['Rend. al campo'] === 'sin dato: no hay pesada del bastón', JSON.stringify(g));
    chequear('sin dientes ni tipificación: esas filas no salen', !('Dientes' in g) && !('Tipificación' in g), JSON.stringify(g));
    chequear('y nada dice "undefined" ni "null"', !/undefined|null/.test(caja.textContent), caja.textContent.slice(0, 300));
  }else{
    chequear('Campo: sin recuadro de faena', !r);
    chequear('Campo: el cartel de siempre ("El SNIG lo declara faenado.")', caja.textContent.indexOf('El SNIG lo declara faenado.') >= 0, caja.textContent.slice(0, 200));
  }
  caja = await buscar(win, '50000005');
  chequear('faenado sin datos de INAC: cartel de siempre y sin recuadro',
    caja.textContent.indexOf('El SNIG lo declara faenado.') >= 0 && !recuadroFaena(caja), caja.textContent.slice(0, 200));
  caja = await buscar(win, '50000006');
  chequear('animal activo: sin recuadro de faena', !recuadroFaena(caja));

  // columna opcional que falta: el padrón se lee sin ella y la búsqueda sigue
  chequear('el padrón pide la columna faena', win.__cols().split(',').indexOf('faena') >= 0, win.__cols());
  RED.sinColumna = 'faena';
  const client = win.supabase.createClient();
  const res = await win.__leerPadronCon(cols => client.from('animales_caravana').select(cols).eq('establecimiento', est));
  chequear('sin la columna faena en Supabase: se reintenta sin ella', !res.error && Array.isArray(res.data) && res.data.length > 0, JSON.stringify(res.error));
  chequear('y se recuerda (colsPadron ya no la pide; caravanas_anteriores sí)',
    win.__cols().split(',').indexOf('faena') < 0 && win.__cols().split(',').indexOf('caravanas_anteriores') >= 0, win.__cols());
}

async function probarVentanaPC(carpeta, est, visible){
  console.log('\n=== ' + carpeta + ' (🥩 Faenas INAC) ===');
  const { win, errores } = await levantar(carpeta, est);
  if(errores.length){ chequear('carga sin errores', false, errores[0]); return; }
  const doc = win.document;
  const btn = doc.getElementById('btn-faenas-inac');
  chequear('existe el botón 🥩 Faenas INAC', !!btn && btn.textContent.trim() === '🥩 Faenas INAC');
  chequear('está en la sección Hacienda del menú', !!win.__secciones && win.__secciones.hacienda.ids.indexOf('btn-faenas-inac') >= 0);
  chequear(visible ? 'visible' : 'oculto (sin caravanas)', !!btn && (btn.style.display !== 'none') === visible, btn && btn.style.display);
  if(!visible) return;
  btn.dispatchEvent(new win.Event('click', { bubbles: true }));
  await esperar(80);
  const modal = doc.getElementById('modal-faenas-inac');
  chequear('abre la ventana', modal.style.display === 'flex');
  chequear('resumen: 3 tropas, 101 cabezas', doc.getElementById('fi-mensaje').textContent === '3 tropas, 101 cabezas.', doc.getElementById('fi-mensaje').textContent);
  const filas = Array.from(doc.querySelectorAll('#fi-tabla tbody > tr'));
  chequear('una fila por tropa, solo de este campo', filas.length === 3, filas.length);
  const t = filas.map(tr => Array.from(tr.children).map(td => td.textContent.trim()));
  chequear('de la más nueva a la más vieja', t.map(x => x[0]).join(' ') === '10/03/2026 15/06/2025 20/02/2024', t.map(x => x[0]).join(' '));
  chequear('cabezas por categoría', t[0][3] === '30 vaca, 3 toro', t[0][3]);
  chequear('carcasa = suma de los lotes', t[0][4] === '6700,4 kg', t[0][4]);
  chequear('Rend. INAC = carcasa / kg en pie de la tropa', t[0][5] === '47,5 %', t[0][5]);
  chequear('Rend. campo sin animales con rend: "sin dato"', t[0][6] === 'sin dato', t[0][6]);
  chequear('Rend. campo = promedio de los animales con rend, y cuántos', t[1][6] === '49,2 % (2)', t[1][6]);
  // abrir y cerrar una tropa
  const abrir = doc.querySelector('#fi-tabla [data-fi-abrir="1"]');
  abrir.dispatchEvent(new win.Event('click', { bubbles: true }));
  let det = filas[1].nextElementSibling;
  chequear('tocar la tropa abre su detalle', !!det && det.classList.contains('fi-detalle') && abrir.getAttribute('aria-expanded') === 'true');
  const txt = det ? det.textContent : '';
  chequear('detalle con los 2 lotes de INAC', txt.indexOf('Lote 1') >= 0 && txt.indexOf('Lote 2') >= 0 && txt.indexOf('48,3 %') >= 0, txt.slice(0, 200));
  chequear('detalle con los animales y su rendimiento', txt.indexOf('90000001') >= 0 && txt.indexOf('50,6 %') >= 0 && txt.indexOf('90000002') >= 0, txt.slice(0, 400));
  abrir.dispatchEvent(new win.Event('click', { bubbles: true }));
  det = filas[1].nextElementSibling;
  chequear('tocarla otra vez la cierra', !det || !det.classList.contains('fi-detalle'));
  doc.querySelector('#fi-tabla [data-fi-abrir="2"]').dispatchEvent(new win.Event('click', { bubbles: true }));
  chequear('tropa sin animales en el padrón: lo dice', filas[2].nextElementSibling.textContent.indexOf('Ningún animal de esta tropa está en el padrón') >= 0);
  chequear('solo lee: ningún insert', !CONSULTAS.some(c => c.tabla === 'faenas_inac' && c.cols !== '*'));
  doc.getElementById('fi-cerrar').dispatchEvent(new win.Event('click', { bubbles: true }));
  chequear('Cerrar la cierra', modal.style.display === 'none');
  // misma tropa y fecha en otro frigorífico: los animales van a la tropa de SU frigorífico
  const lotesDos = [Object.assign({}, LOTES[2], { frigorifico_id: 1, frigorifico: 'Otro' }), LOTES[2]];
  const ag = win.__agrupar(lotesDos, [{ id8: '1', faena: { f: '2025-06-15', tropa: '11110002', lote: 1, frig: 'Frigorífico Dos', rend: 50 } }]);
  chequear('misma tropa en dos frigoríficos: el animal va al suyo',
    ag.length === 2 && ag.find(t => t.frigorifico === 'Frigorífico Dos').animales.length === 1 && ag.find(t => t.frigorifico === 'Otro').animales.length === 0,
    JSON.stringify(ag.map(t => [t.frigorifico, t.animales.length])));
  // no se pudieron leer los animales: se ven las tropas con aviso
  RED.animalesError = true;
  btn.dispatchEvent(new win.Event('click', { bubbles: true }));
  await esperar(80);
  chequear('sin animales: tropas igual, con aviso', doc.getElementById('fi-mensaje').textContent.indexOf('No se pudieron leer los animales') >= 0
    && doc.querySelectorAll('#fi-tabla tbody > tr').length === 3, doc.getElementById('fi-mensaje').textContent);
  RED.animalesError = false;
  // error de la tabla
  RED.faenasError = true;
  btn.dispatchEvent(new win.Event('click', { bubbles: true }));
  await esperar(80);
  chequear('si Supabase falla, lo dice', doc.getElementById('fi-mensaje').textContent.indexOf('No se pudo consultar (permiso)') === 0
    && doc.getElementById('fi-tabla-caja').style.display === 'none', doc.getElementById('fi-mensaje').textContent);
}

(async () => {
  await probarFicha('la-vuelta-pc', 'la_vuelta', true);
  await probarFicha('la-vuelta-movil', 'la_vuelta', true);
  await probarFicha('maria-laura-pc', 'maria_laura', true);
  await probarFicha('la-vuelta-movil-campo', 'la_vuelta', false);
  await probarVentanaPC('la-vuelta-pc', 'la_vuelta', true);
  await probarVentanaPC('pone-chico-pc', 'pone_chico', false);
  console.log(fallas ? `\n${fallas} falla(s)` : '\nTodo OK');
  process.exit(fallas ? 1 : 0);
})();
