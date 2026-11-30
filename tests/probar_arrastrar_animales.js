/*
 * Prueba: en la PC se puede ocultar el panel derecho (#sidebar) y arrastrar animales de un potrero a otro
 * en el mapa (29/11/2026, pedido de Pedro).
 *  - #btn-panel alterna la clase "panel-oculto" en #main y lo recuerda en localStorage
 *    (potreros_panel_oculto_<establecimiento>); al abrir con '1' guardado arranca oculto.
 *  - #btn-modo-arrastrar prende el modo: map.dragging.disable(), aviso .arrastre-aviso, aria-pressed="true".
 *    Escape o volver a apretar lo apaga (map.dragging.enable()).
 *  - empezarArrastre(origen) + terminarArrastre(destino) -> soltarAnimales(origen, destino): abre la ficha del potrero
 *    (#detalle, ventana aparte: el panel sigue oculto) con el formulario "Mover" de SIEMPRE y el destino elegido.
 *    Confirmarlo manda el movimiento normal.
 *  - Origen vacio o mismo potrero: no abre nada.
 *  - Movil y Campo: no tienen nada de esto.
 * Los eventos reales del mouse en Leaflet no se pueden probar en jsdom: eso se prueba a mano en el navegador.
 * Uso: node tests/probar_arrastrar_animales.js archivo1.html [archivo2.html ...]
 */
const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');

let fallas = 0;
function chequear(nombre, cond, detalle){
  console.log((cond ? '  OK  ' : '  MAL ') + nombre + (cond ? '' : ' — ' + (detalle || '')));
  if(!cond) fallas++;
}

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
  const mapa = { _capas: new Set(), _arrastre: 'on', _invalidado: 0,
    setView(){ return mapa; }, fitBounds(){ return mapa; },
    on(){ return mapa; }, off(){ return mapa; }, addLayer(l){ mapa._capas.add(l); return mapa; },
    removeLayer(l){ mapa._capas.delete(l); return mapa; }, hasLayer(l){ return mapa._capas.has(l); },
    getZoom(){ return 14; }, invalidateSize(){ mapa._invalidado++; return mapa; }, setMaxBounds(){ return mapa; },
    getContainer(){ return win.document.getElementById('map'); },
    dragging: { disable(){ mapa._arrastre = 'off'; }, enable(){ mapa._arrastre = 'on'; }, enabled(){ return mapa._arrastre === 'on'; } },
    doubleClickZoom: { disable(){}, enable(){} } };
  win.__mapa = mapa;
  win.L = { map(){ return mapa; }, tileLayer(){ const c = capa(); mapa._capas.add(c); return c; },
    polygon(){ return capa(); }, polyline(){ return capa(); }, marker(){ return capa(); }, circleMarker(){ return capa(); },
    circle(){ return capa(); }, divIcon(){ return {}; }, latLng(a, b){ return { lat: a, lng: b }; },
    latLngBounds(){ return limites(); },
    DomEvent: { stopPropagation(){}, preventDefault(){} } };
  win.JSZip = function(){ return { file(){}, generateAsync(){ return Promise.resolve(new win.Blob([])); } }; };
}

async function levantar(archivo, guardado){
  const html = fs.readFileSync(archivo, 'utf-8').replace(/<script src="https?:\/\/[^"]*"><\/script>/g, '');
  const errores = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errores.push('jsdomError: ' + (e.stack || e.message)));
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://local.test/', virtualConsole: vc });
  const win = dom.window;
  if(guardado) Object.entries(guardado).forEach(([k, v]) => win.localStorage.setItem(k, v));
  stubLeaflet(win);
  win.supabase = { createClient(){ return { from(){ const q = { insert(){ return Promise.resolve({error:null}); },
    select(){ return q; }, eq(){ return q; }, gt(){ return q; }, order(){ return q; }, range(){ return q; },
    then(res){ return Promise.resolve(res({data:[], error:null})); } }; return q; } }; } };
  Object.defineProperty(win.navigator, 'onLine', { value: true, configurable: true });
  win.alert = () => {}; win.confirm = () => true; win.prompt = () => null;
  win.URL.createObjectURL = () => 'blob:x'; win.URL.revokeObjectURL = () => {};
  win.HTMLElement.prototype.scrollIntoView = function(){};
  win.HTMLAnchorElement.prototype.click = function(){};
  const codigo = Array.from(win.document.querySelectorAll('script')).map(s => s.textContent).filter(Boolean).join('\n');
  try { win.eval(codigo + `
    ;window.__est = function(){ return estado; };
    window.__establecimiento = function(){ return ESTABLECIMIENTO; };
    window.__duenos = function(){ return CONFIG.duenos; };
    window.__seleccion = function(){ return seleccionActual; };
    window.__crearPotreros = function(){
      POTREROS_GEO.push({nombre:'PX1', area:'10', coords:[[0,0],[0,1],[1,1]]});
      POTREROS_GEO.push({nombre:'PX2', area:'10', coords:[[2,2],[2,3],[3,3]]});
      estado.potreros['PX1'] = { animales:{}, historial:[], fechaIngreso:null, fechaSalida:null };
      estado.potreros['PX2'] = { animales:{}, historial:[], fechaIngreso:null, fechaSalida:null };
    };
    window.__enviados = [];
    const _seleccionarPotrero = seleccionarPotrero;
    seleccionarPotrero = function(n){ try{ return _seleccionarPotrero(n); }catch(e){ if(!/layer/.test(String(e && e.message))) throw e; } };
    enviarEvento = function(tipo, potrero, detalle, fecha, opciones){
      window.__enviados.push({ tipo, potrero, detalle: JSON.parse(JSON.stringify(detalle)), fecha });
      return Promise.resolve(true);
    };
  `); }
  catch(e){ errores.push('ERROR AL CARGAR: ' + e.stack); }
  await new Promise(r => setTimeout(r, 60));
  return { win, errores };
}

