/* 23/12/2026: Tareas en Campo y responsable (La Vuelta y María Laura; Pone Chico sin la ventana).
   Uso: node tests/probar_tareas_campo.js   (desde la raíz, después de generar) */
const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');
let fallas = 0;
const check = (n, ok, d = '') => { console.log((ok ? '  OK  ' : '  MAL ') + n + (ok ? '' : ' — ' + d)); if (!ok) fallas++; };
const espera = ms => new Promise(r => setTimeout(r, ms));

function stub(w) {
  const c = () => { const o = new Proxy({}, { get: (t, p) => p in t ? t[p] : p === 'getBounds' ? () => ({ isValid: () => true, pad() { return this; }, getCenter: () => ({ lat: -32, lng: -56 }) }) : typeof p === 'string' ? () => o : undefined }); return o; };
  const map = { setView() { return map; }, on() { return map; }, fitBounds() { return map; }, setMaxBounds() { return map; }, addLayer() { return map; }, removeLayer() { return map; }, hasLayer: () => true, invalidateSize() { return map; }, getZoom: () => 10, doubleClickZoom: { disable() {}, enable() {} } };
  w.L = { map: () => map, tileLayer: c, polygon: c, marker: c, circleMarker: c, circle: c, layerGroup: c, divIcon: () => ({}), latLng: () => ({}), latLngBounds: () => ({ isValid: () => true, pad() { return this; } }), DomEvent: { stopPropagation() {} } };
  w.JSZip = function () { return { file() {}, generateAsync: () => Promise.resolve(new w.Blob([])) }; };
}
function levantar(path, usuario) {
  const html = fs.readFileSync(path, 'utf8').replace(/<script src="https?:\/\/[^"]*"><\/script>/g, '');
  const errores = [], vc = new VirtualConsole();
  vc.on('jsdomError', e => errores.push(String(e.stack || e.message)));
  vc.on('error', (...x) => errores.push(x.join(' ')));
  const w = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://local.test/', virtualConsole: vc }).window;
  stub(w);
  w.supabase = { createClient: () => null };
  Object.defineProperty(w.navigator, 'onLine', { value: false, configurable: true });
  Object.defineProperty(w.navigator, 'webdriver', { value: true, configurable: true });
  w.alert = () => {}; w.confirm = () => true; w.prompt = () => null;
  w.HTMLElement.prototype.scrollIntoView = function () {};
  w.URL.createObjectURL = () => 'blob:prueba'; w.URL.revokeObjectURL = () => {};
  w.localStorage.setItem('potreros_nombre_usuario', usuario);
  const code = [...w.document.querySelectorAll('script')].map(x => x.textContent).filter(Boolean).join('\n');
  try {
    w.eval(code + `;window.__t={config:CONFIG,est:()=>estado,aplicar:aplicarEventoRemoto,dias:diasHastaTarea,corta:fechaCortaTarea,hoy:fechaISOHoy,limpiar:procesarLimpiezas,
      ruta:rutaFotoReporte,fotoOk:fotoRemotaValida,refrescar:refrescarTareasSiAbierta,encolar:encolarFoto,pendientes:()=>_pendientesCache,
      desconocido:eventoEsDesconocido,nombres:typeof nombresParaTareas==='function'?nombresParaTareas:null,
      ponerFoto:typeof abrirHechaCampo==='function'?(b=>{tcFotos.lista.push({blob:b,url:'blob:x'});}):null};`);
  } catch (e) { errores.push('EVAL: ' + (e.stack || e)); }
  return { w, d: w.document, t: w.__t, errores };
}
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let reloj = Date.parse('2026-11-05T12:00:00.000Z'), sec = 1;
const ts = () => new Date(reloj += 60000).toISOString();
const fila = (tipo, detalle) => { const x = ts(); return { tipo, detalle: { ts: x, ...detalle }, event_id: uid(900000 + sec++), creado_en: x, fecha_cliente: '05/11/2026', potrero: 'la_vuelta', dispositivo: 'otro' }; };
const texto = e => (e ? e.textContent : '').replace(/\s+/g, ' ').trim();

