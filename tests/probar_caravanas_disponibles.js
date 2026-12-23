/*
 * Prueba: CARAVANAS DISPONIBLES del SNIG en las apps (22/12/2026, a pedido de Pedro).
 *
 * El Lector del bastón lee del SNIG (como productor, solo lectura) las caravanas entregadas y SIN COLOCAR y las publica en
 * `caravanas_disponibles`. La app SOLO LEE (CONFIG.caravanasHabilitado: La Vuelta y María Laura). Se verifica:
 *  - 🔎 Buscar caravana (PC, móvil completa y Campo): una disponible que no está en el padrón dice "caravana disponible,
 *    sin colocar" con la fecha de entrega; una de hace más de un año lo dice; una que el bastón ya leyó y sigue disponible
 *    avisa "Falta registrarla en el SNIG"; un animal que no está entre las disponibles queda como siempre.
 *  - 🔁 Recaravanear (PC): la caravana nueva disponible dice "✓ … es una caravana disponible del SNIG"; una que no figura
 *    avisa (sin bloquear).
 *  - PC: botón 🏷️ Caravanas disponibles en Hacienda; la ventana lista solo las de este campo, primero las leídas.
 *  - Pone Chico: botón oculto y ninguna consulta a la tabla. Tabla con error: la búsqueda sigue como siempre.
 *
 * Uso (desde la raíz, como el CI):
 *   node tests/probar_caravanas_disponibles.js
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

// Datos INVENTADOS (el repo es público): caravanas, fechas y cajas no son reales.
const BASE = { estado_carencia: 'APTO', fecha_apto: null, producto_carencia: null, proximo_tratamiento: null,
  ultimo_peso: null, peso_fecha: null, ultima_lectura: '2026-12-01', sexo: 'HEMBRA', categoria: 'Vaca', gen: '1',
  propietario: 'PEDRO', potrero: null, estado_vida: 'ACTIVO', baja_motivo: null, baja_fecha: null, baja_guia: null,
  rodeo: null, rodeo_fecha: null, nota: null, nota_fecha: null, en_snig: null, propietario_snig: null, campo_snig: null };
function padron(est){
  const fila = (id8, extra) => Object.assign({}, BASE, { establecimiento: est, id8, ide: '858000' + id8 }, extra);
  return [fila('70000010'), fila('70000020')];   // 70000010 ya leída por el bastón Y disponible en el SNIG
}
const hoy = new Date();
const haceDias = n => new Date(hoy.getTime() - n * 86400000).toISOString().slice(0, 10);
function disponibles(){
  const f = (est, caravana, fecha, caja) => ({ establecimiento: est, caravana, propietario: 'PEDRO', operacion: '111', caja,
    fecha_entrega: fecha, consultado_en: hoy.toISOString() });
  return [
    f('la_vuelta', '70000001', haceDias(30), 2), f('la_vuelta', '70000002', haceDias(800), 3),
    f('la_vuelta', '70000010', haceDias(30), 2),
    f('maria_laura', '70000001', haceDias(30), 2), f('maria_laura', '70000010', haceDias(30), 2),
    f('maria_laura', '70000099', haceDias(30), 9),      // solo de María Laura: en La Vuelta no aparece
  ];
}

const RED = { dispError: false };
const CONSULTAS = [];
function crearServidor(filas){
  return { createClient(){ return { from(tabla){
    const q = {
      _filtros: [], _cols: '*',
      insert(){ return Promise.resolve({ error: null }); },
      select(c){ q._cols = c || '*'; return q; },
      eq(col, val){ q._filtros.push(r => r[col] === val); return q; },
      not(){ return q; }, gt(){ return q; }, gte(){ return q; }, order(){ return q; }, limit(){ return q; },
      range(d, h){ q._rango = [d, h]; return q; },
      is(col, val){ q._filtros.push(r => val === null ? (r[col] === null || r[col] === undefined) : r[col] === val); return q; },
      in(col, vals){ q._filtros.push(r => vals.indexOf(r[col]) >= 0); return q; },
      then(res){
        CONSULTAS.push({ tabla, cols: q._cols });
        if(tabla === 'caravanas_disponibles' && RED.dispError) return Promise.resolve(res({ data: null, error: { code: '42P01', message: 'no existe' } }));
        let data = (tabla === 'animales_caravana' ? filas : tabla === 'caravanas_disponibles' ? disponibles() : []).filter(r => q._filtros.every(f => f(r)));
        if(q._rango) data = data.slice(q._rango[0], q._rango[1] + 1);
        return Promise.resolve(res({ data: JSON.parse(JSON.stringify(data)), error: null }));
      }
    };
    return q;
  } }; } };
}
const esperar = ms => new Promise(r => setTimeout(r, ms));
async function levantar(carpeta, est){
  RED.dispError = false; CONSULTAS.length = 0;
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
    win.eval(codigo + '\n;window.__secciones = (typeof SECCIONES_PC !== "undefined") ? SECCIONES_PC : null;'
      + ' window.__resetDisp = () => { _disponibles = null; _disponiblesEn = 0; };');
  } catch(e){ errores.push('ERROR AL CARGAR: ' + e.stack); }
  await esperar(60);
  return { win, errores };
}
async function buscar(win, id8){
  const doc = win.document;
  doc.getElementById('cv-numero').value = id8;
  doc.getElementById('cv-buscar').dispatchEvent(new win.Event('click', { bubbles: true }));
  await esperar(80);
  return doc.getElementById('cv-resultado').textContent;
}

async function probarBuscar(carpeta, est, completo){
  console.log('\n=== ' + carpeta + ' (🔎 Buscar caravana) ===');
  const { win, errores } = await levantar(carpeta, est);
  if(errores.length){ chequear('carga sin errores', false, errores[0]); return; }
  chequear('carga sin errores', true);
  let t = await buscar(win, '70000001');
  chequear('disponible fuera del padrón: "caravana disponible, sin colocar" con la entrega',
    t.indexOf('es una caravana disponible, sin colocar') >= 0 && t.indexOf('de PEDRO, entregada el ' + haceDias(30).split('-').reverse().join('/') + ', caja 2') >= 0, t.slice(0, 300));
  chequear('no dice "no está en el padrón"', t.indexOf('no está en el padrón') < 0, t.slice(0, 200));
  if(completo){
  t = await buscar(win, '70000002');
  chequear('disponible de hace más de un año: lo dice', t.indexOf('más de un año') >= 0, t.slice(0, 300));
  }
  t = await buscar(win, '70000010');
  chequear('leída por el bastón y disponible: "Falta registrarla en el SNIG" con la ficha', t.indexOf('Falta registrarla en el SNIG') >= 0 && t.indexOf('Vaca') >= 0, t.slice(0, 300));
  t = await buscar(win, '70000020');
  chequear('animal que no es disponible: sin cartel', t.indexOf('disponible') < 0 && t.indexOf('Falta registrarla') < 0, t.slice(0, 300));
  if(completo){
  t = await buscar(win, '70000099');
  chequear('disponible de OTRO campo: "no está en el padrón", como siempre', t.indexOf('no está en el padrón') >= 0 && t.indexOf('disponible') < 0, t.slice(0, 300));
  }
  // tabla con error (todavía sin SQL, sin clave): la búsqueda sigue como siempre
  win.__resetDisp(); RED.dispError = true;
  t = await buscar(win, '70000001');
  chequear('tabla con error: "no está en el padrón", como siempre', t.indexOf('no está en el padrón') >= 0, t.slice(0, 300));
  chequear('nada dice "undefined" ni "null"', !/undefined|null/.test(t));
}

async function probarRecaravanear(carpeta, est){
  console.log('\n=== ' + carpeta + ' (🔁 Recaravanear) ===');
  const { win, errores } = await levantar(carpeta, est);
  if(errores.length){ chequear('carga sin errores', false, errores[0]); return; }
  const doc = win.document;
  const nueva = doc.getElementById('recar-nueva');
  if(!nueva){ chequear('existe el modal de recaravaneo', false); return; }
  const tipear = async v => { nueva.value = v; nueva.dispatchEvent(new win.Event('change', { bubbles: true })); await esperar(80); return doc.getElementById('recar-nueva-quien').textContent; };
  let t = await tipear('70000001');
  chequear('nueva disponible: "✓ … es una caravana disponible del SNIG"', t.indexOf('es una caravana disponible del SNIG') >= 0, t);
  t = await tipear('70000077');
  chequear('nueva que no figura: avisa y deja guardar', t.indexOf('no figura entre las caravanas disponibles') >= 0 && t.indexOf('Se puede guardar igual') >= 0, t);
  t = await tipear('70000020');
  chequear('nueva que es un animal activo: el aviso de siempre', t.indexOf('ya es de un animal activo del padrón') >= 0, t);
}

async function probarVentanaPC(carpeta, est, visible, completo){
  console.log('\n=== ' + carpeta + ' (🏷️ Caravanas disponibles) ===');
  const { win, errores } = await levantar(carpeta, est);
  if(errores.length){ chequear('carga sin errores', false, errores[0]); return; }
  const doc = win.document;
  const btn = doc.getElementById('btn-caravanas-disponibles');
  chequear('existe el botón 🏷️ Caravanas disponibles', !!btn && btn.textContent.trim() === '🏷️ Caravanas disponibles');
  chequear('está en la sección Hacienda del menú', !!win.__secciones && win.__secciones.hacienda.ids.indexOf('btn-caravanas-disponibles') >= 0);
  chequear(visible ? 'visible' : 'oculto', !!btn && (btn.style.display !== 'none') === visible, btn && btn.style.display);
  if(!visible){
    chequear('sin caravanas: ninguna consulta a caravanas_disponibles', !CONSULTAS.some(c => c.tabla === 'caravanas_disponibles'));
    return;
  }
  btn.dispatchEvent(new win.Event('click', { bubbles: true }));
  await esperar(100);
  chequear('abre la ventana', doc.getElementById('modal-caravanas-disponibles').style.display === 'flex');
  const msg = doc.getElementById('cd-mensaje').textContent;
  chequear('resumen: 3 disponibles, 1 ya leída' + (completo ? ', 1 vieja' : ''), msg.indexOf('3 caravanas disponibles.') === 0 && msg.indexOf('1 ya la leyó el bastón: falta registrarla en el SNIG') >= 0 && (!completo || msg.indexOf('1 es de hace más de un año') >= 0), msg);
  const filas = Array.from(doc.querySelectorAll('#cd-tabla tbody tr')).map(tr => Array.from(tr.children).map(td => td.textContent.trim()));
  chequear('solo las de este campo', filas.length === 3, JSON.stringify(filas));
  chequear('primero la leída por el bastón', filas[0] && filas[0][0] === '70000010' && filas[0][4].indexOf('falta registrarla en el SNIG') >= 0, JSON.stringify(filas[0]));
  if(completo) chequear('después por fecha de entrega: la vieja antes', filas[1] && filas[1][0] === '70000002' && filas[1][4].indexOf('más de un año') >= 0, JSON.stringify(filas[1]));
  chequear('solo lee: ningún insert', !CONSULTAS.some(c => c.tabla === 'caravanas_disponibles' && c.cols === '*'));
  doc.getElementById('cd-cerrar').dispatchEvent(new win.Event('click', { bubbles: true }));
  chequear('Cerrar la cierra', doc.getElementById('modal-caravanas-disponibles').style.display === 'none');
}

(async () => {
  await probarBuscar('la-vuelta-pc', 'la_vuelta', true);
  await probarBuscar('la-vuelta-movil', 'la_vuelta', true);
  await probarBuscar('la-vuelta-movil-campo', 'la_vuelta', true);
  await probarBuscar('maria-laura-pc', 'maria_laura');
  await probarRecaravanear('la-vuelta-pc', 'la_vuelta');
  await probarVentanaPC('la-vuelta-pc', 'la_vuelta', true, true);
  await probarVentanaPC('maria-laura-pc', 'maria_laura', true);
  await probarVentanaPC('pone-chico-pc', 'pone_chico', false);
  console.log(fallas ? '\nFALLARON ' + fallas : '\nTodas las pruebas pasaron');
  process.exit(fallas ? 1 : 0);
})();