const click = (win, el) => el.dispatchEvent(new win.Event('click', { bubbles: true }));
const tecla = (win, key) => win.document.dispatchEvent(new win.KeyboardEvent('keydown', { key, bubbles: true }));
const oculto = win => win.document.getElementById('main').classList.contains('panel-oculto');

function prepararPotreros(win){
  let nombres = Object.keys(win.__est().potreros);
  if(nombres.length < 2){ win.__crearPotreros(); nombres = ['PX1', 'PX2']; }
  return { p1: nombres[0], p2: nombres[1] };
}
function cargar(win, p, lista){
  win.__est().potreros[p].animales = {};
  lista.forEach(([cat, dueno, cant]) => { win.__est().potreros[p].animales[win.claveAnimal(cat, dueno)] = cant; });
}

async function probarArchivo(archivo){
  console.log('\n=== ' + archivo + ' ===');
  const esPC = /-pc[\\/]/.test(archivo);
  const A = await levantar(archivo);
  if(A.errores.length){ chequear('carga sin errores', false, A.errores[0]); return; }
  const win = A.win, doc = win.document;

  if(!esPC){
    chequear('Movil/Campo: no tiene el boton de ocultar el panel', !doc.getElementById('btn-panel'));
    chequear('Movil/Campo: no tiene el boton de arrastrar animales', !doc.getElementById('btn-modo-arrastrar'));
    chequear('Movil/Campo: no tiene soltarAnimales()', typeof win.soltarAnimales === 'undefined');
    return;
  }

  // ---- Ocultar / mostrar el panel ----
  const btnPanel = doc.getElementById('btn-panel');
  chequear('PC: existe el boton #btn-panel', !!btnPanel);
  if(!btnPanel) return;
  const clave = 'potreros_panel_oculto_' + win.__establecimiento();
  chequear('PC: el panel arranca visible', !oculto(win));
  const inv0 = win.__mapa._invalidado;
  click(win, btnPanel);
  chequear('PC: un click oculta el panel', oculto(win));
  chequear('PC: se recuerda oculto en localStorage', win.localStorage.getItem(clave) === '1', String(win.localStorage.getItem(clave)));
  chequear('PC: avisa al mapa que cambio de tamano (invalidateSize)', win.__mapa._invalidado > inv0);
  click(win, btnPanel);
  chequear('PC: otro click lo vuelve a mostrar', !oculto(win));
  chequear('PC: se recuerda visible en localStorage', win.localStorage.getItem(clave) === '0', String(win.localStorage.getItem(clave)));

  const B = await levantar(archivo, { [clave]: '1' });
  chequear('PC: si se guardo oculto, la app abre con el panel oculto', !B.errores.length && oculto(B.win), B.errores[0]);

  // ---- Modo arrastrar ----
  const btnModo = doc.getElementById('btn-modo-arrastrar');
  chequear('PC: existe el boton #btn-modo-arrastrar', !!btnModo);
  if(!btnModo) return;
  chequear('PC: el modo arranca apagado', btnModo.getAttribute('aria-pressed') !== 'true' && win.__mapa._arrastre === 'on');
  click(win, btnModo);
  chequear('PC: prender el modo marca aria-pressed="true"', btnModo.getAttribute('aria-pressed') === 'true');
  chequear('PC: prender el modo frena el arrastre del mapa', win.__mapa._arrastre === 'off');
  chequear('PC: prender el modo muestra el aviso', !!doc.querySelector('.arrastre-aviso'));
  tecla(win, 'Escape');
  chequear('PC: Escape apaga el modo', btnModo.getAttribute('aria-pressed') === 'false');
  chequear('PC: Escape devuelve el arrastre del mapa', win.__mapa._arrastre === 'on');
  chequear('PC: Escape saca el aviso', !doc.querySelector('.arrastre-aviso'));
  click(win, btnModo); click(win, btnModo);
  chequear('PC: apretar dos veces el boton lo deja apagado', btnModo.getAttribute('aria-pressed') === 'false' && win.__mapa._arrastre === 'on');

  // ---- Soltar: abre el formulario Mover de siempre ----
  const { p1, p2 } = prepararPotreros(win);
  const duenos = win.__duenos();
  const du1 = duenos[0] === undefined ? '' : duenos[0];
  cargar(win, p1, [['Vacas', du1, 5]]);
  cargar(win, p2, []);
  win.__enviados.length = 0;

  chequear('PC: existe soltarAnimales()', typeof win.soltarAnimales === 'function');
  if(typeof win.soltarAnimales !== 'function') return;
  click(win, btnPanel);   // ocultarlo: al soltar se tiene que volver a mostrar
  chequear('PC: (panel oculto antes de soltar)', oculto(win));
  const abrio = win.soltarAnimales(p1, p2);
  chequear('PC: soltarAnimales devuelve true cuando abre el formulario', abrio === true, String(abrio));
  chequear('PC: al soltar el panel sigue oculto (la ficha es una ventana aparte)', oculto(win));
  chequear('PC: al soltar se abre la ficha del potrero (#detalle)', doc.getElementById('detalle').style.display === 'flex', doc.getElementById('detalle').style.display);
  chequear('PC: el detalle queda en el potrero de origen', win.__seleccion() === p1, String(win.__seleccion()));
  const h3 = doc.querySelector('#form-zona h3');
  chequear('PC: se abre el formulario "Mover animales desde" el origen', !!h3 && h3.textContent.indexOf('Mover animales desde') === 0 && h3.textContent.indexOf(p1) > 0, h3 && h3.textContent);
  const dest = doc.getElementById('f-destino');
  chequear('PC: el destino ya viene elegido', !!dest && dest.value === p2, dest && dest.value);
  if(!dest) return;
  doc.getElementById('f-fecha').value = win.fechaISOHoy();
  click(win, doc.getElementById('f-confirmar'));
  chequear('PC: confirmar manda UN movimiento normal', win.__enviados.length === 1 && /^movimiento/.test(win.__enviados[0].tipo), JSON.stringify(win.__enviados.map(e => e.tipo)));
  chequear('PC: los animales llegaron al destino', win.totalPotrero(p2) === 5 && win.totalPotrero(p1) === 0, win.totalPotrero(p1) + '/' + win.totalPotrero(p2));

  // origen vacio y mismo potrero: no abre nada
  doc.getElementById('form-zona').innerHTML = '';
  chequear('PC: desde un potrero vacio no abre nada', win.soltarAnimales(p1, p2) === false && !doc.getElementById('f-destino'));
  chequear('PC: soltar en el mismo potrero no abre nada', win.soltarAnimales(p2, p2) === false && !doc.getElementById('f-destino'));

  // ---- El camino del mouse: empezarArrastre + terminarArrastre ----
  cargar(win, p1, [['Vacas', du1, 3]]);
  cargar(win, p2, []);
  doc.getElementById('form-zona').innerHTML = '';
  chequear('PC: existen empezarArrastre() y terminarArrastre()', typeof win.empezarArrastre === 'function' && typeof win.terminarArrastre === 'function');
  if(typeof win.empezarArrastre !== 'function' || typeof win.terminarArrastre !== 'function') return;
  win.empezarArrastre(p1);
  chequear('PC: sin el modo prendido, empezarArrastre no hace nada', win.terminarArrastre(p2) === false && !doc.getElementById('f-destino'));
  click(win, btnModo);
  win.empezarArrastre(p1);
  chequear('PC: con el modo prendido, soltar en otro potrero abre Mover con ese destino',
    win.terminarArrastre(p2) === true && doc.getElementById('f-destino') && doc.getElementById('f-destino').value === p2);
  chequear('PC: despues de soltar el modo sigue prendido (para mover otra tanda)', btnModo.getAttribute('aria-pressed') === 'true');
  tecla(win, 'Escape');
}

(async () => {
  const archivos = process.argv.slice(2);
  for(const a of archivos) await probarArchivo(a);
  console.log('\n' + (fallas ? fallas + ' verificacion(es) fallaron' : 'Todo OK'));
  process.exit(fallas ? 1 : 0);
})();
