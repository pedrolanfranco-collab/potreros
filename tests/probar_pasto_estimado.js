/*
 * Pasto estimado (16/12/2026) en la PC de La Vuelta: estimacion del mes actual y de los 5 siguientes.
 * Cliente Supabase falso (crecimiento_pasto). Los numeros esperados estan escritos a mano
 * (no se calculan con la misma formula en la prueba). Fecha fija: 16/12/2026.
 * Uso (desde la raiz del repo): node tests/probar_pasto_estimado.js
 */
const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');

let fallas = 0;
function chequear(nombre, ok, detalle){
  console.log((ok ? '  OK  ' : '  MAL ') + nombre + (ok ? '' : ' — ' + (detalle || '')));
  if(!ok) fallas++;
}
const esperar = ms => new Promise(r => setTimeout(r, ms));
const cerca = (a, b) => typeof a === 'number' && Math.abs(a - b) < 0.01;

function stubLeaflet(win){
  const capas = [];
  function capa(tipo){
    const c = { tipo, estilo:{}, tooltip:null, handlers:{},
      addTo(){ return c; }, on(ev,fn){ c.handlers[ev]=fn; return c; },
      bindTooltip(contenido, opciones){ c.tooltip=contenido; c.tooltipOpciones=opciones; return c; },
      setStyle(estilo){ c.estilo={...c.estilo,...estilo}; return c; },
      bindPopup(){ return c; }, setPopupContent(){ return c; }, openPopup(){ return c; },
      getBounds(){ return b; }, getLatLng(){ return {lat:-31.98,lng:-56.34}; },
      getElement(){ return win.document.createElement('div'); }, getTooltip(){ return {setContent(){},getElement(){return win.document.createElement('div');}}; },
      getPopup(){ return {setContent(){},isOpen(){return false;}}; }, isPopupOpen(){ return false; }, clearLayers(){ return c; }, addLayer(){ return c; }
    };
    capas.push(c);
    return new Proxy(c,{get(t,p){ if(p in t) return t[p]; return (...args)=>c; }});
  }
  const b = { getCenter(){ return {lat:-31.98,lng:-56.34}; }, extend(){ return b; }, isValid(){ return true; },
    pad(){ return b; }, getNorth(){ return -31.9; }, getSouth(){ return -32; }, getEast(){ return -56.3; }, getWest(){ return -56.4; }, contains(){ return true; } };
  const mapa = { setView(){return mapa;}, fitBounds(){return mapa;}, on(){return mapa;}, addLayer(){return mapa;}, removeLayer(){return mapa;},
    hasLayer(){return true;}, getZoom(){return 14;}, invalidateSize(){return mapa;}, setMaxBounds(){return mapa;}, doubleClickZoom:{disable(){},enable(){}} };
  win.__capas = capas;
  win.L = { map(){return mapa;}, tileLayer(){return capa('tile');}, layerGroup(){return capa('group');}, polygon(){return capa('polygon');}, marker(){return capa('marker');},
    circleMarker(){return capa('circleMarker');}, circle(){return capa('circle');}, divIcon(){return {};}, latLng(a,b){return {lat:a,lng:b};}, latLngBounds(){return b;}, DomEvent:{stopPropagation(){}} };
  win.JSZip = function(){return {file(){},generateAsync(){return Promise.resolve(new win.Blob([]));}};};
}

async function levantar(archivo, almacenamientoInicial={}){
  const html = fs.readFileSync(archivo,'utf8').replace(/<script src="https?:\/\/[^"]*"><\/script>/g,'');
  const errores = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError',e=>errores.push(String(e.stack||e.message)));
  vc.on('error',(...a)=>errores.push(a.map(String).join(' ')));
  const dom = new JSDOM(html,{runScripts:'outside-only',pretendToBeVisual:true,url:'https://local.test/',virtualConsole:vc});
  const win = dom.window;
  for(const [clave,valor] of Object.entries(almacenamientoInicial)) win.localStorage.setItem(clave,valor);
  stubLeaflet(win);
  win.supabase = {createClient(){return null;}};
  Object.defineProperty(win.navigator,'onLine',{value:false,configurable:true});
  win.alert=()=>{}; win.confirm=()=>true; win.prompt=()=>null;
  win.URL.createObjectURL=()=> 'blob:x'; win.URL.revokeObjectURL=()=>{};
  win.HTMLElement.prototype.scrollIntoView=function(){};
  win.HTMLAnchorElement.prototype.click=function(){};
  const codigo = Array.from(win.document.querySelectorAll('script')).map(s=>s.textContent).filter(Boolean).join('\n');
  try { win.eval(codigo); }
  catch(e){ errores.push('ERROR AL CARGAR: '+e.stack); }
  await esperar(60);
  return {win,errores,cerrar(){win.close();}};
}

