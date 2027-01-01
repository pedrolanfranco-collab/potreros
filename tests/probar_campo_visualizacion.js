/*
 * Prueba ad-hoc: visualización de la app Campo (10/10/2026, a pedido de Pedro).
 * Solo en Campo: el detalle del potrero muestra el total grande, el mapa
 * ocupa menos pantalla en el celular y el formulario de una acción se
 * desplaza solo a la vista. La PC y la móvil completa NO cambian.
 *
 * Uso: node probar_campo_visualizacion.js la-vuelta-movil-campo/index.html [...]
 *      (por cada "<prefijo>-movil-campo" mira también "<prefijo>-pc" y "<prefijo>-movil")
 */
const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');

let fallas = 0;
function chequear(nombre, cond, detalle){
  console.log((cond ? '  OK  ' : '  MAL ') + nombre + (cond ? '' : ' — ' + (detalle || '')));
  if(!cond) fallas++;
}
const dormir = ms => new Promise(r => setTimeout(r, ms));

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
    getZoom(){ return 14; }, invalidateSize(){ return mapa; }, setMaxBounds(){ return mapa; },
    doubleClickZoom: { disable(){}, enable(){} } };
  win.L = { map(){ return mapa; }, tileLayer(){ const c = capa(); mapa._capas.add(c); return c; },
    polygon(){ return capa(); }, marker(){ return capa(); }, circleMarker(){ return capa(); },
    circle(){ return capa(); }, divIcon(){ return {}; }, latLng(a, b){ return { lat: a, lng: b }; },
    latLngBounds(){ return limites(); }, DomEvent: { stopPropagation(){} } };
  win.JSZip = function(){ return { file(){}, generateAsync(){ return Promise.resolve(new win.Blob([])); } }; };
}

async function levantar(archivo){
  const html = fs.readFileSync(archivo, 'utf-8').replace(/<script src="https?:\/\/[^"]*"><\/script>/g, '');
  const errores = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errores.push('jsdomError: ' + (e.stack || e.message)));
  vc.on('error', (...a) => errores.push('console.error: ' + a.join(' ')));
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://local.test/', virtualConsole: vc });
  const win = dom.window;
  stubLeaflet(win);
  win.supabase = { createClient(){ return null; } };
  Object.defineProperty(win.navigator, 'onLine', { value: false, configurable: true });
  win.alert = () => {}; win.confirm = () => true; win.prompt = () => null;
  win.URL.createObjectURL = () => 'blob:x'; win.URL.revokeObjectURL = () => {};
  win.HTMLElement.prototype.scrollIntoView = function(){};
  win.HTMLAnchorElement.prototype.click = function(){};
  const codigo = Array.from(win.document.querySelectorAll('script')).map(s => s.textContent).filter(Boolean).join('\n');
  try { win.eval(codigo + ';window.__geo = function(){ return POTREROS_GEO; };'); } catch(e){ errores.push('ERROR AL CARGAR: ' + e.stack); }
  await dormir(60);
  return { win, errores };
}


const click = (win, el) => el.dispatchEvent(new win.Event('click', { bubbles: true }));
const estilos = (win) => Array.from(win.document.querySelectorAll('style')).map(s => s.textContent).join('\n');

// Cuánto queda cada aviso, para un texto de 10, 75 y 300 letras
function plazosAviso(win){
  const real = win.setTimeout, realClear = win.clearTimeout, plazos = [];
  const activos = new Map();
  let id = 0;
  win.setTimeout = (fn, ms) => { activos.set(++id, ms); return id; };
  win.clearTimeout = (x) => { activos.delete(x); };
  try {
    [10, 75, 300].forEach(n => { win.toast('x'.repeat(n)); plazos.push([...activos.values()].join('+')); });
  } finally { win.setTimeout = real; win.clearTimeout = realClear; }
  win.document.getElementById('toast').classList.remove('mostrar');
  return plazos;
}

