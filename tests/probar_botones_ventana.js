/*
 * Botones de ventana de la PC (29/12/2026, pedido de Pedro): minimizar, agrandar y cerrar en cada .modal-overlay.
 * Uso: node tests/probar_botones_ventana.js --pc <index.html>... --sin <index.html>...
 *   --pc : apps que los llevan (las 3 PC).   --sin : apps que no los llevan (móvil y Campo).
 *
 * Lo que cuida:
 *   - toda ventana los tiene, menos las que hay que contestar (quién sos y las claves);
 *   - minimizar no pierde lo escrito y la app no se recarga sola con una ventana minimizada;
 *   - el botón del menú trae de vuelta la minimizada sin vaciarla, y un .click() por código sí la abre de cero;
 *   - cada ventana minimizada tiene su propia ficha en la barra, y cerrar deja todo limpio.
 * jsdom no mide: tamaños y que nada quede encimado se miran en Chromium.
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

function crearServidor(){
  const filas = [];
  return {
    filas,
    createClient(){
      return { from(){
        const q = {
          _filtros: [], select(){ return q; }, eq(){ return q; }, gt(){ return q; }, order(){ return q; },
          insert(obj){ filas.push(obj); return Promise.resolve({ error: null }); },
          then(res){ return Promise.resolve(res({ data: filas.slice(), error: null })); }
        };
        return q;
      } };
    }
  };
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
  win.supabase = { createClient: crearServidor().createClient };
  Object.defineProperty(win.navigator, 'onLine', { value: true, configurable: true });
  win.alert = () => {}; win.confirm = () => true; win.prompt = () => null;
  win.URL.createObjectURL = () => 'blob:x'; win.URL.revokeObjectURL = () => {};
  const codigo = Array.from(win.document.querySelectorAll('script')).map(s => s.textContent).filter(Boolean).join('\n');
  try { win.eval(codigo); } catch(e){ errores.push('ERROR AL CARGAR: ' + e.stack); }
  await new Promise(r => setTimeout(r, 60));
  return { win, errores };
}

const SIN_BOTONES = ['modal-clave-campo', 'modal-clave-clima', 'modal-usuario'];
const esperar = () => new Promise(r => setTimeout(r, 5));   // el MutationObserver y el setTimeout(0) de la app

/* Un clic "de la persona" (isTrusted). Un clic fabricado en jsdom siempre sale con isTrusted=false, y la app los distingue
   a propósito; por eso se marca el objeto interno. Si una versión nueva de jsdom lo cambia, falla acá con un error claro. */
function clicDePersona(win, el){
  const interno = o => {
    const s = Object.getOwnPropertySymbols(o).find(x => x.description === 'impl');
    if(!s) throw new Error('jsdom cambió por dentro: no se puede simular un clic de la persona');
    return o[s];
  };
  const ev = new win.MouseEvent('click', { bubbles: true, cancelable: true });
  interno(ev).isTrusted = true;
  interno(el)._dispatch(interno(ev));
  if(!ev.isTrusted) throw new Error('el clic simulado no quedó como clic de la persona');
}

/* En un navegador, el.style.display = 'flex' le saca el !important que hubiera (comprobado en Chromium el 29/12/2026) y así
   se entera la app de que reabrieron una ventana minimizada. jsdom se lo deja puesto: acá se lo hace andar igual. */
function displayComoNavegador(el){
  Object.defineProperty(el.style, 'display', { configurable: true,
    get(){ return this.getPropertyValue('display'); },
    set(v){ this.removeProperty('display'); if(v) this.setProperty('display', v); } });
}