// Cliente Supabase falso para pastoAlSincronizar (termina en limit).
function clienteSync(filas, error){
  const pedido = {tabla:null, select:null, eq:[], order:[], limit:null};
  const constructor = {
    select(c){ pedido.select = c; return constructor; },
    eq(c,v){ pedido.eq.push([c,v]); return constructor; },
    order(c,o){ pedido.order.push([c,o]); return constructor; },
    range(){ return constructor; },
    limit(n){ pedido.limit = n; return Promise.resolve(error ? {data:null, error} : {data:filas, error:null}); }
  };
  return {client:{from(t){ pedido.tabla = t; return constructor; }}, pedido};
}

// Datos de la copia guardada (numeros escritos a mano).
// LV 11 (cruce "11"): ultimo medido oct 2026, tc 20, prom 30. Normal dic 30 (dic 2025), normal ene 28 (ene 2026).
// LV 9: ultimo medido oct 2026, tc 15, prom 30. Normal dic 30. Sin normal de ene.
const COPIA = {
  anio: 2026, mes: 10,
  filas: {
    'LV 11': {tc_actual: 20, tc_promedio: 30},
    'LV 9': {tc_actual: 15, tc_promedio: 30}
  },
  normales: {
    'LV 11': {12: 30, 1: 28, 10: 30},
    'LV 9': {12: 30, 10: 30}
  },
  leidoEn: Date.now()
};
const CLAVE_COPIA = 'la_vuelta_pasto_ipasto';
const CLAVE_HISTORIA = 'la_vuelta_pasto_ipasto_historia';
// Historia completa (formato de calcularProximosPasto: {p, anio, mes, tc, prom}).
const HISTORIA = [
  {p:'LV 11', anio:2025, mes:12, tc:10, prom:30},
  {p:'LV 11', anio:2026, mes:1, tc:12, prom:28},
  {p:'LV 11', anio:2026, mes:10, tc:20, prom:30},
  {p:'LV 9', anio:2025, mes:12, tc:20, prom:30},
  {p:'LV 9', anio:2026, mes:10, tc:15, prom:30}
];

