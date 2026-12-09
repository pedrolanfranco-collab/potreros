/*
 * Prueba: recaravaneo (8/12/2026, CONFIG.recaravaneo: La Vuelta y María Laura, PC y móvil; Pone Chico no lo tiene).
 * Caravana perdida y reemplazada por otra con OTRO número. Se verifica: botón y modal solo donde corresponde; la versión
 * y la fecha en el encabezado; guardar con señal (insert en `recaravaneos` con los campos de la regla); guardar sin señal
 * (queda en la cola y sale al volver la señal); 23505 = ya guardado; bloqueos (nueva == vieja, nueva de un animal activo,
 * nueva ya usada); buscar la nueva muestra la ficha de la vieja con el cartel; buscar la vieja muestra "Reemplazada por";
 * "Caravanas anteriores" en la ficha; anular solo en la PC (otra fila con `anula`); padrón sin la columna
 * caravanas_anteriores no rompe la búsqueda; la tabla recaravaneos que no contesta deja la lista vacía sin romper nada.
 * Usa el mismo Supabase falso y el mismo DOM que probar_padron_offline.js (jsdom; sin service worker ni IndexedDB real).
 */
const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');

let fallas = 0;
function chequear(nombre, cond, detalle){
  console.log((cond ? '  OK  ' : '  MAL ') + nombre + (cond ? '' : ' — ' + (detalle || '')));
  if(!cond) fallas++;
}
const esperar = ms => new Promise(r => setTimeout(r, ms));
const insRecar = s => s.insertados.filter(x => x._tabla === 'recaravaneos');
const p2 = x => String(x).padStart(2, '0');
function masDias(n){ const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${p2(d.getMonth()+1)}-${p2(d.getDate())}`; }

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

function fila(id8, extra){
  return Object.assign({ establecimiento:'la_vuelta', id8, ide:'858000' + id8, sexo:'MACHO', categoria:'Novillito 1-2', gen:'4',
    propietario:'SILVIA', potrero:'21', estado_carencia:'APTO', fecha_apto:null, dias_restantes:null, producto_carencia:null,
    proximo_tratamiento:null, ultimo_peso:null, peso_fecha:null, ultima_lectura:'2026-10-20', actualizado:'2026-10-07T08:54:12+00:00',
    estado_vida:'ACTIVO', baja_motivo:null, baja_fecha:null, baja_guia:null, pesadas:null, ganancia_diaria:null, pesadas_totales:0,
    rodeo:null, rodeo_fecha:null, nota:null, nota_fecha:null, faltantes:null }, extra || {});
}

// Padrón de prueba: la vieja (37620042, con datos de carencia), una caravana activa (55555555) y una de baja (50319677).
// Para cada campo con recaravaneo. La nueva 99000001 NO está en el padrón (es la caravana que todavía no bajó).
function crearServidor(){
  const s = { filas: [], recaravaneos: [], consultas: [], insertados: [], headers: {}, modo: {} };
  ['la_vuelta', 'maria_laura'].forEach(e => {
    s.filas.push(fila('37620042', { establecimiento: e, estado_carencia:'NO APTO', fecha_apto: masDias(40), producto_carencia:'EON' }));
    s.filas.push(fila('55555555', { establecimiento: e, categoria:'Vaca', sexo:'HEMBRA' }));
    s.filas.push(fila('44444444', { establecimiento: e, categoria:'Vaca', sexo:'HEMBRA' }));
    s.filas.push(fila('33333333', { establecimiento: e, categoria:'Vaca', sexo:'HEMBRA' }));
    s.filas.push(fila('50319677', { establecimiento: e, estado_vida:'BAJA', baja_motivo:'se fue', baja_fecha:'2025-07-31', baja_guia:'D373808' }));
    // v5.1: dos machos activos (mismo sexo): la vieja 11111111 y la nueva 22222222, que ya tiene lecturas (el bastón la leyó)
    s.filas.push(fila('11111111', { establecimiento: e }));
    s.filas.push(fila('22222222', { establecimiento: e }));
    // Un recaravaneo ya cargado y vigente: 37620042 pasó a ser 99000001.
    s.recaravaneos.push({ id:'rc_pre_1', establecimiento: e, id8_anterior:'37620042', ide_anterior:null, id8_nueva:'99000001',
      ide_nueva:null, fecha:'2026-11-20', motivo:'Perdió el botón', snig_declarado:false, nota:null, dispositivo:'x',
      usuario:null, anula:null, creado_en:'2026-11-20T10:00:00+00:00' });
  });
  s.createClient = (url, key, opciones) => {
    s.headers = (opciones && opciones.global && opciones.global.headers) || {};
    return { from(tabla){
      const q = { tabla, cols:'*', filtros:[], nombres:[], orden:[], rango:null, esInsert:false, datosInsert:null,
        select(c){ q.cols = c || '*'; return q; },
        eq(c, v){ q.filtros.push(r => r[c] === v); q.nombres.push('eq:' + c + '=' + v); return q; },
        gte(c, v){ q.filtros.push(r => r[c] != null && String(r[c]) >= String(v)); return q; },
        in(c, vs){ q.filtros.push(r => vs.includes(r[c])); return q; },
        order(c){ q.orden.push(c); return q; },
        range(d, h){ q.rango = [d, h]; return q; },
        limit(){ return q; },
        insert(datos){
          q.esInsert = true; q.datosInsert = datos;
          s.insertados.push(Object.assign({}, datos, { _tabla: tabla }));
          const error = (s.modo.errorInsert && tabla === 'recaravaneos') ? s.modo.errorInsert : null;
          if(!error && tabla === 'recaravaneos') s.recaravaneos.push(Object.assign({ anula: null, creado_en: 'ahora' }, datos));
          return Promise.resolve({ error, status: error ? 409 : 201, data: null });
        },
        upsert(){ return Promise.resolve({ error:null, status:201 }); },
        delete(){ return q; }, is(){ return q; }, not(){ return q; },
        then(res, rej){
          if(q.esInsert) return Promise.resolve({ error: null, status: 201 }).then(res, rej);
          if(tabla === 'recaravaneos'){
            if(s.modo.tablaRota) return Promise.resolve({ data: null, error: { code: '42P01', message: 'relation "recaravaneos" does not exist' }, status: 404 }).then(res, rej);
            let datos = s.recaravaneos.filter(r => q.filtros.every(f => f(r)));
            if(q.orden.length){ const c = q.orden[0]; datos = datos.slice().sort((a, b) => String(a[c]).localeCompare(String(b[c]))); }
            if(q.rango) datos = datos.slice(q.rango[0], q.rango[1] + 1);
            return Promise.resolve({ data: JSON.parse(JSON.stringify(datos)), error: null, status: 200 }).then(res, rej);
          }
          if(tabla !== 'animales_caravana') return Promise.resolve({ data: [], error: null, status: 200 }).then(res, rej);
          const busqueda = q.nombres.length === 0 && q.cols === '*' ? true : q.filtros.length > 1 && q.cols === '*';
          s.consultas.push({ cols: q.cols, busqueda });
          if(q.cols.indexOf('caravanas_anteriores') !== -1 && s.modo.sinColumna){
            return Promise.resolve({ data: null, error: { code: '42703', message: 'column animales_caravana.caravanas_anteriores does not exist' }, status: 400 }).then(res, rej);
          }
          let datos = s.filas.filter(r => q.filtros.every(f => f(r)));
          if(q.orden.length){ const c = q.orden[0]; datos = datos.slice().sort((a, b) => String(a[c]).localeCompare(String(b[c]))); }
          if(q.rango) datos = datos.slice(q.rango[0], Math.min(q.rango[1], q.rango[0] + 999) + 1);
          if(q.cols !== '*'){ const cs = q.cols.split(',').map(x => x.trim()); datos = datos.map(r => { const o = {}; cs.forEach(c => { if(c in r) o[c] = r[c]; }); return o; }); }
          return Promise.resolve({ data: JSON.parse(JSON.stringify(datos)), error: null, status: 200 }).then(res, rej);
        }
      };
      return q;
    } };
  };
  return s;
}

async function levantar(archivo, servidor, opciones){
  const op = opciones || {};
  const html = fs.readFileSync(archivo, 'utf-8').replace(/<script src="https?:\/\/[^"]*"><\/script>/g, '');
  const errores = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => { if(!/Not implemented: navigation/.test(e.message || '')) errores.push('jsdomError: ' + (e.stack || e.message)); });
  vc.on('error', (...a) => errores.push('console.error: ' + a.join(' ')));
  const dom = new JSDOM(html, { runScripts:'outside-only', pretendToBeVisual:true, url:'https://local.test/', virtualConsole: vc });
  const win = dom.window;
  stubLeaflet(win);
  win.supabase = { createClient: servidor.createClient };
  let enLinea = op.enLinea !== false;
  Object.defineProperty(win.navigator, 'onLine', { get(){ return enLinea; }, configurable:true });
  win.alert = () => {}; win.confirm = () => true; win.prompt = () => null;
  win.URL.createObjectURL = () => 'blob:x'; win.URL.revokeObjectURL = () => {};
  win.HTMLElement.prototype.scrollIntoView = function(){};
  win.HTMLAnchorElement.prototype.click = function(){};
  const est = JSON.parse(html.match(/const CONFIG = (\{.*?\});\n/)[1]).establecimiento;
  win.localStorage.setItem('clave_campo_' + est, 'clavedeprueba123');
  const codigo = Array.from(win.document.querySelectorAll('script')).map(s => s.textContent).filter(Boolean).join('\n');
  try{
    win.eval(codigo + `
      ;window.__sincronizar = sincronizar;
      window.__est = function(){ return estado; };
      window.__leerPadronCon = leerPadronCon;
      window.__ficha = fichaCaravanaHTML;
      window.__clienteSupabase = clienteSupabase;
      window.__resolver = resolverCaravana;
      window.__anteriores = anterioresDe;
    `);
  }catch(e){ errores.push('ERROR AL CARGAR: ' + e.stack); }
  await esperar(60);
  return { win, errores, est, setEnLinea(v){ enLinea = v; } };
}

async function clic(win, id){ win.document.getElementById(id).dispatchEvent(new win.Event('click', { bubbles:true })); await esperar(40); }
async function buscar(win, numero){
  await clic(win, 'btn-caravana');
  win.document.getElementById('cv-numero').value = numero;
  await clic(win, 'cv-buscar');
  await esperar(120);
  return win.document.getElementById('cv-resultado').textContent;
}
// Carga el formulario de recaravaneo y lo guarda. Devuelve el texto del aviso.
async function recaravanear(win, vieja, nueva, extra){
  const doc = win.document;
  await clic(win, 'btn-recaravanear');
  doc.getElementById('recar-vieja').value = vieja;
  doc.getElementById('recar-vieja').dispatchEvent(new win.Event('change', { bubbles:true }));
  await esperar(120);
  doc.getElementById('recar-nueva').value = nueva;
  doc.getElementById('recar-nueva').dispatchEvent(new win.Event('change', { bubbles:true }));
  await esperar(120);
  doc.getElementById('recar-fecha').value = '2026-12-08';
  Object.assign(doc.getElementById('recar-motivo'), (extra && extra.motivo) ? { value: extra.motivo } : {});
  if(extra && extra.confirma) doc.getElementById('recar-confirma').checked = true;
  if(extra && extra.mismo) doc.getElementById('recar-mismo').checked = true;
  await clic(win, 'recar-guardar');
  await esperar(160);
  return doc.getElementById('recar-aviso').textContent;
}

(async () => {
  const archivos = process.argv.slice(2);
  if(!archivos.length){ console.error('uso: node probar_recaravaneo.js <archivo.html>...'); process.exit(2); }
  for(const a of archivos){
    console.log('\n=== ' + a + ' ===');
    const cfg = JSON.parse(fs.readFileSync(a, 'utf-8').match(/const CONFIG = (\{.*?\});\n/)[1]);
    const esPc = /-pc[\\/]/.test(a);
    const conRecar = cfg.establecimiento === 'la_vuelta' || cfg.establecimiento === 'maria_laura';

    // 1. Sin recaravaneo (Pone Chico): ni botón ni modal, y la búsqueda sigue siendo la de siempre
    if(!conRecar){
      const s0 = crearServidor();
      const app0 = await levantar(a, s0, { enLinea: true });
      if(app0.errores.length){ chequear('carga sin errores', false, app0.errores[0]); fallas++; continue; }
      chequear('sin recaravaneo: no hay botón "Recaravanear"', !app0.win.document.getElementById('btn-recaravanear'));
      chequear('sin recaravaneo: no hay modal de recaravaneo', !app0.win.document.getElementById('modal-recaravaneo'));
      chequear('sin recaravaneo: CONFIG.recaravaneo falso', cfg.recaravaneo === false);
      continue;
    }

    // 2. Campos con recaravaneo (La Vuelta y María Laura, PC y móvil)
    chequear('CONFIG.recaravaneo prendido', cfg.recaravaneo === true);
    const s = crearServidor();
    const app = await levantar(a, s, { enLinea: true });
    const { win } = app; const doc = win.document;
    if(app.errores.length){ chequear('carga sin errores', false, app.errores[0]); fallas++; continue; }
    await win.__sincronizar(false);
    await esperar(60);

    chequear('botón "Recaravanear" visible', doc.getElementById('btn-recaravanear') && doc.getElementById('btn-recaravanear').style.display !== 'none');
    chequear('modal de recaravaneo presente', !!doc.getElementById('modal-recaravaneo'));
    // las páginas Campo (-campo) muestran la versión del móvil simple (versionMovilSimple)
    const esCampo = /-campo[\/]/.test(a);
    const version = esPc ? cfg.versionPc : (esCampo ? cfg.versionMovilSimple : cfg.versionMovil);
    const fecha = esPc ? cfg.fechaVersionPc : (esCampo ? cfg.fechaVersionMovilSimple : cfg.fechaVersionMovil);
    chequear('encabezado con versión y fecha (' + version + ' · ' + fecha + ')',
      doc.body.textContent.includes('v' + version) && doc.body.textContent.includes('· ' + fecha), 'v' + version + ' · ' + fecha);
    chequear('versión x.y (5.1 en la PC y el móvil, 3.1 en Campo) y fecha de la config', /^\d+\.\d$/.test(version) && fecha === '09/12/2026', version + ' ' + fecha);

    // La base trae el recaravaneo cargado: la lista del campo lo tiene

    // 3. Buscar la vieja: cartel "Reemplazada por" y la ficha de la vieja (la nueva no está en el padrón)
    let t = await buscar(win, '37620042');
    chequear('buscar la vieja muestra "Reemplazada por 99000001"', /Reemplazada por 99000001/.test(t), t.slice(0, 200));
    chequear('buscar la vieja muestra su ficha (Novillito)', /Novillito/.test(t), t.slice(0, 200));

    // 4. Buscar la nueva (no está en el padrón): ficha de la vieja con el cartel
    t = await buscar(win, '99000001');
    chequear('buscar la nueva muestra "Caravana nueva desde 20/11/2026 (antes 37620042)"', /Caravana nueva desde 20\/11\/2026 \(antes 37620042\)/.test(t), t.slice(0, 200));
    chequear('buscar la nueva muestra la ficha de la vieja', /Novillito/.test(t), t.slice(0, 200));
    // La línea "Caravanas anteriores" es de la ficha del animal: la de la nueva lista la cadena (la vieja) y la del padrón
    const fichaNueva = app.win.__ficha(fila('99000001', { establecimiento: app.est }));
    chequear('ficha de la nueva: "Caravanas anteriores" sale de la cadena de recaravaneos', /Caravanas anteriores/.test(fichaNueva) && /37620042/.test(fichaNueva), fichaNueva.slice(0, 200));
    const fichaConPadron = app.win.__ficha(fila('99000001', { establecimiento: app.est, caravanas_anteriores: [{ id8: '12345678', hasta: '2026-11-01', motivo: 'x' }] }));
    chequear('ficha: "Caravanas anteriores" sale de caravanas_anteriores del padrón', /12345678/.test(fichaConPadron), fichaConPadron.slice(0, 200));
    chequear('ficha sin cadena ni padrón: no aparece la línea', !/Caravanas anteriores/.test(app.win.__ficha(fila('66666666', { establecimiento: app.est }))));
    chequear('la ficha tiene el botón "Recaravanear"', !!doc.querySelector('[data-recar-cargar="99000001"]') || !!doc.querySelector('[data-recar-cargar="37620042"]'));

    // 5. Bloqueos al guardar
    let aviso = await recaravanear(win, '37620042', '37620042');
    chequear('bloquea nueva == vieja', /igual a la vieja/.test(aviso), aviso);
    aviso = await recaravanear(win, '37620042', '1234');
    chequear('bloquea nueva con menos de 8 dígitos', /8 dígitos/.test(aviso), aviso);
    // v5.1 (a): la nueva ya es de un animal activo y NO se tilda "Es el mismo animal": no guarda y lo explica
    aviso = await recaravanear(win, '11111111', '22222222');
    chequear('nueva activa sin tildar "mismo animal": no guarda y explica', /animal activo/.test(aviso) && /Es el mismo animal/.test(aviso) && insRecar(s).length === 0, aviso);
    const quienNueva = doc.getElementById('recar-nueva-quien').textContent;
    chequear('nueva activa: muestra sus datos (categoría y propietario) y el tilde "mismo animal"',
      /Novillito/.test(quienNueva) && /SILVIA/.test(quienNueva) && doc.getElementById('recar-mismo-wrap').style.display !== 'none', quienNueva);
    // v5.1 (d): la línea de la vieja muestra el propietario
    const quienVieja = doc.getElementById('recar-vieja-quien').textContent;
    chequear('la línea de la vieja muestra el propietario', /propietario SILVIA/.test(quienVieja), quienVieja);
    // cambiar el número de la nueva destilda "mismo animal" y esconde el tilde
    doc.getElementById('recar-mismo').checked = true;
    doc.getElementById('recar-nueva').value = '99999999';
    doc.getElementById('recar-nueva').dispatchEvent(new win.Event('change', { bubbles:true }));
    await esperar(120);
    chequear('cambiar la nueva destilda "mismo animal" y esconde el tilde', doc.getElementById('recar-mismo').checked === false && doc.getElementById('recar-mismo-wrap').style.display === 'none');
    // v5.1 (c): sexo distinto (vieja macho, nueva hembra): no guarda aunque se tilde
    aviso = await recaravanear(win, '11111111', '55555555', { mismo: true });
    chequear('sexo distinto (macho vs hembra): no guarda aunque tilde "mismo animal"', /No puede ser el mismo animal/.test(aviso) && insRecar(s).length === 0, aviso);
    aviso = await recaravanear(win, '55555555', '99000001');
    chequear('bloquea nueva ya usada en un recaravaneo vigente', /ya figura en un recaravaneo vigente/.test(aviso), aviso);
    chequear('ningún bloqueo insertó nada', insRecar(s).length === 0, JSON.stringify(insRecar(s)));

    // 6. Guardar con señal: insert con los campos de la regla
    const antes = insRecar(s).length;
    await recaravanear(win, '55555555', '88000002', { motivo: 'Perdió la tarjeta', confirma: true });
    const ins = insRecar(s).slice(antes)[0];
    chequear('guardar con señal inserta en recaravaneos', !!ins, JSON.stringify(insRecar(s).slice(antes)));
    chequear('fila con id rc_, establecimiento, vieja, nueva y fecha', !!ins && /^rc_\d+_[a-z0-9]+$/.test(ins.id) && ins.establecimiento === app.est
      && ins.id8_anterior === '55555555' && ins.id8_nueva === '88000002' && ins.fecha === '2026-12-08', JSON.stringify(ins));
    chequear('fila con motivo, snig_declarado false y anula null', !!ins && ins.motivo === 'Perdió la tarjeta' && ins.snig_declarado === false && ins.anula === null, JSON.stringify(ins));
    chequear('fila con dispositivo; usuario solo en el móvil', !!ins && !!ins.dispositivo && (esPc ? ins.usuario === null : true), JSON.stringify(ins));
    chequear('no queda nada en la cola después de enviar', (win.__est().colaRecaravaneos || []).length === 0);
    t = await buscar(win, '88000002');
    chequear('la nueva guardada se ve enseguida (cartel de caravana nueva)', /Caravana nueva desde 08\/12\/2026 \(antes 55555555\)/.test(t), t.slice(0, 200));
    // v5.1 (b): la nueva ya es de un animal activo, mismo sexo y se tilda "Es el mismo animal": guarda
    const antesMismo = insRecar(s).length;
    await recaravanear(win, '11111111', '22222222', { mismo: true });
    const insMismo = insRecar(s).slice(antesMismo);
    chequear('nueva activa, mismo sexo y tildado "mismo animal": guarda una fila', insMismo.length === 1 && insMismo[0].id8_anterior === '11111111' && insMismo[0].id8_nueva === '22222222', JSON.stringify(insMismo));

    // 7. Error 23505 = ya había llegado: cuenta como enviado y no queda en la cola
    s.modo.errorInsert = { code: '23505', message: 'duplicate key value violates unique constraint' };
    await recaravanear(win, '44444444', '88000003', { confirma: true });
    chequear('23505 cuenta como guardado (cola vacía, sin trabado)', (win.__est().colaRecaravaneos || []).length === 0 && !(win.__est().fallos || {}).recaravaneos);
    s.modo.errorInsert = null;

    // 8. Sin señal: queda en la cola y sale al volver la señal
    app.setEnLinea(false);
    await win.__sincronizar(false).catch(()=>{});
    const antesOff = insRecar(s).length;
    await recaravanear(win, '33333333', '88000004', { confirma: true });
    chequear('sin señal: queda en la cola', (win.__est().colaRecaravaneos || []).length === 1, JSON.stringify(win.__est().colaRecaravaneos));
    chequear('sin señal: no se manda nada', insRecar(s).length === antesOff);
    t = await buscar(win, '88000004');
    chequear('sin señal: la nueva de la cola se ve igual', /Caravana nueva desde 08\/12\/2026 \(antes 33333333\)/.test(t), t.slice(0, 200));
    app.setEnLinea(true);
    await win.__sincronizar(false);
    await esperar(100);
    chequear('al volver la señal sale la cola', (win.__est().colaRecaravaneos || []).length === 0 && insRecar(s).some(x => x.id8_nueva === '88000004'));

    // 9. Anular: solo en la PC, con confirmación, otra fila con `anula`
    t = await buscar(win, '99000001');
    const bAnular = doc.querySelector('[data-recar-anular="rc_pre_1"]');
    if(esPc){
      chequear('PC: la ficha ofrece "Anular recaravaneo"', !!bAnular);
      if(bAnular){
        const antesAn = insRecar(s).length;
        bAnular.dispatchEvent(new win.Event('click', { bubbles:true }));
        await esperar(160);
        const an = insRecar(s).slice(antesAn)[0];
        chequear('PC: anular inserta otra fila con anula = id anulado', !!an && an.anula === 'rc_pre_1' && an.id8_anterior === '37620042' && an.id8_nueva === '99000001', JSON.stringify(an));
        chequear('PC: anular no borra nada (la fila original sigue)', s.recaravaneos.some(r => r.id === 'rc_pre_1'));
      }
    }else{
      chequear('móvil: la ficha no ofrece "Anular"', !bAnular);
    }

    // 9b. Cadena A→B y después B→C: se guarda; A, B y C muestran el mismo animal con anteriores [A,B]
    const A = '50319677', B = '77000001', C = '77000002';
    await recaravanear(win, A, B, { confirma: true });
    chequear('cadena: A→B se guarda', insRecar(s).some(x => x.id8_anterior === A && x.id8_nueva === B));
    const antesBC = insRecar(s).length;
    aviso = await recaravanear(win, B, C, { confirma: true });
    chequear('cadena: B→C (la vieja es la nueva de A→B) se guarda', insRecar(s).length === antesBC + 1 && insRecar(s).some(x => x.id8_anterior === B && x.id8_nueva === C), aviso);
    s.filas.push(fila(C, { establecimiento: app.est, categoria:'Vaca', sexo:'HEMBRA' })); // el bastón lee C después de cargarla
    chequear('cadena: resolverCaravana de A, B y C da C', [A, B, C].every(x => win.__resolver(x) === C), [A, B, C].map(x => win.__resolver(x)).join(','));
    const ant = win.__anteriores(C).map(x => x.id8).sort().join(',');
    chequear('cadena: anterioresDe(C) da [A,B]', ant === [A, B].sort().join(','), ant);
    const tA = await buscar(win, A), tB = await buscar(win, B), tC = await buscar(win, C);
    chequear('cadena: buscar A muestra "Reemplazada por C" y anteriores', /Reemplazada por 77000002/.test(tA) && /Caravanas anteriores/.test(tA) && /77000001/.test(tA), tA.slice(0, 200));
    chequear('cadena: buscar B muestra "Reemplazada por C" y anteriores', /Reemplazada por 77000002/.test(tB) && /Caravanas anteriores/.test(tB) && /50319677/.test(tB), tB.slice(0, 200));
    chequear('cadena: buscar C muestra "Caravana nueva desde" y anteriores', /Caravana nueva desde 08\/12\/2026 \(antes 77000001\)/.test(tC) && /Caravanas anteriores/.test(tC) && /50319677/.test(tC), tC.slice(0, 200));
    // Caso (a): la vieja A ya fue reemplazada: se bloquea y manda usar B
    const antesA = insRecar(s).length;
    aviso = await recaravanear(win, A, '77000003', { confirma: true });
    chequear('bloquea (a): vieja ya reemplazada, dice usar la nueva vigente', /Esa caravana ya fue reemplazada por 77000001; usá 77000001 como caravana vieja/.test(aviso), aviso);
    chequear('bloquea (a): no inserta nada', insRecar(s).length === antesA);
    // Caso (b): la nueva ya es la vieja de un vigente
    aviso = await recaravanear(win, '55555555', A, { confirma: true });
    chequear('bloquea (b): nueva que ya es vieja de un vigente', /ya figura en un recaravaneo vigente/.test(aviso), aviso);

    // 10. Padrón sin la columna caravanas_anteriores: la búsqueda sigue andando
    const s2 = crearServidor(); s2.modo.sinColumna = true;
    const app2 = await levantar(a, s2, { enLinea: true });
    await app2.win.__sincronizar(false);
    await esperar(60);
    const t2 = await buscar(app2.win, '99000001');
    chequear('padrón sin caravanas_anteriores: la búsqueda igual muestra la ficha', /Novillito/.test(t2) && /Caravana nueva desde/.test(t2), t2.slice(0, 200));
    const lectura = await app2.win.__leerPadronCon(cols => app2.win.__clienteSupabase().from('animales_caravana').select(cols).eq('establecimiento', app2.est));
    chequear('padrón sin caravanas_anteriores: se reintenta sin la columna y la lectura sale', !lectura.error && Array.isArray(lectura.data) && lectura.data.length > 0,
      lectura.error && lectura.error.message);
    chequear('padrón sin caravanas_anteriores: se pidió primero con la columna y después sin ella',
      s2.consultas.some(c => c.cols.indexOf('caravanas_anteriores') !== -1) && s2.consultas.some(c => c.cols.indexOf('caravanas_anteriores') === -1));

    // 11. Tabla recaravaneos que no contesta: lista vacía, sin romper la búsqueda
    const s3 = crearServidor(); s3.modo.tablaRota = true;
    const app3 = await levantar(a, s3, { enLinea: true });
    await app3.win.__sincronizar(false);
    await esperar(60);
    const t3 = await buscar(app3.win, '37620042');
    chequear('tabla recaravaneos rota: la búsqueda sigue mostrando la ficha', /Novillito/.test(t3) && !/Reemplazada/.test(t3), t3.slice(0, 200));

    // 13. La confirmación de la caravana vieja no pasa a otra vieja: tildar para A, cambiar a B y guardar no guarda
    const antesC = insRecar(s).length;
    await clic(win, 'btn-recaravanear');
    doc.getElementById('recar-vieja').value = '12121212';
    doc.getElementById('recar-vieja').dispatchEvent(new win.Event('change', { bubbles:true }));
    await esperar(120);
    doc.getElementById('recar-confirma').checked = true;
    doc.getElementById('recar-vieja').value = '13131313';
    doc.getElementById('recar-vieja').dispatchEvent(new win.Event('change', { bubbles:true }));
    await esperar(120);
    chequear('cambiar la vieja destilda la confirmación', doc.getElementById('recar-confirma').checked === false);
    doc.getElementById('recar-nueva').value = '66000001';
    doc.getElementById('recar-fecha').value = '2026-12-08';
    await clic(win, 'recar-guardar');
    await esperar(160);
    chequear('vieja B sin confirmar: no guarda', insRecar(s).length === antesC, JSON.stringify(insRecar(s).slice(antesC)));
    doc.getElementById('recar-confirma').checked = true;
    await clic(win, 'recar-guardar');
    await esperar(160);
    chequear('vieja B tildada de nuevo: sí guarda', insRecar(s).length === antesC + 1);

    // 14. Animal dado de baja con recaravaneo: el banner de BAJA va primero y el cartel de reemplazo debajo
    s.filas.push(fila('61616161', { establecimiento: app.est, estado_vida:'BAJA', baja_motivo:'se fue', baja_fecha:'2025-07-31', baja_guia:'D1' }));
    await recaravanear(win, '61616161', '66000009', { confirma: true });
    const tBaja = await buscar(win, '61616161');
    const iBaja = tBaja.indexOf('YA NO ESTÁ EN EL CAMPO');
    const iCartel = tBaja.indexOf('Reemplazada por');
    chequear('baja con reemplazo: sale el banner de BAJA y el cartel de reemplazo', iBaja !== -1 && iCartel !== -1, tBaja.slice(0, 300));
    chequear('baja con reemplazo: el banner de BAJA va antes que el cartel', iBaja !== -1 && iCartel !== -1 && iBaja < iCartel, tBaja.slice(0, 300));

    // 15. Error permanente en la cola de recaravaneos (tabla que rechaza): cartel trabado y el toast no dice "guardado"
    s.modo.errorInsert = { code: '42P01', message: 'relation "recaravaneos" does not exist' };
    const aviso15 = await recaravanear(win, '44444444', '88000007', { confirma: true });
    s.modo.errorInsert = null;
    const trab = doc.getElementById('aviso-trabado');
    chequear('error permanente: el cartel de trabados dice "1 recaravaneo trabado" y el código', !!trab && /1 recaravaneo trabado/.test(trab.textContent) && /42P01/.test(trab.textContent), trab && trab.textContent);
    chequear('error permanente: el toast no dice "guardado" sin más', !/Recaravaneo guardado$/.test(doc.getElementById('toast').textContent) && !/se manda cuando haya señal/.test(doc.getElementById('toast').textContent), doc.getElementById('toast').textContent);
    chequear('error permanente: el indicador de sincronización cuenta el trabado', /⛔ 1 recaravaneo trabado/.test(doc.getElementById('estado-sync').textContent), doc.getElementById('estado-sync').textContent);
    chequear('error permanente: la fila queda en la cola (no se pierde)', (win.__est().colaRecaravaneos || []).length === 1);

    // 12. Errores de carga
    chequear('sin errores al usar el recaravaneo', app.errores.length === 0, app.errores.slice(0, 2).join(' | '));
  }
  console.log('\n' + (fallas ? fallas + ' PROBLEMA(S)' : 'todo bien'));
  process.exit(fallas ? 1 : 0);
})();