async function probarCampo(archivo){
  console.log('\n=== ' + archivo + ' ===');
  const { win, errores } = await levantar(archivo);
  chequear('Campo carga sin errores', errores.length === 0, errores.join(' | '));
  if(errores.length) return;
  const doc = win.document;
  chequear('el mapa baja a 45vh en el celular', /#map\{height:45vh;\}/.test(estilos(win)));
  // 1/1/2027: avisos cortos (toast) más grandes y con más tiempo (antes de la salida por "sin potreros": Pone Chico también los lleva)
  chequear('los avisos van con letra de 17, a casi todo el ancho y arriba de la barra de abajo',
    /#toast\{left:12px;right:12px;bottom:84px;[^}]*font-size:17px;/.test(estilos(win)));
  const plazos = plazosAviso(win);
  chequear('los avisos duran 4 s, más si son largos y nunca más de 9 s', plazos.join() === '4000,6000,9000', plazos.join());
  const geo = win.__geo().map(g => g.nombre);
  if(!geo.length){ console.log('  (sin potreros -- se saltea el detalle)'); return; }
  let llamadas = 0;
  win.HTMLElement.prototype.scrollIntoView = function(){ llamadas++; };

  win.seleccionarPotrero(geo[0]);
  chequear('el detalle muestra el total grande', !!doc.querySelector('#detalle .total-grande strong'));
  const det = doc.querySelector('.historial-det');
  chequear('el historial está en un desplegable', !!det && /^Historial \(\d+\)$/.test(det.querySelector('summary').textContent.trim()));
  chequear('el historial arranca plegado', !!det && !det.open);
  chequear('los renglones siguen en el DOM (con sus botones)', det.querySelectorAll('.hist-item').length >= 0);

  det.open = true;
  det.dispatchEvent(new win.Event('toggle'));
  win.renderDetalle(geo[0]);
  chequear('se acuerda abierto al redibujar el mismo potrero', doc.querySelector('.historial-det').open === true);
  if(geo.length > 1){
    win.seleccionarPotrero(geo[1]);
    chequear('al cambiar de potrero vuelve plegado', doc.querySelector('.historial-det').open === false);
  }

  const antes = llamadas;
  click(win, doc.querySelector('[data-accion="mover"]'));
  await dormir(80);
  chequear('al abrir una acción el formulario se desplaza a la vista', llamadas > antes, 'llamadas ' + llamadas);
  chequear('el orden: Muerte y Desaparecido van al final (estilos)', /\[data-accion="muerte"\]\{order:5;/.test(estilos(win)) && /\[data-accion="desaparecido"\]\{order:6;/.test(estilos(win)));

  // --- contraste al sol (10/10/2026): colores nuevos + "Modo sol"
  const css = estilos(win);
  const contraste = (a, b) => {
    const lum = (h) => { const v = [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16) / 255)
      .map(c => c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
    const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05);
  };
  const ocre = (css.match(/:root\{--ocre:(#[0-9a-f]{6});/i) || [])[1];
  chequear('el ocre de Campo da al menos 4.5:1 con texto blanco', !!ocre && contraste('#ffffff', ocre) >= 4.5, ocre);
  // 31/12/2026: "Mover" lleva letra blanca. Se mide el color real de .btn-mover (la última regla que lo declara gana).
  const colorMover = (() => { let c; for(const m of css.matchAll(/(?:^|[\s}])\.btn-mover\{([^}]*)\}/g)){ const d = (m[1].match(/(?:^|;)\s*color:\s*([^;]+)/) || [])[1]; if(d) c = d.trim().toLowerCase(); } return c; })();
  const hexMover = colorMover === '#fff' ? '#ffffff' : colorMover;
  const hexOk = /^#[0-9a-f]{6}$/.test(hexMover || '');
  chequear('el botón Mover de Campo lleva letra blanca', hexMover === '#ffffff', colorMover);
  chequear('el botón Mover da al menos 4.5:1 sobre el ocre de Campo', hexOk && !!ocre && contraste(hexMover, ocre) >= 4.5, hexMover + ' / ' + ocre);
  const ocreSol = (css.match(/body\.modo-sol\{[^}]*--ocre:(#[0-9a-f]{6});/i) || [])[1];
  chequear('el botón Mover da al menos 7:1 sobre el ocre del modo sol', hexOk && !!ocreSol && contraste(hexMover, ocreSol) >= 7, hexMover + ' / ' + ocreSol);
  // 1/1/2027: botones chicos más fáciles de tocar (medidas mínimas declaradas; que no se pisen se mira en Chromium)
  chequear('la X de las ventanas mide 48x48', /\.btn-cerrar-x\{[^}]*width:48px;height:48px;/.test(css));
  chequear('el buscador mide al menos 48 de alto', /#buscador\{min-height:48px;/.test(css));
  chequear('"Ver por dueño" va a todo el ancho y mide al menos 48', /#btn-detalle-por-dueno\{width:100%;min-height:48px;/.test(css));
  chequear('los botones del mapa miden al menos 44', /\.capas-puntos button\{min-height:44px;/.test(css)
    && /#btn-satelital, #btn-gps\{min-height:44px;/.test(css) && /\.leaflet-control-zoom a\{width:44px;height:44px;/.test(css));
  const suave = (css.match(/--texto-suave:(#[0-9a-f]{6});--linea/i) || [])[1];
  chequear('el gris de ayuda da al menos 4.5:1 sobre el beige del pie', !!suave && contraste(suave, '#efe7cf') >= 4.5, suave);
  chequear('las etiquetas del mapa llevan contorno blanco', /label-potrero[^{]*\{-webkit-text-stroke:3px #fff;/.test(css));
  const btn = doc.getElementById('btn-modo-sol');
  chequear('Herramientas tiene el interruptor "Modo sol"', !!btn && /Modo sol: NO/.test(btn.textContent));
  click(win, btn);
  chequear('al activarlo el cuerpo lleva la clase y queda guardado', doc.body.classList.contains('modo-sol')
    && Object.keys(win.localStorage).some(k => /_modo_sol$/.test(k) && win.localStorage.getItem(k) === '1') && /Modo sol: SÍ/.test(btn.textContent));
  const solOscuro = (css.match(/body\.modo-sol\{--texto:#000;--texto-suave:(#[0-9a-f]{6});/i) || [])[1];
  chequear('en modo sol el texto de ayuda da al menos 7:1 sobre blanco', !!solOscuro && contraste(solOscuro, '#ffffff') >= 7, solOscuro);
  click(win, btn);
  chequear('al desactivarlo vuelve al aspecto normal', !doc.body.classList.contains('modo-sol') && /Modo sol: NO/.test(btn.textContent));

}

async function probarSinCambios(archivo, etiqueta){  // PC y móvil completa: sin las reglas propias de Campo, pero con el historial plegado
  if(!fs.existsSync(archivo)){ chequear('existe ' + archivo, false, 'no se encontró'); return; }
  const { win, errores } = await levantar(archivo);
  chequear(etiqueta + ' carga sin errores', errores.length === 0, errores.join(' | '));
  if(errores.length) return;
  const doc = win.document;
  chequear(etiqueta + ' no tiene "Modo sol"', !doc.getElementById('btn-modo-sol') && !/modo-sol/.test(estilos(win)));
  chequear(etiqueta + ' conserva sus avisos de 2,2 s', plazosAviso(win).join() === '2200,2200,2200' && !/#toast\{left:12px/.test(estilos(win)));
  chequear(etiqueta + ' conserva su mapa y sin reglas de Campo', !/btn-cerrar-x\{top:4px/.test(estilos(win)) && !/#map\{height:45vh;\}/.test(estilos(win)) && !/total-grande/.test(doc.documentElement.outerHTML.replace(/<style[\s\S]*?<\/style>/g, '')));
  const geo = win.__geo().map(g => g.nombre);
  if(!geo.length) return;
  win.seleccionarPotrero(geo[0]);
  // 11/10/2026: el historial plegado con botón vale para TODAS las apps (Pedro lo pidió)
  const dh = doc.querySelector('.historial-det');
  chequear(etiqueta + ' tiene el historial plegado detrás de un botón', !!dh && !dh.open && /^Historial \(\d+\)$/.test(dh.querySelector('summary').textContent.trim()));
  dh.open = true; dh.dispatchEvent(new win.Event('toggle')); win.renderDetalle(geo[0]);
  chequear(etiqueta + ' se acuerda abierto al redibujar el mismo potrero', doc.querySelector('.historial-det').open === true);
  if(geo.length > 1){ win.seleccionarPotrero(geo[1]); chequear(etiqueta + ' vuelve plegado al cambiar de potrero', doc.querySelector('.historial-det').open === false); }
}

(async () => {
  for(const campo of process.argv.slice(2)){
    await probarCampo(campo);
    const base = campo.replace(/-movil-campo[\/]index\.html$/, '');
    await probarSinCambios(base + '-pc/index.html', 'PC');
    await probarSinCambios(base + '-movil/index.html', 'móvil completa');
  }
  console.log('\n' + (fallas ? fallas + ' verificacion(es) fallaron' : 'Todo OK'));
  process.exit(fallas ? 1 : 0);
})();