async function probar(){
  console.log('\n=== Pasto estimado: La Vuelta PC (con copia guardada) ===');
  const {win,errores,cerrar} = await levantar('la-vuelta-pc/index.html', {[CLAVE_COPIA]: JSON.stringify(COPIA)});
  chequear('1. La Vuelta PC carga sin errores de consola', errores.length===0, errores.join(' | '));
  if(errores.length){ cerrar(); }
  else {
    const ev = (texto) => win.eval(texto);
    const dic = new Date(2026, 11, 16);
    // Fijamos la fecha de hoy solo para las llamadas de la prueba.
    ev("estimarPasto");  // existe
    const est = ev("(function(tc,prom,normal,h){return estimarPasto(tc,prom,normal,h);})");

    // 2. Funcion pura estimarPasto (valores escritos a mano)
    chequear('2. estimarPasto(20,30,30,2) = 25', cerca(est(20,30,30,2), 25), est(20,30,30,2));
    chequear('2. estimarPasto(20,30,28,3) = 25,67 (muestra 25,7)', cerca(est(20,30,28,3), 25.6667), est(20,30,28,3));
    chequear('2. estimarPasto con h < 1 da null', est(20,30,30,0) === null, est(20,30,30,0));
    chequear('2. estimarPasto sin prom da null', est(20,0,30,2) === null, est(20,0,30,2));

    // 3. pastoEstimadoPotrero con fecha fija (potrero "11" tiene cruce LV 11)
    const pe = ev("(function(d){return pastoEstimadoPotrero('11', d);})")(dic);
    chequear('3. dic: estimado 25,0 para el potrero 11', !!pe && cerca(pe.est, 25), JSON.stringify(pe));
    chequear('3. dic: normal 30 y mes 12', !!pe && pe.normal === 30 && pe.mes === 12, JSON.stringify(pe));
    chequear('3. dic: no es promedio del campo', !!pe && pe.campo === false, JSON.stringify(pe));
    const peEne = ev("(function(d){return pastoEstimadoPotrero('11', d);})")(new Date(2027, 0, 16));
    chequear('3. ene 2027 (h=3): estimado 25,7', !!peEne && cerca(peEne.est, 25.6667), JSON.stringify(peEne));
    const peLV9 = ev("(function(d){return pastoEstimadoPotrero('9', d);})")(new Date(2027, 0, 16));
    chequear('3. sin normal de enero para el potrero 9: null', peLV9 === null, JSON.stringify(peLV9));

    // 4. calcularProximosPasto: 6 meses desde diciembre 2026, orden y celda bajo 80 %
    const prox = ev("(function(f,d){return calcularProximosPasto(f,d);})")(HISTORIA, dic);
    const mesesTxt = prox ? prox.meses.map(m => m.anio + '-' + m.mes).join(' ') : '';
    chequear('4. 6 meses desde dic 2026 hasta may 2027', mesesTxt === '2026-12 2027-1 2027-2 2027-3 2027-4 2027-5', mesesTxt);
    chequear('4. orden LV 11 antes que LV 9', !!prox && prox.renglones.map(r => r.p).join('|') === 'LV 11|LV 9', prox && prox.renglones.map(r => r.p).join('|'));
    const lv11 = prox && prox.renglones.find(r => r.p === 'LV 11');
    const lv9 = prox && prox.renglones.find(r => r.p === 'LV 9');
    chequear('4. LV 11 dic = 25,0', !!lv11 && cerca(lv11.valores[0].est, 25), JSON.stringify(lv11));
    chequear('4. LV 11 ene = 25,7', !!lv11 && cerca(lv11.valores[1].est, 25.6667), JSON.stringify(lv11));
    chequear('4. LV 9 dic = 22,5 (75 % de 30)', !!lv9 && cerca(lv9.valores[0].est, 22.5), JSON.stringify(lv9));
    chequear('4. LV 9 ene es null (sin normal)', !!lv9 && lv9.valores[1] === null, JSON.stringify(lv9));

    // 5. Tabla "Próximos meses" en el ranking (fecha fija envolviendo calcularProximosPasto)
    await win.eval("(function(){ const orig = calcularProximosPasto; calcularProximosPasto = function(f){ return orig(f, new Date(2026, 11, 16)); }; })()");
    win.localStorage.setItem(CLAVE_HISTORIA, JSON.stringify({filas: HISTORIA, leidoEn: Date.now()}));
    // La vista se cambia con el boton (la variable vistaRankingPasto es let de la pagina, no se alcanza desde afuera).
    win.document.querySelector('#rp-vistas [data-rp-vista="proximos"]').dispatchEvent(new win.MouseEvent('click', {bubbles:true}));
    const tabla = win.document.querySelector('#rp-lista table.rp-tabla');
    chequear('5. aparece la tabla rp-tabla', !!tabla);
    const encabezados = tabla ? Array.from(tabla.querySelectorAll('thead th')).map(t => t.textContent).join('|') : '';
    chequear('5. encabezado Potrero|dic|ene|feb|mar|abr|may', encabezados === 'Potrero|dic|ene|feb|mar|abr|may', encabezados);
    const filaDe = n => tabla ? Array.from(tabla.querySelectorAll('tbody tr')).find(tr => tr.querySelector('b') && tr.querySelector('b').textContent === n) : null;
    const celdas = n => { const tr = filaDe(n); return tr ? Array.from(tr.querySelectorAll('td')).slice(1).map(td => td.textContent) : []; };
    chequear('5. LV 11 muestra 25,0 en dic y 25,7 en ene', celdas('LV 11')[0] === '25,0' && celdas('LV 11')[1] === '25,7', JSON.stringify(celdas('LV 11')));
    chequear('5. LV 9 dic 22,5 con clase rp-bajo', !!filaDe('LV 9') && filaDe('LV 9').querySelectorAll('td')[1].textContent === '22,5' && filaDe('LV 9').querySelectorAll('td')[1].classList.contains('rp-bajo'), JSON.stringify(celdas('LV 9')));
    chequear('5. LV 11 dic no lleva rp-bajo', !!filaDe('LV 11') && !filaDe('LV 11').querySelectorAll('td')[1].classList.contains('rp-bajo'));
    chequear('5. LV 9 ene muestra —', celdas('LV 9')[1] === '—', JSON.stringify(celdas('LV 9')));
    const msg = win.document.getElementById('rp-mensaje').textContent;
    chequear('5. mensaje dice octubre 2026 y 80 %', /octubre 2026/.test(msg) && /80 %/.test(msg), msg);

    // 6. Tooltip con fecha fija
    const tip = win.eval("(function(d){return tooltipPotreroPC('11', d);})")(dic);
    chequear('6. cartelito dice "Estimado diciembre: crece 25,0 kg/ha/día (normal 30,0)"', tip.includes('Estimado diciembre: crece 25,0 kg/ha/día (normal 30,0)'), tip);

    // 7. Opcion del selector
    const opt = win.document.querySelector('#mapa-pintar-por option[value="pasto-estimado"]');
    chequear('7. La Vuelta PC tiene la opcion pasto-estimado', !!opt, '');
    chequear('7. la opcion dice Pasto estimado — <mes actual>', !!opt && opt.textContent.startsWith('Pasto estimado — '), opt && opt.textContent);
    cerrar();
  }

  console.log('\n=== Pasto estimado: María Laura PC (sin iPasto) ===');
  const ml = await levantar('maria-laura-pc/index.html');
  chequear('8. María Laura PC carga sin errores', ml.errores.length===0, ml.errores.join(' | '));
  const optMl = ml.win.document.querySelector('#mapa-pintar-por option[value="pasto-estimado"]');
  chequear('8. María Laura PC NO tiene la opcion pasto-estimado', !optMl, '');
  ml.cerrar();

  console.log('\n=== pastoAlSincronizar guarda normales ===');
  const sin = await levantar('la-vuelta-pc/index.html');
  const sync = sin.win.eval('pastoAlSincronizar');
  const filasNuevas = [
    {potrero_ipasto:'LV 11', anio:2026, mes:10, tc_actual:20, tc_promedio:30},
    {potrero_ipasto:'LV 11', anio:2025, mes:12, tc_actual:10, tc_promedio:30},
    {potrero_ipasto:'LV 11', anio:2024, mes:12, tc_actual:5, tc_promedio:50},
    {potrero_ipasto:'LV 11', anio:2026, mes:1, tc_actual:0, tc_promedio:28},
    {potrero_ipasto:'LV 9', anio:2026, mes:10, tc_actual:0, tc_promedio:0}
  ];
  const cli = clienteSync(filasNuevas);
  await sync(cli.client);
  const guardado = JSON.parse(sin.win.localStorage.getItem(CLAVE_COPIA) || 'null');
  chequear('9. guarda normales', !!guardado && !!guardado.normales, JSON.stringify(guardado && guardado.normales));
  chequear('9. LV 11 dic = 30 (la fila mas nueva de dic)', !!guardado && guardado.normales['LV 11'] && guardado.normales['LV 11'][12] === 30, JSON.stringify(guardado && guardado.normales));
  chequear('9. LV 11 ene = 28 aunque tc_actual sea 0', !!guardado && guardado.normales['LV 11'] && guardado.normales['LV 11'][1] === 28, JSON.stringify(guardado && guardado.normales));
  chequear('9. LV 9 sin normales (tc_promedio 0)', !!guardado && !guardado.normales['LV 9'], JSON.stringify(guardado && guardado.normales));

  // Copia vieja sin normales y con leidoEn reciente: vuelve a pedir
  const viejo = await levantar('la-vuelta-pc/index.html', {[CLAVE_COPIA]: JSON.stringify({anio:2026, mes:10, filas:{'LV 11':{tc_actual:16.25,tc_promedio:24.27}}, leidoEn: Date.now()})});
  const cli2 = clienteSync(filasNuevas);
  await viejo.win.eval('pastoAlSincronizar')(cli2.client);
  chequear('9. copia reciente sin normales vuelve a pedir', cli2.pedido.tabla === 'crecimiento_pasto', String(cli2.pedido.tabla));
  viejo.cerrar();
  sin.cerrar();

  console.log('\n'+(fallas?fallas+' verificacion(es) fallaron':'Todo OK'));
  process.exit(fallas?1:0);
}
probar();