async function probarPC(archivo){
  console.log('\n=== ' + archivo + ' (PC) ===');
  const { win, errores } = await levantar(archivo);
  const doc = win.document;
  chequear('carga sin errores', !errores.length, errores[0]);
  if(errores.length) return;
  const $ = id => doc.getElementById(id);
  const est = m => win.getComputedStyle(m);
  const fichas = () => Array.from(doc.querySelectorAll('#barra-ventanas button'));
  const ventanas = Array.from(doc.querySelectorAll('.modal-overlay'));
  ventanas.forEach(m => { displayComoNavegador(m); m.style.display = 'none'; });
  await esperar();

  const sin = ventanas.filter(m => m.querySelectorAll('.btn-ventana').length !== 2).map(m => m.id).sort();
  const esperadas = SIN_BOTONES.filter(id => $(id));
  chequear('todas las ventanas tienen los dos botones, menos las que hay que contestar',
    ventanas.length > 30 && JSON.stringify(sin) === JSON.stringify(esperadas), 'sin botones: ' + sin.join(', '));
  chequear('las que hay que contestar siguen con su ✕', esperadas.every(id => $(id).querySelector('.btn-cerrar-x')));

  const malas = [];
  let conectadas = 0;
  for(const m of ventanas.filter(v => !sin.includes(v.id))){
    const ck = (que, c) => { if(!c) malas.push(m.id + ': ' + que); };
    const min = m.querySelector('.btn-ventana-min'), max = m.querySelector('.btn-ventana-max');
    const cerrar = m.querySelector('.btn-cerrar-x');
    // Una función apagada en este campo deja su ventana sin conectar (ni la ✕ anda): ahí no se mira el cierre
    m.style.display = 'flex'; cerrar.click(); await esperar();
    const conectada = est(m).display === 'none';
    if(conectada) conectadas++;
    m.style.display = 'flex'; await esperar();
    min.click(); await esperar();
    ck('minimizar la esconde sin cerrarla', est(m).visibility === 'hidden' && est(m).display === 'flex' && m.style.display === 'flex');
    ck('minimizar deja una ficha con nombre', fichas().length === 1 && fichas()[0].textContent.trim());
    if(fichas()[0]) fichas()[0].click();
    await esperar();
    ck('la ficha la trae de vuelta', est(m).visibility !== 'hidden' && est(m).display === 'flex' && !fichas().length);
    max.click(); await esperar();
    ck('agrandar', m.classList.contains('ventana-max') && max.getAttribute('aria-label') === 'Volver al tamaño normal');
    max.click(); await esperar();
    ck('volver al tamaño normal', !m.classList.contains('ventana-max') && max.getAttribute('aria-label') === 'Agrandar');
    max.click();
    if(conectada){ cerrar.click(); await esperar(); ck('la ✕ cierra', est(m).display === 'none'); }
    m.style.display = 'none'; await esperar();
    ck('al cerrar vuelve al tamaño normal', !m.classList.contains('ventana-max'));
  }
  chequear('la ✕ anda en las ventanas que usa este campo', conectadas >= 15, 'andan: ' + conectadas);
  chequear('cada ventana: minimizar, volver, agrandar, achicar y cerrar', !malas.length, malas.slice(0, 5).join(' | '));

  // Abrir como la persona: la sección del menú y, si tiene varios botones, el de la lista
  const abrirPorMenu = async (idBoton, sec) => {
    clicDePersona(win, doc.querySelector(`#pc-rail [data-pc-seccion="${sec}"]`)); await esperar();
    const enLista = $('pc-seccion').style.display === 'flex' && doc.querySelector(`#pc-seccion-lista [data-pc-ir="${idBoton}"]`);
    if(enLista){ clicDePersona(win, enLista); await esperar(); }
    return !!enLista;
  };
  const guarda = (doc.documentElement.innerHTML.match(/function sinNadaEnPantalla\(\) \{[\s\S]*?\n  \}/) || [])[0];
  chequear('se encontró la guarda de la recarga', !!guarda);
  const puedeRecargar = () => { if(doc.activeElement) doc.activeElement.blur(); return win.eval(`(${guarda})()`); };
  chequear('sin ventanas abiertas la app puede recargarse', puedeRecargar() === true);

  // [botón, sección del menú, ventana, ¿muestra lista?]: una sección que muestra la lista y una que abre directo
  const casos = [['btn-coeficientes', 'potreros', 'modal-coef', true]];
  if($('btn-guias') && $('btn-guias').style.display !== 'none') casos.push(['btn-guias', 'dicose', 'modal-guias', false]);
  for(const [boton, seccion, ventana, conLista] of casos){
    const m = $(ventana);
    const fueLista = await abrirPorMenu(boton, seccion);
    chequear(`${ventana}: se abre desde el menú ${conLista ? 'con lista' : 'directo'}`, est(m).display === 'flex' && fueLista === conLista);
    const campo = Array.from(m.querySelectorAll('input')).find(i => ['text', 'number'].includes(i.type) && !i.readOnly);
    campo.value = '77';
    m.querySelector('.btn-ventana-max').click();
    m.querySelector('.btn-ventana-min').click(); await esperar();
    chequear(`${ventana}: minimizada, la app NO se recarga sola`, puedeRecargar() === false);
    let abrio = 0;
    const contar = () => { abrio++; };
    $(boton).addEventListener('click', contar);
    await abrirPorMenu(boton, seccion);
    $(boton).removeEventListener('click', contar);
    chequear(`${ventana}: el menú la trae de vuelta, no la abre de cero`, abrio === 0 && est(m).visibility !== 'hidden' && !fichas().length,
      `aperturas: ${abrio}, fichas: ${fichas().length}`);
    chequear(`${ventana}: conserva lo escrito y el tamaño`, campo.value === '77' && m.classList.contains('ventana-max'), 'valor: ' + campo.value);
    chequear(`${ventana}: el menú quedó cerrado`, $('pc-seccion').style.display !== 'flex');
    m.querySelector('.btn-ventana-min').click(); await esperar();
    abrio = 0;
    $(boton).addEventListener('click', contar);
    $(boton).click(); await esperar();   // así la abre "Editar": por código
    $(boton).removeEventListener('click', contar);
    chequear(`${ventana}: un .click() por código sí la abre de cero`, abrio === 1 && est(m).visibility !== 'hidden' && !fichas().length);
    m.querySelector('.btn-cerrar-x').click(); await esperar();
  }

  const [a, b] = [$('modal-coef'), $('modal-stock')];
  a.style.display = 'flex'; b.style.display = 'flex'; await esperar();
  a.querySelector('.btn-ventana-min').click();
  b.querySelector('.btn-ventana-min').click(); await esperar();
  chequear('dos minimizadas: una ficha cada una', fichas().map(f => f.dataset.ventana).join() === 'modal-coef,modal-stock');
  a.querySelector('.btn-ventana-min').click(); await esperar();
  chequear('minimizar dos veces no repite la ficha', fichas().length === 2);
  a.style.display = 'none'; await esperar();
  chequear('si la app cierra una minimizada, se va solo su ficha', fichas().map(f => f.dataset.ventana).join() === 'modal-stock'
    && !a.classList.contains('ventana-min') && est(b).visibility === 'hidden');
  b.style.display = 'none'; await esperar();
  chequear('sin ventanas la barra queda vacía', !fichas().length && puedeRecargar() === true);
  chequear('sin errores en todo el recorrido', !errores.length, errores[0]);
}

function probarSin(archivo){
  console.log('\n=== ' + archivo + ' (sin botones) ===');
  const html = fs.readFileSync(archivo, 'utf-8');
  chequear('no lleva los botones de ventana', !/btn-ventana|barra-ventanas|iniciarBotonesVentana/.test(html));
}

(async () => {
  const pc = [], sin = [];
  let lista = null;
  process.argv.slice(2).forEach(a => { if(a === '--pc') lista = pc; else if(a === '--sin') lista = sin; else if(lista) lista.push(a); });
  if(!pc.length){ console.error('Uso: node tests/probar_botones_ventana.js --pc <index.html>... --sin <index.html>...'); process.exit(2); }
  for(const a of pc) await probarPC(a);
  sin.forEach(probarSin);
  console.log('\n' + (fallas ? fallas + ' verificacion(es) fallaron' : 'Todo OK'));
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('  MAL la prueba se cortó — ' + e.stack); process.exit(1); });