(async () => {
  for (const [nombre, c, maneja] of [['La Vuelta', 'la-vuelta', true], ['María Laura', 'maria-laura', true], ['Pone Chico', 'pone-chico', false]]) {
    console.log(`\n=== ${nombre} ===`);
    const C = levantar(`${c}-movil-campo/index.html`, 'edgardo  pachon'), P = levantar(`${c}-pc/index.html`, 'Pedro'), M = levantar(`${c}-movil/index.html`, 'Felipe');
    for (const [n, x] of [['Campo', C], ['PC', P], ['móvil', M]]) check(`${n} carga sin errores`, !x.errores.length, x.errores.join(' | '));
    if (C.errores.length || P.errores.length || M.errores.length) continue;
    const $ = id => C.d.getElementById(id), p$ = id => P.d.getElementById(id);
    check('el botón Tareas de Campo sigue a CONFIG.manejo', ($('btn-tareas').style.display !== 'none') === maneja);

    // cuenta de días: contra el día real, sin el mes de más
    const [a, m, d] = C.t.hoy().split('-').map(Number);
    const enDias = n => { const x = new Date(Date.UTC(a, m - 1, d + n)); return `${String(x.getUTCDate()).padStart(2, '0')}/${String(x.getUTCMonth() + 1).padStart(2, '0')}/${x.getUTCFullYear()}`; };
    check('los días que faltan se cuentan bien (-32, -1, 0, 1, 25, 146)', [-32, -1, 0, 1, 25, 146].every(n => C.t.dias(enDias(n)) === n && P.t.dias(enDias(n)) === n));
    check('textos del plazo', C.t.corta(enDias(-1)) === 'vencida hace 1 día' && C.t.corta(enDias(-32)) === 'vencida hace 32 días' && C.t.corta(enDias(0)) === 'hoy' && C.t.corta(enDias(1)) === 'en 1 día' && C.t.corta(enDias(25)) === 'en 25 días');
    if (!maneja) continue;

    const punto = { id: 'pt_1_1', tipo: 'agua', subtipo: 'Bebedero', nombre: 'B 12', lat: -32, lon: -56 };
    [C, P, M].forEach(x => x.t.est().puntos.push({ ...punto }));
    const base = { temaGrupo: 'Mantenimiento', tipo: 'Otra…' };
    const altas = [
      fila('tarea_creada', { ...base, id: uid(1), tema: 'Sulfato', fechaPrevista: enDias(-32), responsable: 'Edgardo Pachón' }),
      fila('tarea_creada', { ...base, id: uid(2), tema: 'De Felipe', fechaPrevista: enDias(-2), responsable: 'Felipe' }),
      fila('tarea_creada', { ...base, id: uid(3), tema: 'Suelta cerca', fechaPrevista: enDias(25) }),
      fila('tarea_creada', { ...base, id: uid(4), tema: 'Suelta lejos', fechaPrevista: enDias(146) }),
      fila('tarea_creada', { ...base, id: uid(5), tipo: 'Limpieza de bebedero', tema: 'Limpiar B 12', fechaPrevista: enDias(3), puntoId: 'pt_1_1', puntoNombre: 'B 12', responsable: 'Edgardo Pachon' }),
      fila('tarea_creada', { ...base, id: uid(6), tema: 'Se repite', fechaPrevista: enDias(5), cadaDias: 30, responsable: 'EDGARDO PACHÓN' }),
      fila('tarea_creada', { ...base, id: uid(7), tema: '<img src=x onerror=1>malo', fechaPrevista: enDias(1), responsable: '<b>Edgardo Pachon</b>' }),
    ];
    altas.forEach(r => [C, P, M].forEach(x => x.t.aplicar(JSON.parse(JSON.stringify(r)))));
    C.t.refrescar();
    check('globo rojo: cuenta solo las vencidas mías', texto(C.d.querySelector('#btn-tareas .tc-globo')) === '1', texto($('btn-tareas')));
    $('btn-tareas').click();
    let lista = texto($('tc-lista'));
    check('Mías: las propias (sin mirar tildes ni mayúsculas) y las sueltas a 30 días', $('modal-tareas-campo').style.display === 'flex' && /Mías \(3\)/.test(texto($('tc-mias'))) && lista.includes('Sulfato') && lista.includes('Suelta cerca') && !lista.includes('De Felipe') && !lista.includes('Suelta lejos'), lista);
    check('las mías van antes que las sin responsable', lista.indexOf('Sulfato') < lista.indexOf('Suelta cerca'));
    $('tc-todas').click(); lista = texto($('tc-lista'));
    check('Todas: las 7, y el texto remoto no entra como HTML', C.d.querySelectorAll('#tc-lista .tc-tarea').length === 7 && lista.includes('De Felipe') && !C.d.querySelector('#tc-lista img'));
    check('Campo no tiene editar, borrar ni crear', !C.d.querySelector('[data-tarea-editar],[data-tarea-borrar],#tarea-guardar'));

    // marcar hecha
    const abrir = id => C.d.querySelector(`[data-tc-hecha="${id}"]`).click();
    const cola = () => C.t.est().colaSync;
    abrir(uid(1));
    check('el formulario trae mi nombre y el día de hoy', $('tc-quien').value === 'edgardo  pachon' && $('tc-fecha').value === C.t.hoy() && $('tc-panel-lista').style.display === 'none');
    $('tc-quien').value = ''; $('tc-guardar').click(); await espera(5);
    check('sin nombre no guarda', !cola().some(e => e.tipo === 'tarea_hecha'));
    $('tc-quien').value = 'Edgardo'; $('tc-fecha').value = '2099-01-01'; $('tc-guardar').click(); await espera(5);
    check('con fecha futura no guarda', !cola().some(e => e.tipo === 'tarea_hecha'));
    $('tc-fecha').value = C.t.hoy(); $('tc-nota').value = 'faltó el del 14';
    C.t.ponerFoto(new C.w.Blob(['x'], { type: 'image/jpeg' }));
    $('tc-nota').value = 'faltó el del 14';
    C.t.refrescar();
    check('una sincronización no cierra el formulario ni borra lo escrito', $('tc-panel-hecha').style.display === '' && $('tc-nota').value === 'faltó el del 14');
    $('tc-guardar').click(); $('tc-guardar').click(); await espera(60);
    let hechas = cola().filter(e => e.tipo === 'tarea_hecha');
    check('manda UNA tarea_hecha con quién y nota (doble toque incluido)', hechas.length === 1 && hechas[0].detalle.id === uid(1) && hechas[0].detalle.quien === 'Edgardo' && hechas[0].detalle.nota === 'faltó el del 14' && hechas[0].detalle.usuario === 'edgardo  pachon', JSON.stringify(hechas));
    check('la foto queda en la cola, colgada de la tarea', C.t.pendientes().some(p => p.reporteId === uid(1) && p.tipoFoto === 'tarea' && p.momento === 'hecha'));
    check('sale de la lista y se apaga el globo', !texto($('tc-lista')).includes('Sulfato') && !C.d.querySelector('#btn-tareas .tc-globo'));

    // limpieza suelta: también queda en Limpiezas, después de la tarea
    abrir(uid(5)); $('tc-guardar').click(); await espera(20);
    const iH = cola().findIndex(e => e.tipo === 'tarea_hecha' && e.detalle.id === uid(5)), iL = cola().findIndex(e => e.tipo === 'limpieza_punto');
    check('una limpieza de bebedero manda tarea_hecha y después limpieza_punto', iH >= 0 && iL > iH && cola()[iL].detalle.puntoId === 'pt_1_1');
    // repetida
    abrir(uid(6)); $('tc-guardar').click(); await espera(20);
    const sig = C.t.est().tareas.find(t => t.id === uid(6) + '#1');
    check('la que se repite deja la próxima, con el mismo responsable y a 30 días', !!sig && !sig.hecha && sig.fechaPrevista === enDias(30) && sig.responsable === 'EDGARDO PACHÓN', JSON.stringify(sig));

    // la PC y la móvil reciben lo de Campo
    const deCampo = cola().map(e => ({ ...e, creado_en: ts(), dispositivo: 'campo' }));
    deCampo.forEach(r => [P, M].forEach(x => x.t.aplicar(JSON.parse(JSON.stringify(r)))));
    P.t.limpiar(); M.t.limpiar();
    const pt = id => P.t.est().tareas.find(t => t.id === id);
    check('la PC ve hecha, quién y nota', pt(uid(1)).hecha && pt(uid(1)).hechaPor === 'Edgardo' && pt(uid(1)).notaHecha === 'faltó el del 14');
    const prox = P.t.est().tareas.filter(t => t.puntoId === 'pt_1_1' && !t.hecha && !t.eliminada);
    check('la PC programa UNA próxima limpieza del bebedero', prox.length === 1 && prox[0].id.startsWith('limp-'), JSON.stringify(prox.map(t => t.id)));
    check('la próxima de la serie es una sola en PC y móvil', [P, M].every(x => x.t.est().tareas.filter(t => t.id === uid(6) + '#1' && !t.hecha).length === 1));

    // fotos que llegan
    const foto = (id, extra) => fila('tarea_foto', { id, fotoId: uid(777), path: P.t.ruta(id, uid(777)), momento: 'hecha', fecha: C.t.hoy(), ...extra });
    check('tarea_foto es un tipo conocido', !P.t.desconocido(foto(uid(1))) && !C.t.desconocido(foto(uid(1))));
    const f1 = foto(uid(1)); P.t.aplicar(f1); P.t.aplicar(f1);
    check('la foto entra una sola vez', (pt(uid(1)).fotos || []).length === 1);
    P.t.aplicar(foto(uid(2), { path: 'otro_campo/x/y.jpg' }));
    check('una foto con otra ruta se descarta', !(pt(uid(2)).fotos || []).length);
    check('la ruta de una tarea repetida no lleva #', !P.t.ruta(uid(6) + '#1', uid(777)).includes('#') && P.t.fotoOk({ id: uid(6) + '#1', fotoId: uid(777), path: P.t.ruta(uid(6) + '#1', uid(777)), momento: 'hecha' }, 'tarea'));
    check('la foto de una limpieza programada también vale', P.t.fotoOk({ id: 'limp-' + uid(8), fotoId: uid(777), path: P.t.ruta('limp-' + uid(8), uid(777)), momento: 'hecha' }, 'tarea'));

    // PC: historial, filtro y responsable
    p$('btn-tareas').click();
    p$('tarea-filtro-estado').value = 'hechas'; p$('tarea-filtro-estado').dispatchEvent(new P.w.Event('change'));
    const hist = texto(p$('tareas-lista'));
    check('la PC muestra quién la hizo, la nota y la miniatura', hist.includes('Edgardo · faltó el del 14') && !!P.d.querySelector('#tareas-lista [data-foto-tipo="tarea"]'), hist.slice(0, 300));
    p$('tarea-filtro-estado').value = 'pendientes';
    p$('tarea-filtro-responsable').value = 'felipe'; p$('tarea-filtro-responsable').dispatchEvent(new P.w.Event('change'));
    check('la PC filtra por persona', texto(p$('tareas-lista')).includes('De Felipe') && !texto(p$('tareas-lista')).includes('Suelta cerca') && p$('tarea-filtro-responsable').value === 'felipe');
    p$('tarea-filtro-responsable').value = '__ninguno__'; p$('tarea-filtro-responsable').dispatchEvent(new P.w.Event('change'));
    check('y por "Sin responsable"', texto(p$('tareas-lista')).includes('Suelta cerca') && !texto(p$('tareas-lista')).includes('De Felipe'));
    const nombres = [...p$('tarea-responsable').options].map(o => o.textContent);
    check('la lista de nombres no repite a la misma persona ni ofrece a Hermes', nombres.filter(n => /^edgardo pach/i.test(n)).length === 1 && nombres.includes('Felipe') && nombres.includes('Pedro') && !nombres.some(n => /hermes/i.test(n)), nombres.join('|'));
    P.d.querySelector(`[data-tarea-editar="${uid(3)}"]`).click();
    p$('tarea-responsable').value = 'Felipe'; p$('tarea-guardar').click();
    const ed = P.t.est().colaSync.filter(e => e.tipo === 'tarea_editada').pop();
    check('la PC pone el responsable y lo manda', pt(uid(3)).responsable === 'Felipe' && ed.detalle.responsable === 'Felipe');

    // versión vieja: edita sin la clave responsable
    const viejo = { ...base, id: uid(2), tema: 'De Felipe corregida', fechaPrevista: enDias(4) };
    P.t.aplicar(fila('tarea_editada', viejo));
    check('una edición sin la clave conserva el responsable', pt(uid(2)).tema === 'De Felipe corregida' && pt(uid(2)).responsable === 'Felipe');
    P.t.aplicar(fila('tarea_editada', { ...viejo, responsable: null }));
    check('con null se saca', pt(uid(2)).responsable === null);
    P.t.aplicar(fila('tarea_hecha', { id: uid(4), fechaHecha: enDias(0), usuario: 'Felipe' }));
    check('un tarea_hecha viejo (sin quién) toma el usuario', pt(uid(4)).hechaPor === 'Felipe');
  }
  console.log('\n' + (fallas ? `${fallas} verificación(es) fallaron` : 'Todo OK'));
  process.exit(fallas ? 1 : 0);
})();
