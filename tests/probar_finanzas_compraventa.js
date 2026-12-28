/*
 * Prueba ad-hoc: compras y ventas COMPLETAS (9/10/2026) -- formulario de la PC con los campos de las
 * hojas Compras / Ventas del Excel, catálogos de compradores / comisionistas / clientes (tabla
 * maestros_dicose), carga rápida desde el celular y "✍ Completar datos" desde la PC.
 *
 * Cubre: las fórmulas (calcCompra / calcVenta) contra valores reales de las hojas del Excel; el
 * formulario PC (obligatorios, vista previa, evento con detalle.fin, historial, transacción);
 * Pieza (dos compras vinculadas) y VCUT; altas de catálogo (misma lista en otro dispositivo,
 * duplicados, cola sin señal); la móvil sigue con el formulario rápido; completar datos desde la PC
 * llega al celular sin tocar el stock; edición precargada; y que un evento viejo o hostil no rompa nada.
 *
 * Uso: node tests/probar_finanzas_compraventa.js <la-vuelta-pc.html> <la-vuelta-movil.html> <maria-laura-pc.html> [...]
 */
const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');

let fallas = 0;
function chequear(nombre, cond, detalle){
  console.log((cond ? '  OK  ' : '  MAL ') + nombre + (cond ? '' : ' — ' + (detalle || '')));
  if(!cond) fallas++;
}
const dormir = ms => new Promise(r => setTimeout(r, ms));
// Espera a que se cumpla la condición (prueba cada 10 ms, hasta maxMs). No falla sola: si se vence el plazo,
// el chequear() de después lo marca. Reemplaza las esperas fijas, que en el runner de GitHub a veces no alcanzaban.
async function esperarHasta(cond, maxMs = 2000){
  const fin = Date.now() + maxMs;
  while(Date.now() < fin){
    try { if(cond()) return true; } catch(e){}
    await dormir(10);
  }
  try { return !!cond(); } catch(e){ return false; }
}
// sincronizar() vuelve sin hacer nada si ya hay otra en curso: primero se espera a que termine esa
async function sincronizarYa(win){
  await esperarHasta(() => !win.__sincronizando());
  await win.sincronizar();
}
const hayNuevo = (servidor, desde, tipo, n = 1) => servidor.filas.eventos_sync.slice(desde).filter(r => r.tipo === tipo).length >= n;
const cerca = (a, b, tol) => a !== null && a !== undefined && Math.abs(a - b) <= (tol || 0.005);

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

// Servidor simulado compartido: eventos_sync, stock_potreros y maestros_dicose (select / insert / upsert / delete)
function crearServidor(){
  const filas = { eventos_sync: [], stock_potreros: [], maestros_dicose: [] };
  let reloj = Date.parse('2026-10-09T12:00:00Z');
  const servidor = { filas, tablaCaida: false, violaciones: [] };
  servidor.createClient = function(){
    return { from(tabla){
      const q = {
        _filtros: [], _orden: null, _modo: 'select',
        select(){ q._modo='select'; return q; },
        insert(rows){ q._modo='insert'; q._filas = Array.isArray(rows)?rows:[rows]; return q; },
        upsert(rows, opts){ q._modo='upsert'; q._filas = Array.isArray(rows)?rows:[rows]; q._opts = opts || {}; return q; },
        delete(){ q._modo='delete'; return q; },
        eq(col,val){ q._filtros.push(r=>r[col]===val); return q; },
        gt(col,val){ q._filtros.push(r=>r[col]>val); return q; },
        not(){ return q; },
        in(col,vals){ q._filtros.push(r=>vals.includes(r[col])); return q; },
        order(col,opts){ if(!q._orden) q._orden = {col, asc: !opts || opts.ascending!==false}; return q; }, range(){ return q; }, /* Fase 3: el primer orden manda (el desempate por id se ignora) y .range() devuelve todo */
        then(res){
          filas[tabla] = filas[tabla] || [];
          // Políticas reales de Supabase (scripts/dicose/*.sql): movimientos_dicose NO admite a anon para nada y
          // maestros_dicose solo SELECT + INSERT (el upsert tiene que ser ignoreDuplicates; sin UPDATE ni DELETE)
          if(tabla === 'movimientos_dicose' || (tabla === 'maestros_dicose' && (q._modo === 'delete' || (q._modo === 'upsert' && !q._opts.ignoreDuplicates)))){
            servidor.violaciones.push(q._modo + ' ' + tabla);
            return Promise.resolve(res({data: null, error: {code: '42501', message: 'permission denied for table ' + tabla}}));
          }
          if(tabla === 'maestros_dicose' && servidor.tablaCaida) return Promise.resolve(res({data: null, error: {code: '42P01', message: 'relation does not exist'}}));
          if(q._modo==='insert'){
            let error = null;
            q._filas.forEach(f=>{
              if(f.event_id && filas[tabla].some(r=>r.event_id===f.event_id)){ error = {code:'23505', message:'duplicate key'}; return; }
              reloj += 10;
              filas[tabla].push(Object.assign({creado_en: new Date(reloj).toISOString()}, f));
            });
            return Promise.resolve(res({data:q._filas, error}));
          }
          if(q._modo==='upsert'){
            q._filas.forEach(f=>{
              const i = filas[tabla].findIndex(r=>r.tipo===f.tipo && r.nombre===f.nombre);
              if(i >= 0){ if(!q._opts.ignoreDuplicates) filas[tabla][i] = Object.assign({}, filas[tabla][i], f); return; }
              reloj += 10;
              filas[tabla].push(Object.assign({creado_en: new Date(reloj).toISOString(), activo: true}, f));
            });
            return Promise.resolve(res({data:q._filas, error:null}));
          }
          if(q._modo==='delete'){
            const antes = filas[tabla].length;
            filas[tabla] = filas[tabla].filter(r=>!q._filtros.every(f=>f(r)));
            return Promise.resolve(res({data:null, error:null, count: antes-filas[tabla].length}));
          }
          let data = filas[tabla].filter(r=>q._filtros.every(f=>f(r)));
          if(q._orden) data = data.slice().sort((a,b)=>{
            const av=a[q._orden.col], bv=b[q._orden.col];
            return (av<bv?-1:av>bv?1:0) * (q._orden.asc?1:-1);
          });
          return Promise.resolve(res({data, error:null}));
        }
      };
      return q;
    } };
  };
  return servidor;
}

async function levantar(archivo, servidor){
  const html = fs.readFileSync(archivo, 'utf-8').replace(/<script src="https?:\/\/[^"]*"><\/script>/g, '');
  const errores = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errores.push('jsdomError: ' + (e.stack || e.message)));
  vc.on('error', (...a) => errores.push('console.error: ' + a.join(' ')));
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://local.test/', virtualConsole: vc });
  const win = dom.window;
  stubLeaflet(win);
  win.supabase = { createClient: servidor.createClient };
  Object.defineProperty(win.navigator, 'onLine', { value: true, configurable: true, writable: true });
  win.alert = () => {}; win.confirm = () => true; win.prompt = () => null;
  win.URL.createObjectURL = () => 'blob:x'; win.URL.revokeObjectURL = () => {};
  win.HTMLElement.prototype.scrollIntoView = function(){};
  const codigo = Array.from(win.document.querySelectorAll('script')).map(s => s.textContent).filter(Boolean).join('\n');
  try {
    win.eval(codigo + `
      ;window.__est = function(){ return estado; };
      window.__establecimiento = function(){ return ESTABLECIMIENTO; };
      window.__potrerosGeo = function(){ return POTREROS_GEO; };
      window.__config = function(){ return CONFIG; };
      window.__sincronizando = function(){ return sincronizando; };
    `);
  } catch(e){ errores.push('ERROR AL CARGAR: ' + e.stack); }
  await dormir(60);
  win.__toasts = [];
  const toastOriginal = win.toast;
  win.toast = function(m){ win.__toasts.push(m); return toastOriginal(m); };
  return { win, errores };
}
const ultimoToast = win => win.__toasts[win.__toasts.length-1] || '';
const E = (W, id) => W.document.getElementById(id);
function poner(W, id, v, evento){
  const e = E(W, id);
  e.value = String(v);
  e.dispatchEvent(new W.Event(evento || 'input', { bubbles: true }));
}
function abrirCV(W, tipo){
  E(W, 'btn-guias').click();
  const s = E(W, 'mg-modo'); s.value = 'compraventa'; s.dispatchEvent(new W.Event('change', { bubbles: true }));
  poner(W, 'cv-tipo', tipo, 'change');
}
const MAESTROS = {
  comprador: ['Pedro', 'Silvia', 'Caro', 'Sofi', 'Feli', 'Pauli', 'Mili'].map(n => ({nombre: n, dicose: '', tipo: '', activo: true})),
  comisionista: ['Julio Xavier', 'Fabian Braga', 'Directo'].map(n => ({nombre: n, dicose: '', tipo: '', activo: true})),
  contraparte: [
    {nombre: 'Nebio Domingez', dicose: '', tipo: 'Cliente', activo: true},
    {nombre: 'Walter Lanfranco', dicose: '130718973', tipo: 'Productor', activo: true},
    {nombre: 'Frigorifico Canelones', dicose: '020000376', tipo: 'Destinatario', activo: true}
  ]
};

async function probarPC(archivoPC, archivoMovil){
  const etiqueta = archivoPC.replace('/index.html', '');
  console.log(`\n=== Compras y ventas completas (${archivoPC}) ===`);
  const servidor = crearServidor();
  // los catálogos ya están en Supabase (los sembró el script)
  MAESTROS.comprador.forEach(m => servidor.filas.maestros_dicose.push({tipo: 'comprador', nombre: m.nombre, activo: true}));
  MAESTROS.comisionista.forEach(m => servidor.filas.maestros_dicose.push({tipo: 'comisionista', nombre: m.nombre, activo: true}));
  MAESTROS.contraparte.forEach(m => servidor.filas.maestros_dicose.push({tipo: 'contraparte', nombre: m.nombre, dicose: m.dicose || null, tipo_contraparte: m.tipo, activo: true}));
  const pc = await levantar(archivoPC, servidor);
  const pc2 = await levantar(archivoPC, servidor);                 // otra PC
  const mv = archivoMovil ? await levantar(archivoMovil, servidor) : null;
  chequear(`${etiqueta}: carga sin errores`, pc.errores.length === 0 && pc2.errores.length === 0 && (!mv || mv.errores.length === 0), pc.errores.concat(pc2.errores, mv ? mv.errores : []).join(' | '));
  if(pc.errores.length) return;
  const W = pc.win, W2 = pc2.win;
  const potrero = W.__potrerosGeo()[0].nombre;
  const dueno = W.__config().duenos[0];
  const kA = c => W.claveAnimal(c, dueno);
  const aW = W.__est().potreros[potrero].animales;

  // ---- 1) las fórmulas, contra valores reales de las hojas del Excel ----
  // Compras fila 10: 6 VINV, 2210 kg brutos, destare 5 %, a U$S 1,8 por kg -> neto 2099,5; importe 3779,1
  let c = W.calcCompra({cantidad: 6, tipoPrecio: 'Kg', kilosBrutos: 2210, destare: 0.05, precio: 1.8, pctCom: 0, flete: 0});
  chequear(`${etiqueta}: calcCompra por kg (fila real de Compras): neto 2099,5 e importe 3779,1`, cerca(c.kilosNeto, 2099.5) && cerca(c.importe, 3779.1) && cerca(c.promedio, 2099.5 / 6), JSON.stringify(c));
  // Compras fila 13: 2 cabezas "Pieza" a U$S 450 -> importe 900 (no depende de los kilos)
  c = W.calcCompra({cantidad: 2, tipoPrecio: 'Pieza', kilosBrutos: 662, destare: 0.05, precio: 450, pctCom: 0, flete: 0});
  chequear(`${etiqueta}: calcCompra por pieza: importe 900`, cerca(c.importe, 900) && cerca(c.kilosNeto, 628.9), JSON.stringify(c));
  c = W.calcCompra({cantidad: 10, tipoPrecio: 'Kg', kilosBrutos: 4000, destare: 0.05, precio: 2.5, pctCom: 0.02, flete: 100});
  chequear(`${etiqueta}: calcCompra con comisión y flete: comisión 190, costo total 9790, por cabeza 979`, cerca(c.importeCom, 190) && cerca(c.costoTotal, 9790) && cerca(c.costoCab, 979) && cerca(c.costoKg, 9790 / 3800, 0.0001), JSON.stringify(c));
  // 22/10/2026: comisión del intermediario con boleta -> + IVA 22 % sobre la comisión
  c = W.calcCompra({cantidad: 10, tipoPrecio: 'Kg', kilosBrutos: 4000, destare: 0.05, precio: 2.5, pctCom: 0.02, conBoleta: true, flete: 100});
  chequear(`${etiqueta}: calcCompra con boleta: comisión 190 + IVA 41,8, costo total 9831,8`, cerca(c.importeCom, 190) && cerca(c.ivaCom, 41.8) && cerca(c.costoTotal, 9831.8), JSON.stringify(c));
  chequear(`${etiqueta}: calcCompra sin boleta: IVA de la comisión 0`, W.calcCompra({cantidad: 10, tipoPrecio: 'Kg', kilosBrutos: 4000, destare: 0.05, precio: 2.5, pctCom: 0.02, flete: 100}).ivaCom === 0);
  chequear(`${etiqueta}: calcCompra con datos incompletos devuelve null (no NaN)`, W.calcCompra({cantidad: 5, tipoPrecio: 'Kg'}).importe === null);
  // Ventas fila 4: 32 Vacas Inv, 2ª, 4,7431 $/kg, 19524,3 kg -> 92605,84
  let v = W.calcVenta({cantidad: 32, precioTipo: '2ª', precioKg: 4.74310694573302, kilosRes: 19524.3, kilosPie: 40000});
  chequear(`${etiqueta}: calcVenta 2ª (fila real de Ventas): bruto 92605,84`, cerca(v.importeBruto, 92605.84, 0.01), JSON.stringify(v));
  v = W.calcVenta({cantidad: 20, precioTipo: '2ª', precioKg: 4.56, kilosRes: 4232.2, kilosPie: 8000, imeba: 377.29, inia: 75.46, mevir: 37.73, inac: 20, mgap: 76, sepb: 40, gastos: 2.71});
  chequear(`${etiqueta}: calcVenta con descuentos: total 629,19 y neto = bruto − descuentos`, cerca(v.descuentos, 629.19) && cerca(v.neto, 4.56 * 4232.2 - 629.19, 0.01) && cerca(v.rendimiento, 4232.2 / 8000, 0.0001) && cerca(v.pesoProm, 400), JSON.stringify(v));
  v = W.calcVenta({cantidad: 8, precioTipo: '1ª', precioKg: 2.95, kilosPie: 1513});
  chequear(`${etiqueta}: calcVenta 1ª usa los kilos en pie: 2,95 × 1513 = 4463,35`, cerca(v.importeBruto, 4463.35) && v.descuentos === null, JSON.stringify(v));
  // 21/10/2026: venta 1ª con destare -> el precio va sobre los kilos neto en pie
  v = W.calcVenta({cantidad: 8, precioTipo: '1ª', precioKg: 2.95, kilosPie: 1513, destare: 0.04});
  chequear(`${etiqueta}: calcVenta 1ª con destare 4 %: neto 1452,48 kg y bruto 2,95 × 1452,48`,
    cerca(v.kilosNeto, 1452.48) && cerca(v.kilos, 1452.48) && cerca(v.importeBruto, 2.95 * 1452.48) && cerca(v.pesoProm, 1513 / 8) && cerca(v.pesoPromNeto, 1452.48 / 8), JSON.stringify(v));
  v = W.calcVenta({cantidad: 20, precioTipo: '2ª', precioKg: 4.56, kilosRes: 4232.2, kilosPie: 8000, destare: 0.05});
  chequear(`${etiqueta}: calcVenta 2ª con destare: el importe sigue sobre la res y el rendimiento es res / neto en pie`,
    cerca(v.importeBruto, 4.56 * 4232.2, 0.01) && cerca(v.kilosNeto, 7600) && cerca(v.rendimiento, 4232.2 / 7600, 0.0001), JSON.stringify(v));
  v = W.calcVenta({cantidad: 10, precioTipo: '1ª', precioKg: 2, kilosPie: 2000, destare: 0.05, imeba: 20, pctCom: 0.03, conBoleta: true});
  chequear(`${etiqueta}: calcVenta con comisión 3 % y boleta: comisión 114 + IVA 25,08 y el neto los descuenta`,
    cerca(v.importeBruto, 3800) && cerca(v.importeCom, 114) && cerca(v.ivaCom, 25.08) && cerca(v.neto, 3800 - 20 - 114 - 25.08), JSON.stringify(v));
  v = W.calcVenta({cantidad: 10, precioTipo: '1ª', precioKg: 2, kilosPie: 2000, destare: 0.05, pctCom: 0.03});
  chequear(`${etiqueta}: calcVenta con comisión sin boleta: sin IVA`, cerca(v.importeCom, 114) && v.ivaCom === 0 && cerca(v.neto, 3800 - 114), JSON.stringify(v));
  chequear(`${etiqueta}: códigos del Excel: Vacas→VACA, Vacas de invernada→VINV, VCUT, Pieza, Terneros→TERNERO; ventas: Vacas Inv`,
    W.catExcelCompra('Vacas') === 'VACA' && W.catExcelCompra('Vacas de invernada') === 'VINV' && W.catExcelCompra('Vacas', 'vcut') === 'VCUT'
    && W.catExcelCompra('Vacas', 'pieza') === 'Pieza' && W.catExcelCompra('Terneros') === 'TERNERO' && W.catExcelVenta('Vacas de invernada') === 'Vacas Inv' && W.catExcelVenta('Terneras') === 'Terneros/as');

  // ---- 2) los catálogos llegan al sincronizar y alimentan las listas ----
  E(W, 'btn-guias').click();                       // al abrir Movimientos DICOSE (PC) se traen los catálogos al día
  await esperarHasta(() => W.maestrosDe('comprador').length === 7 && W.maestrosDe('comisionista').length === 3 && W.maestrosDe('contraparte').length === 3);
  chequear(`${etiqueta}: la PC bajó los catálogos de Supabase (7 compradores, 3 comisionistas, 3 contrapartes)`,
    W.maestrosDe('comprador').length === 7 && W.maestrosDe('comisionista').length === 3 && W.maestrosDe('contraparte').length === 3,
    JSON.stringify(Object.fromEntries(Object.entries(W.__est().maestros).map(([k, x]) => [k, x.length]))));
  abrirCV(W, 'Compra');
  const opts = id => Array.from(E(W, id).options).map(o => o.value);
  chequear(`${etiqueta}: la lista de compradores muestra los del Excel y "Agregar nuevo"`, opts('cv-comprador').includes('Sofi') && opts('cv-comprador').includes('__nuevo__'));
  chequear(`${etiqueta}: el origen solo ofrece clientes y productores (no destinatarios) y el destino los destinatarios`,
    opts('cv-origen').includes('Walter Lanfranco') && !opts('cv-origen').includes('Frigorifico Canelones') && opts('cv-destino').includes('Frigorifico Canelones'));
  chequear(`${etiqueta}: "Directo" queda por defecto como comisionista`, E(W, 'cv-comisionista').value === 'Directo');
  chequear(`${etiqueta}: en la PC se ve el formulario completo y se oculta el rápido`, E(W, 'cv-pc').style.display === 'block' && E(W, 'cv-simple').style.display === 'none' && E(W, 'cv-compra-pc').style.display === 'block');

  // ---- 3) compra completa por kg, con comisión y flete ----
  aW[kA('Vacas')] = 0;
  const totalAntes = W.totalPotrero(potrero), evAntes = servidor.filas.eventos_sync.length, trAntes = (W.__est().transacciones || []).length;
  poner(W, 'cv-potrero', potrero, 'change'); poner(W, 'cv-cat', 'Vacas', 'change'); poner(W, 'cv-dueno', dueno, 'change');
  poner(W, 'cv-cant', 10); poner(W, 'cv-fecha', W.fechaISOHoy(), 'change'); poner(W, 'cv-guia', 'k100001');
  poner(W, 'cv-origen', 'Walter Lanfranco', 'change');
  chequear(`${etiqueta}: al elegir el origen se ve su DICOSE`, /130718973/.test(E(W, 'cv-origen-dicose').textContent), E(W, 'cv-origen-dicose').textContent);
  poner(W, 'cv-comprador', 'Pedro', 'change');
  poner(W, 'cv-kbrutos', 4000); poner(W, 'cv-destare', 5); poner(W, 'cv-pcompra', 2.5); poner(W, 'cv-comisionista', 'Fabian Braga', 'change'); poner(W, 'cv-pcom', 2); poner(W, 'cv-flete', 100); poner(W, 'cv-pago', 'Pendiente', 'change'); poner(W, 'cv-km', 120);
  chequear(`${etiqueta}: la vista previa calcula como el Excel (neto 3.800, costo total 9.790)`,
    /3\.800/.test(E(W, 'cv-resumen-compra').textContent) && /9\.790/.test(E(W, 'cv-resumen-compra').textContent), E(W, 'cv-resumen-compra').textContent);
  chequear(`${etiqueta}: el peso neto de la compra se ve como campo debajo del destare (3.800 kg)`, /^3\.800 kg$/.test(E(W, 'cv-kneto').value) && E(W, 'cv-kneto').readOnly, E(W, 'cv-kneto').value);
  E(W, 'cv-guardar').click();
  await esperarHasta(() => hayNuevo(servidor, evAntes, 'compra'));
  chequear(`${etiqueta}: la compra suma 10 vacas al potrero`, aW[kA('Vacas')] === 10 && W.totalPotrero(potrero) === totalAntes + 10, String(aW[kA('Vacas')]));
  const evCompra = servidor.filas.eventos_sync.slice(evAntes).find(r => r.tipo === 'compra');
  const fin = evCompra && evCompra.detalle.fin;
  chequear(`${etiqueta}: el evento trae el detalle completo (fin) con kilos, destare, importe, comisión, flete, pago y km`,
    !!fin && fin.op === 'compra' && fin.catExcel === 'VACA' && fin.comprador === 'Pedro' && fin.origen === 'Walter Lanfranco' && fin.tipoPrecio === 'Kg'
    && cerca(fin.kilosBrutos, 4000) && cerca(fin.destare, 0.05) && cerca(fin.kilosNeto, 3800) && cerca(fin.precio, 2.5) && cerca(fin.importe, 9500)
    && cerca(fin.pctCom, 0.02) && cerca(fin.importeCom, 190) && fin.comisionista === 'Fabian Braga' && cerca(fin.flete, 100) && fin.pagado === false && fin.km === 120 && cerca(fin.costoTotal, 9790),
    JSON.stringify(fin));
  chequear(`${etiqueta}: el evento mantiene los campos de siempre (contraparte = origen, guía en mayúscula, precio por cabeza = importe / cantidad)`,
    evCompra.detalle.contraparte === 'Walter Lanfranco' && evCompra.detalle.guia === 'K100001' && cerca(evCompra.detalle.precio, 950) && evCompra.detalle.cantidad === 10, JSON.stringify(evCompra.detalle));
  const hCompra = W.__est().potreros[potrero].historial[0];
  chequear(`${etiqueta}: el historial muestra el resumen con kilos e importe`, /3\.800/.test(hCompra.detalle) && /9\.500/.test(hCompra.detalle) && hCompra.extra.fin && hCompra.extra.fin.importe === 9500, hCompra.detalle);
  chequear(`${etiqueta}: la transacción (reporte económico) usa el importe real y guarda el detalle`,
    (W.__est().transacciones || []).length === trAntes + 1 && cerca(W.__est().transacciones[0].total, 9500) && W.__est().transacciones[0].fin.importeCom === 190);
  chequear(`${etiqueta}: el formulario limpia los kilos y el precio para la próxima`, E(W, 'cv-kbrutos').value === '' && E(W, 'cv-pcompra').value === '' && E(W, 'cv-guia').value === '');

  // ---- 4) obligatorios ----
  const evSin = servidor.filas.eventos_sync.length;
  poner(W, 'cv-kbrutos', 1000); E(W, 'cv-guardar').click();
  chequear(`${etiqueta}: sin precio / origen NO registra y dice qué falta`, servidor.filas.eventos_sync.length === evSin && /Faltan datos de la compra/.test(ultimoToast(W)) && /Precio/.test(ultimoToast(W)), ultimoToast(W));
  poner(W, 'cv-kbrutos', '');

  // ---- 5) compra por pieza y VCUT ----
  poner(W, 'cv-cant', 2); poner(W, 'cv-tprecio', 'Pieza', 'change'); poner(W, 'cv-origen', 'Nebio Domingez', 'change'); poner(W, 'cv-kbrutos', 662); poner(W, 'cv-pcompra', 450);
  chequear(`${etiqueta}: el rótulo del precio cambia a "por pieza"`, /pieza/i.test(E(W, 'cv-label-pcompra').textContent));
  poner(W, 'cv-variante', 'vcut', 'change');
  const evVc = servidor.filas.eventos_sync.length;
  E(W, 'cv-guardar').click();
  await esperarHasta(() => hayNuevo(servidor, evVc, 'compra'));
  const evVcut = servidor.filas.eventos_sync.filter(r => r.tipo === 'compra').pop();
  chequear(`${etiqueta}: por pieza el importe es precio × cabezas (900) y la vaca de última cría lleva el código VCUT`,
    cerca(evVcut.detalle.fin.importe, 900) && evVcut.detalle.fin.catExcel === 'VCUT' && evVcut.detalle.fin.variante === 'vcut' && evVcut.detalle.categoria === 'Vacas', JSON.stringify(evVcut.detalle.fin));

  // ---- 6) Pieza = vaca con cría al pie: dos compras vinculadas ----
  const kT = W.claveAnimal('Terneros', dueno), tern0 = aW[kT] || 0, vacas0 = aW[kA('Vacas')];
  poner(W, 'cv-cant', 3); poner(W, 'cv-tprecio', 'Pieza', 'change'); poner(W, 'cv-origen', 'Nebio Domingez', 'change'); poner(W, 'cv-kbrutos', 1500); poner(W, 'cv-pcompra', 700);
  poner(W, 'cv-variante', 'pieza', 'change'); poner(W, 'cv-guia', 'p200002');
  const evP = servidor.filas.eventos_sync.length;
  E(W, 'cv-guardar').click();
  await esperarHasta(() => hayNuevo(servidor, evP, 'compra', 2));
  const evsPieza = servidor.filas.eventos_sync.slice(evP).filter(r => r.tipo === 'compra');
  chequear(`${etiqueta}: Pieza suma 3 vacas Y 3 terneros al stock`, aW[kA('Vacas')] === vacas0 + 3 && (aW[kT] || 0) === tern0 + 3, `${aW[kA('Vacas')]} / ${aW[kT]}`);
  chequear(`${etiqueta}: …como DOS eventos vinculados (misma guía y mismo pieza.id): la vaca con el detalle y la cría sin importe`,
    evsPieza.length === 2 && evsPieza[0].detalle.fin.pieza.rol === 'vaca' && evsPieza[1].detalle.fin.pieza.rol === 'cria' && evsPieza[0].detalle.fin.pieza.id === evsPieza[1].detalle.fin.pieza.id
    && evsPieza[1].detalle.categoria === 'Terneros' && evsPieza[1].detalle.guia === 'P200002' && evsPieza[0].detalle.fin.catExcel === 'Pieza' && cerca(evsPieza[0].detalle.fin.importe, 2100) && evsPieza[1].detalle.fin.importe === undefined,
    JSON.stringify(evsPieza.map(e => e.detalle.fin)));
  chequear(`${etiqueta}: la cría de una Pieza no figura como "faltan datos" en la lista`, !W.movimientosConGuia().find(r => r.guia === 'P200002' && r.faltanDatos));

  // ---- 7) venta completa con descuentos ----
  abrirCV(W, 'Venta');
  chequear(`${etiqueta}: en una venta se ve el bloque de venta y se oculta el de compra`, E(W, 'cv-venta-pc').style.display === 'block' && E(W, 'cv-compra-pc').style.display === 'none');
  const kVI = W.claveAnimal('Vacas de invernada', dueno); aW[kVI] = 30;
  poner(W, 'cv-potrero', potrero, 'change'); poner(W, 'cv-cat', 'Vacas de invernada', 'change'); poner(W, 'cv-dueno', dueno, 'change'); poner(W, 'cv-cant', 20);
  poner(W, 'cv-fecha', W.fechaISOHoy(), 'change'); poner(W, 'cv-guia', 'm300003');
  poner(W, 'cv-destino', 'Frigorifico Canelones', 'change');
  chequear(`${etiqueta}: al elegir el destino se ve su DICOSE`, /020000376/.test(E(W, 'cv-destino-dicose').textContent));
  poner(W, 'cv-ptipo', '2ª', 'change'); poner(W, 'cv-pkg', 4.56); poner(W, 'cv-kpie', 8000); poner(W, 'cv-kres', 4232.2); poner(W, 'cv-plazo', 30);
  poner(W, 'cv-imeba', 377.29); poner(W, 'cv-inia', 75.46); poner(W, 'cv-mevir', 37.73); poner(W, 'cv-inac', 20); poner(W, 'cv-mgap', 76); poner(W, 'cv-sepb', 40); poner(W, 'cv-gastos', 2.71);
  chequear(`${etiqueta}: la vista previa de la venta muestra bruto, descuentos, neto y rendimiento`, /19\.298|19\.297/.test(E(W, 'cv-resumen-venta').textContent) && /52,9|52,8|52,9/.test(E(W, 'cv-resumen-venta').textContent), E(W, 'cv-resumen-venta').textContent);
  const evV = servidor.filas.eventos_sync.length;
  E(W, 'cv-guardar').click();
  await esperarHasta(() => hayNuevo(servidor, evV, 'venta'));
  const evVenta = servidor.filas.eventos_sync.slice(evV).find(r => r.tipo === 'venta');
  const fv = evVenta && evVenta.detalle.fin;
  chequear(`${etiqueta}: la venta resta 20 vacas de invernada`, aW[kVI] === 10, String(aW[kVI]));
  chequear(`${etiqueta}: el evento de venta trae precio tipo, $/kg, kilos, descuentos, neto y destino`,
    !!fv && fv.op === 'venta' && fv.catExcel === 'Vacas Inv' && fv.precioTipo === '2ª' && cerca(fv.precioKg, 4.56) && cerca(fv.kilosRes, 4232.2) && cerca(fv.importeBruto, 19298.83, 0.01)
    && cerca(fv.descuentos, 629.19) && cerca(fv.neto, 19298.83 - 629.19, 0.01) && fv.destino === 'Frigorifico Canelones' && fv.plazo === 30 && evVenta.detalle.contraparte === 'Frigorifico Canelones', JSON.stringify(fv));
  const sinKilos = servidor.filas.eventos_sync.length;
  poner(W, 'cv-cant', 1); poner(W, 'cv-pkg', 4); poner(W, 'cv-kres', '');
  E(W, 'cv-guardar').click();
  chequear(`${etiqueta}: una venta 2ª sin kilos de la res NO registra`, servidor.filas.eventos_sync.length === sinKilos && /Kilos 2ª/.test(ultimoToast(W)), ultimoToast(W));
  // venta 1ª (en pie) con destare: el precio va sobre los kilos neto
  abrirCV(W, 'Venta');
  chequear(`${etiqueta}: la venta tiene destare (vacío, "4 a 7") y peso neto`, E(W, 'cv-destare-v').value === '' && E(W, 'cv-destare-v').placeholder === '4 a 7' && !!E(W, 'cv-kneto-v'));
  poner(W, 'cv-potrero', potrero, 'change'); poner(W, 'cv-cat', 'Vacas de invernada', 'change'); poner(W, 'cv-dueno', dueno, 'change'); poner(W, 'cv-cant', 5);
  poner(W, 'cv-fecha', W.fechaISOHoy(), 'change'); poner(W, 'cv-destino', 'Frigorifico Canelones', 'change');
  poner(W, 'cv-ptipo', '1ª', 'change'); poner(W, 'cv-pkg', 2); poner(W, 'cv-kpie', 2000);
  const sinDestare = servidor.filas.eventos_sync.length;
  E(W, 'cv-guardar').click();
  chequear(`${etiqueta}: una venta 1ª sin destare NO registra y lo pide`, servidor.filas.eventos_sync.length === sinDestare && /Destare/.test(ultimoToast(W)), ultimoToast(W));
  poner(W, 'cv-destare-v', 9);
  chequear(`${etiqueta}: un destare fuera de 4–7 % se avisa en la vista previa`, /lo habitual es entre 4 y 7/.test(E(W, 'cv-resumen-venta').textContent), E(W, 'cv-resumen-venta').textContent);
  poner(W, 'cv-destare-v', 5);
  chequear(`${etiqueta}: con 5 % no hay aviso`, !/lo habitual/.test(E(W, 'cv-resumen-venta').textContent));
  chequear(`${etiqueta}: la venta muestra el peso neto en pie (2.000 − 5 % = 1.900 kg) y el bruto sobre el neto (3.800)`,
    E(W, 'cv-kneto-v').value === '1.900 kg' && /1\.900/.test(E(W, 'cv-resumen-venta').textContent) && /3\.800/.test(E(W, 'cv-resumen-venta').textContent), E(W, 'cv-kneto-v').value + ' | ' + E(W, 'cv-resumen-venta').textContent);
  const evV1 = servidor.filas.eventos_sync.length;
  E(W, 'cv-guardar').click();
  await esperarHasta(() => hayNuevo(servidor, evV1, 'venta'));
  const fv1 = (servidor.filas.eventos_sync.slice(evV1).find(r => r.tipo === 'venta') || {detalle: {}}).detalle.fin;
  chequear(`${etiqueta}: el evento de venta 1ª trae destare, kilos neto e importe sobre el neto`,
    !!fv1 && cerca(fv1.kilosPie, 2000) && cerca(fv1.destare, 0.05) && cerca(fv1.kilosNeto, 1900) && cerca(fv1.kilos, 1900) && cerca(fv1.importeBruto, 3800) && cerca(fv1.pesoPromNeto, 380), JSON.stringify(fv1));
  chequear(`${etiqueta}: al terminar la venta se borran los kilos y el peso neto (el destare queda para la próxima, como en la compra)`, E(W, 'cv-destare-v').value === '5' && E(W, 'cv-kneto-v').value === '' && E(W, 'cv-kpie').value === '', E(W, 'cv-destare-v').value + '|' + E(W, 'cv-kneto-v').value);
  abrirCV(W, 'Venta');
  chequear(`${etiqueta}: al abrir de nuevo el formulario el destare de la venta queda vacío`, E(W, 'cv-destare-v').value === '');

  // ---- 7b) comisión del intermediario en la venta (22/10/2026): 0 a 4 %, + IVA 22 % con boleta, se descuenta del neto ----
  chequear(`${etiqueta}: la venta tiene intermediario (Directo por defecto), % comisión 0 y boleta sin marcar`,
    E(W, 'cv-comisionista-v').value === 'Directo' && E(W, 'cv-pcom-v').value === '0' && E(W, 'cv-boleta-v').checked === false);
  aW[kVI] = 10;
  poner(W, 'cv-potrero', potrero, 'change'); poner(W, 'cv-cat', 'Vacas de invernada', 'change'); poner(W, 'cv-dueno', dueno, 'change'); poner(W, 'cv-cant', 4);
  poner(W, 'cv-fecha', W.fechaISOHoy(), 'change'); poner(W, 'cv-destino', 'Frigorifico Canelones', 'change');
  poner(W, 'cv-ptipo', '1ª', 'change'); poner(W, 'cv-pkg', 2); poner(W, 'cv-kpie', 2000); poner(W, 'cv-destare-v', 5);
  poner(W, 'cv-comisionista-v', 'Fabian Braga', 'change'); poner(W, 'cv-pcom-v', 6);
  chequear(`${etiqueta}: una comisión fuera de 0–4 % se avisa en la vista previa`, /lo habitual es entre 0 y 4/.test(E(W, 'cv-resumen-venta').textContent), E(W, 'cv-resumen-venta').textContent);
  poner(W, 'cv-pcom-v', 3); E(W, 'cv-boleta-v').checked = true; E(W, 'cv-boleta-v').dispatchEvent(new W.Event('change', { bubbles: true }));
  chequear(`${etiqueta}: la vista previa muestra la comisión con su IVA y el neto descontado (3.800 − 114 − 25,08 = 3.660,92)`,
    !/lo habitual es entre 0 y 4/.test(E(W, 'cv-resumen-venta').textContent) && /114/.test(E(W, 'cv-resumen-venta').textContent) && /IVA USD 25,08/.test(E(W, 'cv-resumen-venta').textContent) && /3\.660,92/.test(E(W, 'cv-resumen-venta').textContent),
    E(W, 'cv-resumen-venta').textContent);
  const evCom = servidor.filas.eventos_sync.length;
  E(W, 'cv-guardar').click();
  await esperarHasta(() => hayNuevo(servidor, evCom, 'venta'));
  const fCom = (servidor.filas.eventos_sync.slice(evCom).find(r => r.tipo === 'venta') || {detalle: {}}).detalle.fin;
  chequear(`${etiqueta}: el evento de venta trae intermediario, % comisión, comisión, boleta e IVA, y el neto descontado`,
    !!fCom && fCom.comisionista === 'Fabian Braga' && cerca(fCom.pctCom, 0.03) && cerca(fCom.importeCom, 114) && fCom.conBoleta === true && cerca(fCom.ivaCom, 25.08) && cerca(fCom.neto, 3660.92),
    JSON.stringify(fCom));
  W.cargarFinEnCV(fCom);
  chequear(`${etiqueta}: editar esa venta trae de vuelta el intermediario, el % y la boleta`,
    E(W, 'cv-comisionista-v').value === 'Fabian Braga' && E(W, 'cv-pcom-v').value === '3' && E(W, 'cv-boleta-v').checked === true);

  // ---- 7c) compra con boleta del intermediario ----
  abrirCV(W, 'Compra');
  poner(W, 'cv-potrero', potrero, 'change'); poner(W, 'cv-cat', 'Toros', 'change'); poner(W, 'cv-dueno', dueno, 'change'); poner(W, 'cv-cant', 10);
  poner(W, 'cv-fecha', W.fechaISOHoy(), 'change'); poner(W, 'cv-origen', 'Walter Lanfranco', 'change'); poner(W, 'cv-comprador', 'Pedro', 'change');
  poner(W, 'cv-kbrutos', 4000); poner(W, 'cv-destare', 5); poner(W, 'cv-pcompra', 2.5); poner(W, 'cv-pcom', 2); poner(W, 'cv-flete', 100);
  E(W, 'cv-boleta').checked = true; E(W, 'cv-boleta').dispatchEvent(new W.Event('change', { bubbles: true }));
  chequear(`${etiqueta}: la vista previa de la compra suma el IVA de la comisión al costo (9.831,8)`, /IVA USD 41,8/.test(E(W, 'cv-resumen-compra').textContent) && /9\.831,8/.test(E(W, 'cv-resumen-compra').textContent), E(W, 'cv-resumen-compra').textContent);
  const evBol = servidor.filas.eventos_sync.length;
  E(W, 'cv-guardar').click();
  await esperarHasta(() => hayNuevo(servidor, evBol, 'compra'));
  const fBol = (servidor.filas.eventos_sync.slice(evBol).find(r => r.tipo === 'compra') || {detalle: {}}).detalle.fin;
  chequear(`${etiqueta}: el evento de compra trae boleta e IVA de la comisión`, !!fBol && fBol.conBoleta === true && cerca(fBol.ivaCom, 41.8) && cerca(fBol.costoTotal, 9831.8), JSON.stringify(fBol));

  // ---- 7d) carga rápida: arriba de todo y con varias categorías (22/10/2026) ----
  abrirCV(W, 'Compra');
  const orden = Array.from(E(W, 'compraventa-seccion').querySelectorAll('#cv-tipo, #cv-rapido, #cv-potrero, #cv-cat')).map(e => e.id).join(',');
  chequear(`${etiqueta}: el tilde de carga rápida está justo después de la operación, antes del potrero y la categoría`, orden === 'cv-tipo,cv-rapido,cv-potrero,cv-cat', orden);
  E(W, 'cv-rapido').checked = true; E(W, 'cv-rapido').dispatchEvent(new W.Event('change', { bubbles: true }));
  chequear(`${etiqueta}: en carga rápida se ve el botón para agregar otra categoría`, E(W, 'cv-simple').style.display !== 'none' && E(W, 'cv-agregar-linea-rapido').style.display !== 'none');
  const kTo = W.claveAnimal('Terneros', dueno), kTa = W.claveAnimal('Terneras', dueno);
  const to0 = aW[kTo] || 0, ta0 = aW[kTa] || 0;
  poner(W, 'cv-potrero', potrero, 'change'); poner(W, 'cv-cat', 'Terneros', 'change'); poner(W, 'cv-dueno', dueno, 'change'); poner(W, 'cv-cant', 18);
  poner(W, 'cv-fecha', W.fechaISOHoy(), 'change'); poner(W, 'cv-precio', 250); poner(W, 'cv-contraparte', 'Nebio Domingez'); poner(W, 'cv-guia', 'q700007');
  E(W, 'cv-agregar-linea-rapido').click();
  const lr = E(W, 'cv-extra-rapido').querySelector('.cv-linea');
  chequear(`${etiqueta}: la línea rápida pide solo categoría, cantidad y precio por cabeza`, !!lr && !!lr.querySelector('.cvl-cat') && !!lr.querySelector('.cvl-cant') && !!lr.querySelector('.cvl-precio') && !lr.querySelector('.cvl-kb') && !lr.querySelector('.cvl-pkg'));
  const ponerL = (cls, v, ev) => { const e = lr.querySelector(cls); e.value = String(v); e.dispatchEvent(new W.Event(ev || 'input', { bubbles: true })); };
  ponerL('.cvl-cat', 'Terneras', 'change'); ponerL('.cvl-cant', 32);
  const evR = servidor.filas.eventos_sync.length;
  E(W, 'cv-guardar').click();
  await esperarHasta(() => hayNuevo(servidor, evR, 'compra', 2));
  const evsR = servidor.filas.eventos_sync.slice(evR).filter(r => r.tipo === 'compra');
  chequear(`${etiqueta}: la carga rápida con 2 categorías registra 2 compras con la misma guía y contraparte, sin detalle`,
    evsR.length === 2 && evsR.every(e => e.detalle.guia === 'Q700007' && e.detalle.contraparte === 'Nebio Domingez' && e.detalle.fin == null)
    && evsR.some(e => e.detalle.categoria === 'Terneros' && e.detalle.cantidad === 18 && cerca(e.detalle.precio, 250)) && evsR.some(e => e.detalle.categoria === 'Terneras' && e.detalle.cantidad === 32 && e.detalle.precio == null),
    JSON.stringify(evsR.map(e => e.detalle)));
  chequear(`${etiqueta}: …y suma 18 Terneros y 32 Terneras al stock`, (aW[kTo] || 0) === to0 + 18 && (aW[kTa] || 0) === ta0 + 32, `${aW[kTo]} / ${aW[kTa]}`);
  chequear(`${etiqueta}: después de registrar, la línea extra se borra`, E(W, 'cv-extra-rapido').querySelectorAll('.cv-linea').length === 0);
  chequear(`${etiqueta}: las dos figuran "faltan datos" para completar con ✍`, W.movimientosConGuia().filter(r => r.guia === 'Q700007' && r.faltanDatos).length === 2);
  // venta rápida que pide más de lo que hay en una categoría: no registra ninguna
  poner(W, 'cv-tipo', 'Venta', 'change');
  E(W, 'cv-rapido').checked = true; E(W, 'cv-rapido').dispatchEvent(new W.Event('change', { bubbles: true }));
  poner(W, 'cv-potrero', potrero, 'change'); poner(W, 'cv-cat', 'Terneros', 'change'); poner(W, 'cv-dueno', dueno, 'change'); poner(W, 'cv-cant', 1);
  poner(W, 'cv-fecha', W.fechaISOHoy(), 'change');
  E(W, 'cv-agregar-linea-rapido').click();
  const lv = E(W, 'cv-extra-rapido').querySelector('.cv-linea');
  lv.querySelector('.cvl-cat').value = 'Terneras'; lv.querySelector('.cvl-cant').value = String((aW[kTa] || 0) + 1);
  const evNo = servidor.filas.eventos_sync.length, toAntes = aW[kTo];
  E(W, 'cv-guardar').click();
  await dormir(50);
  chequear(`${etiqueta}: una venta rápida que pide más de lo que hay no registra ninguna categoría`, servidor.filas.eventos_sync.length === evNo && aW[kTo] === toAntes && /Solo hay/.test(ultimoToast(W)), ultimoToast(W));
  E(W, 'cv-rapido').checked = false; E(W, 'cv-rapido').dispatchEvent(new W.Event('change', { bubbles: true }));
  chequear(`${etiqueta}: al destildar la carga rápida se borran sus líneas`, E(W, 'cv-extra-rapido').querySelectorAll('.cv-linea').length === 0);

  // ---- 8) altas de catálogo desde la PC ----
  abrirCV(W, 'Compra');
  poner(W, 'cv-comisionista', '__nuevo__', 'change');
  chequear(`${etiqueta}: "➕ Agregar nuevo…" abre el alta (comisionista: solo pide el nombre)`, E(W, 'cv-nuevo').style.display === 'block' && E(W, 'cv-nuevo-tcontra-fila').style.display === 'none');
  poner(W, 'cv-nuevo-nombre', 'Caio Nuevo'); E(W, 'cv-nuevo-ok').click();
  await esperarHasta(() => servidor.filas.maestros_dicose.some(r => r.tipo === 'comisionista' && r.nombre === 'Caio Nuevo') && (W.__est().colaMaestros || []).length === 0);
  chequear(`${etiqueta}: el nuevo comisionista queda elegido en la lista`, E(W, 'cv-comisionista').value === 'Caio Nuevo' && E(W, 'cv-nuevo').style.display === 'none');
  chequear(`${etiqueta}: …y se guardó en Supabase (maestros_dicose)`, servidor.filas.maestros_dicose.some(r => r.tipo === 'comisionista' && r.nombre === 'Caio Nuevo') && (W.__est().colaMaestros || []).length === 0);
  poner(W, 'cv-origen', '__nuevo__', 'change');
  chequear(`${etiqueta}: el alta de una contraparte pide tipo y DICOSE`, E(W, 'cv-nuevo-tcontra-fila').style.display !== 'none' && E(W, 'cv-nuevo-dicose-fila').style.display !== 'none');
  poner(W, 'cv-nuevo-nombre', 'Productor Nuevo SA'); poner(W, 'cv-nuevo-tcontra', 'Productor', 'change'); poner(W, 'cv-nuevo-dicose', 'FF0999999'); E(W, 'cv-nuevo-ok').click();
  await esperarHasta(() => servidor.filas.maestros_dicose.some(r => r.nombre === 'Productor Nuevo SA'));
  const rc = servidor.filas.maestros_dicose.find(r => r.nombre === 'Productor Nuevo SA');
  chequear(`${etiqueta}: la contraparte nueva se sube con su tipo y DICOSE y aparece elegida con su DICOSE`,
    !!rc && rc.tipo === 'contraparte' && rc.tipo_contraparte === 'Productor' && rc.dicose === 'FF0999999' && E(W, 'cv-origen').value === 'Productor Nuevo SA' && /FF0999999/.test(E(W, 'cv-origen-dicose').textContent));
  poner(W, 'cv-comprador', '__nuevo__', 'change'); poner(W, 'cv-nuevo-nombre', 'pedro'); E(W, 'cv-nuevo-ok').click();
  chequear(`${etiqueta}: un nombre repetido (sin importar mayúsculas) se rechaza`, /ya está en la lista/.test(ultimoToast(W)) && E(W, 'cv-nuevo').style.display === 'block', ultimoToast(W));
  E(W, 'cv-nuevo-cancelar').click();
  chequear(`${etiqueta}: cancelar el alta deja la lista como estaba`, E(W, 'cv-nuevo').style.display === 'none' && E(W, 'cv-comprador').value === '');
  E(W2, 'btn-guias').click();
  await esperarHasta(() => W2.maestroExiste('comisionista', 'Caio Nuevo') && W2.maestroExiste('contraparte', 'Productor Nuevo SA'));
  chequear(`${etiqueta}: otra PC ve los catálogos nuevos al abrir Movimientos DICOSE`, W2.maestroExiste('comisionista', 'Caio Nuevo') && W2.maestroExiste('contraparte', 'Productor Nuevo SA'));
  // sin señal: el alta queda en la cola y se sube al volver
  W.navigator.onLine = false;
  abrirCV(W, 'Compra'); poner(W, 'cv-comprador', '__nuevo__', 'change'); poner(W, 'cv-nuevo-nombre', 'Comprador Offline'); E(W, 'cv-nuevo-ok').click();
  chequear(`${etiqueta}: sin señal el comprador nuevo se usa igual y queda en cola`, W.maestroExiste('comprador', 'Comprador Offline') && (W.__est().colaMaestros || []).length === 1 && !servidor.filas.maestros_dicose.some(r => r.nombre === 'Comprador Offline'));
  W.navigator.onLine = true;
  await sincronizarYa(W);
  chequear(`${etiqueta}: al volver la señal se sube y la cola queda vacía`, servidor.filas.maestros_dicose.some(r => r.nombre === 'Comprador Offline') && (W.__est().colaMaestros || []).length === 0);
  // tabla todavía no creada: la app sigue andando con lo que tiene
  servidor.tablaCaida = true;
  const antesCat = W.maestrosDe('comprador').length;
  E(W, 'btn-guias').click();
  await dormir(100);
  chequear(`${etiqueta}: si la tabla de catálogos no existe todavía, no rompe ni borra la lista local`, W.maestrosDe('comprador').length === antesCat && pc.errores.length === 0);
  servidor.tablaCaida = false;
  chequear(`${etiqueta}: la app solo hace con la clave pública lo que permiten las políticas (nunca toca movimientos_dicose, no actualiza ni borra catálogos)`, servidor.violaciones.length === 0, servidor.violaciones.join(', '));

  // ---- 9) edición precargada con todo el detalle ----
  W.confirm = () => true;
  const hEd = W.__est().potreros[potrero].historial.find(h => h.tipo === 'compra' && h.extra && h.extra.guia === 'K100001');
  W.editarHistorial(hEd.id);
  chequear(`${etiqueta}: editar la compra completa abre el formulario con kilos, destare, precio, comisión, flete, pago y km`,
    E(W, 'modal-guias').style.display === 'flex' && E(W, 'cv-origen').value === 'Walter Lanfranco' && E(W, 'cv-comprador').value === 'Pedro' && E(W, 'cv-kbrutos').value === '4000'
    && E(W, 'cv-destare').value === '5' && E(W, 'cv-pcompra').value === '2.5' && E(W, 'cv-comisionista').value === 'Fabian Braga' && E(W, 'cv-pcom').value === '2'
    && E(W, 'cv-flete').value === '100' && E(W, 'cv-pago').value === 'Pendiente' && E(W, 'cv-km').value === '120' && E(W, 'cv-guia').value === 'K100001',
    ['cv-origen', 'cv-comprador', 'cv-kbrutos', 'cv-destare', 'cv-pcompra', 'cv-comisionista', 'cv-pcom', 'cv-flete', 'cv-pago', 'cv-km', 'cv-guia'].map(i => E(W, i).value).join('|'));
  const evEd = servidor.filas.eventos_sync.length;
  E(W, 'cv-guardar').click();
  await esperarHasta(() => servidor.filas.eventos_sync.slice(evEd).some(r => r.tipo === 'compra' && r.detalle.guia === 'K100001'));
  chequear(`${etiqueta}: guardar sin cambios deja el mismo stock y el mismo importe`, aW[kA('Vacas')] === vacas0 + 3 && W.__est().potreros[potrero].historial.find(h => h.tipo === 'compra' && !h.eliminado && h.extra && h.extra.guia === 'K100001').extra.fin.importe === 9500);

  // ---- 10) carga rápida desde el celular -> "Completar datos" en la PC ----
  if(mv){
    const M = mv.win;
    chequear(`${etiqueta}: la móvil NO tiene el formulario completo (sigue el rápido)`, !E(M, 'cv-pc') && !E(M, 'cv-variante'));
    const pM = M.__potrerosGeo()[0].nombre, kM = M.claveAnimal('Terneros', dueno);
    E(M, 'btn-guias').click();
    poner(M, 'cv-tipo', 'Compra', 'change'); poner(M, 'cv-potrero', pM, 'change'); poner(M, 'cv-cat', 'Terneros', 'change'); poner(M, 'cv-dueno', dueno, 'change');
    poner(M, 'cv-cant', 12); poner(M, 'cv-fecha', M.fechaISOHoy(), 'change'); poner(M, 'cv-precio', 300); poner(M, 'cv-contraparte', 'Nebio Domingez'); poner(M, 'cv-guia', 'r400004');
    await sincronizarYa(M);                                    // primero se pone al día: la sincronización del arranque (a los 1,5 s) podía caer entre leer el stock y registrar
    const stM0 = M.__est().potreros[pM].animales[kM] || 0;
    const evM0 = servidor.filas.eventos_sync.length;
    E(M, 'cv-guardar').click();
    await esperarHasta(() => servidor.filas.eventos_sync.slice(evM0).some(r => r.tipo === 'compra' && r.detalle.guia === 'R400004'));
    const evM = servidor.filas.eventos_sync.filter(r => r.tipo === 'compra').pop();
    chequear(`${etiqueta}: la carga rápida del celular sigue siendo la de siempre (sin detalle completo)`, evM.detalle.guia === 'R400004' && cerca(evM.detalle.precio, 300) && evM.detalle.fin === undefined && (M.__est().potreros[pM].animales[kM] || 0) === stM0 + 12);
    await sincronizarYa(W);
    const fila = W.movimientosConGuia().find(r => r.guia === 'R400004');
    chequear(`${etiqueta}: en la PC esa compra figura "faltan datos" y tiene el botón ✍`, !!fila && fila.faltanDatos === true);
    await sincronizarYa(M);                                    // el celular ya trae todo lo anterior (p. ej. los 3 terneros de la Pieza)
    const stM1 = M.__est().potreros[pM].animales[kM] || 0;
    E(W, 'btn-guias').click();
    const btnCompletar = E(W, 'mg-lista').querySelector(`[data-mg-id="${fila.id}"] [data-mg-completar]`);
    chequear(`${etiqueta}: la lista de la PC muestra "⚠ faltan datos" y ✍`, !!btnCompletar && /faltan datos/.test(E(W, 'mg-lista').textContent));
    E(W, 'mg-filtro-faltan').checked = true; E(W, 'mg-filtro-faltan').dispatchEvent(new W.Event('change', { bubbles: true }));
    chequear(`${etiqueta}: el filtro "solo las que faltan completar" funciona`, E(W, 'mg-lista').querySelectorAll('[data-mg-id]').length >= 1 && !/K100001/.test(E(W, 'mg-lista').textContent));
    E(W, 'mg-filtro-faltan').checked = false; E(W, 'mg-filtro-faltan').dispatchEvent(new W.Event('change', { bubbles: true }));
    E(W, 'mg-lista').querySelector(`[data-mg-id="${fila.id}"] [data-mg-completar]`).click();     // (la lista se volvió a dibujar al filtrar: se busca de nuevo el botón)
    chequear(`${etiqueta}: ✍ abre el formulario con los datos de la carga rápida (precio por cabeza pasa a "por pieza") y bloquea cantidad/categoría`,
      E(W, 'modal-guias').style.display === 'flex' && E(W, 'cv-cant').value === '12' && E(W, 'cv-cant').disabled && E(W, 'cv-origen').value === 'Nebio Domingez'
      && E(W, 'cv-tprecio').value === 'Pieza' && E(W, 'cv-pcompra').value === '300' && E(W, 'cv-guardar').textContent === 'Guardar datos completos',
      ['cv-cant','cv-origen','cv-tprecio','cv-pcompra','cv-rapido'].map(i => i + '=' + (i === 'cv-rapido' ? E(W, i).checked : E(W, i).value) + (E(W, i).disabled ? '(dis)' : '')).join(' ') + ' | ' + E(W, 'cv-guardar').textContent + ' | modal=' + E(W, 'modal-guias').style.display);
    chequear(`${etiqueta}: ✍ avisa qué hacer y lleva la vista al formulario (que está arriba de la lista)`, /Guardar datos completos/.test(ultimoToast(W)) && E(W, 'modal-guias').querySelector('.modal-box').scrollTop === 0, ultimoToast(W));
    const stP0 = W.__est().potreros[pM].animales[kM] || 0, evC = servidor.filas.eventos_sync.length;
    poner(W, 'cv-tprecio', 'Kg', 'change'); poner(W, 'cv-kbrutos', 2400); poner(W, 'cv-destare', 4); poner(W, 'cv-pcompra', 1.6); poner(W, 'cv-comprador', 'Pedro', 'change'); poner(W, 'cv-flete', 50);
    E(W, 'cv-guardar').click();
    await esperarHasta(() => hayNuevo(servidor, evC, 'correccion'));
    const evCorr = servidor.filas.eventos_sync.slice(evC).find(r => r.tipo === 'correccion');
    chequear(`${etiqueta}: completar emite una corrección 'completar_datos' (no una compra nueva) con el detalle`,
      servidor.filas.eventos_sync.slice(evC).filter(r => r.tipo === 'compra').length === 0 && !!evCorr && evCorr.detalle.accion === 'completar_datos' && evCorr.detalle.tipoOriginal === 'compra'
      && evCorr.detalle.fin.catExcel === 'TERNERO' && cerca(evCorr.detalle.fin.kilosNeto, 2304) && cerca(evCorr.detalle.fin.importe, 3686.4, 0.01) && cerca(evCorr.detalle.precio, 3686.4 / 12, 0.001), JSON.stringify(evCorr && evCorr.detalle));
    chequear(`${etiqueta}: …y NO toca el stock`, (W.__est().potreros[pM].animales[kM] || 0) === stP0);
    chequear(`${etiqueta}: la lista ya no marca esa compra como "faltan datos"`, !W.movimientosConGuia().find(r => r.guia === 'R400004').faltanDatos);
    chequear(`${etiqueta}: la transacción de la PC se actualizó con el importe real`, cerca((W.__est().transacciones || []).find(t => t.guia === 'R400004').total, 3686.4, 0.01));
    chequear(`${etiqueta}: el formulario vuelve al modo normal`, !E(W, 'cv-cant').disabled && E(W, 'cv-guardar').textContent === 'Registrar');
    await sincronizarYa(M);
    const hM = M.__est().potreros[pM].historial.find(h => h.tipo === 'compra' && h.extra && h.extra.guia === 'R400004');
    chequear(`${etiqueta}: el celular recibe el detalle completo (su propio renglón se completa) sin cambiar el stock`,
      !!hM.extra.fin && cerca(hM.extra.fin.importe, 3686.4, 0.01) && (M.__est().potreros[pM].animales[kM] || 0) === stM1 && /2\.304/.test(hM.detalle), hM.detalle + " | stock " + (M.__est().potreros[pM].animales[kM] || 0) + " vs " + stM1);
    chequear(`${etiqueta}: …y su transacción también`, cerca((M.__est().transacciones || []).find(t => t.guia === 'R400004').total, 3686.4, 0.01));
    await sincronizarYa(W2);
    const h2 = W2.__est().potreros[pM].historial.find(h => h.tipo === 'compra' && h.origDatos && h.origDatos.guia === 'R400004');
    chequear(`${etiqueta}: otra PC también queda con el detalle completo`, !!h2 && !!h2.origDatos.fin && cerca(h2.origDatos.fin.importe, 3686.4, 0.01));
  }

  // ---- 10b) varias categorías en una misma compra / venta (una guía con 40 Terneros + 15 Vacas) ----
  {
    const ev0 = servidor.filas.eventos_sync.length;
    const nuevos = tipo => servidor.filas.eventos_sync.slice(ev0).filter(r => r.tipo === tipo);
    const aT0 = aW[kA('Terneros')] || 0, aV0 = aW[kA('Vacas')] || 0;
    abrirCV(W, 'Compra');
    poner(W, 'cv-potrero', potrero, 'change'); poner(W, 'cv-cat', 'Terneros', 'change'); poner(W, 'cv-dueno', dueno, 'change'); poner(W, 'cv-cant', 40);
    poner(W, 'cv-fecha', W.fechaISOHoy(), 'change'); poner(W, 'cv-guia', 'm500005'); poner(W, 'cv-origen', 'Walter Lanfranco', 'change'); poner(W, 'cv-comprador', 'Pedro', 'change');
    poner(W, 'cv-kbrutos', 8000); poner(W, 'cv-destare', 5); poner(W, 'cv-pcompra', 1.6); poner(W, 'cv-pcom', 2); poner(W, 'cv-flete', 300);
    chequear(etiqueta + ': hay un botón para agregar otra categoría de la guía', !!E(W, 'cv-agregar-linea-compra') && E(W, 'cv-agregar-linea-compra').style.display !== 'none');
    E(W, 'cv-agregar-linea-compra').click();
    const l2 = E(W, 'cv-extra-compra').querySelector('.cv-linea');
    chequear(etiqueta + ': agrega una línea "Categoría 2" con sus propios kilos y precio', !!l2 && /Categoría 2/.test(l2.textContent) && !!l2.querySelector('.cvl-kb') && !!l2.querySelector('.cvl-pr'));
    const ponerL = (cls, v, ev) => { const e = l2.querySelector(cls); e.value = String(v); e.dispatchEvent(new W.Event(ev || 'input', { bubbles: true })); };
    ponerL('.cvl-cat', 'Vacas', 'change');
    chequear(etiqueta + ': en la línea extra, Vacas ofrece VCUT / Pieza', l2.querySelector('.cvl-var-fila').style.display !== 'none');
    ponerL('.cvl-var', 'vcut', 'change'); ponerL('.cvl-cant', 15); ponerL('.cvl-kb', 6000); ponerL('.cvl-dest', 5);
    // falta el precio de la categoría 2: no registra NADA
    E(W, 'cv-guardar').click();
    await dormir(60);
    chequear(etiqueta + ': si a una categoría le falta el precio avisa cuál y no registra ninguna', /Precio \(categoría 2\)/.test(ultimoToast(W)) && nuevos('compra').length === 0, ultimoToast(W));
    ponerL('.cvl-pr', 2);
    const res = E(W, 'cv-resumen-compra').textContent;
    // línea 1: neto 7.600 -> 12.160 + 243,2 + flete 218,18 = 12.621,38; línea 2: neto 5.700 -> 11.400 + 228 + flete 81,82 = 11.709,82; total 24.331,20
    chequear(etiqueta + ': la vista previa suma las dos categorías (55 cabezas, costo total 24.331)', /55 cabezas/.test(res) && /24\.331/.test(res), res);
    E(W, 'cv-guardar').click();
    await esperarHasta(() => nuevos('compra').length >= 2);
    const cs = nuevos('compra');
    chequear(etiqueta + ': registra DOS compras con la misma guía, una por categoría', cs.length === 2 && cs.every(r => r.detalle.guia === 'M500005') && cs[0].detalle.categoria === 'Terneros' && cs[1].detalle.categoria === 'Vacas' && cs[0].detalle.cantidad === 40 && cs[1].detalle.cantidad === 15, JSON.stringify(cs.map(r => r.detalle.categoria + r.detalle.cantidad)));
    chequear(etiqueta + ': cada una trae sus kilos e importe (importe 12.160 y 11.400, VCUT en la segunda)', cs.length === 2 && cerca(cs[0].detalle.fin.importe, 12160) && cerca(cs[1].detalle.fin.importe, 11400) && cs[1].detalle.fin.catExcel === 'VCUT' && cs[0].detalle.fin.catExcel === 'TERNERO');
    chequear(etiqueta + ': el flete de 300 se reparte por cabezas (218,18 + 81,82) y la suma da exacto', cs.length === 2 && cerca(cs[0].detalle.fin.flete, 218.18) && cerca(cs[1].detalle.fin.flete, 81.82) && cerca(cs[0].detalle.fin.flete + cs[1].detalle.fin.flete, 300, 0.001));
    chequear(etiqueta + ': el costo total de cada una incluye su parte del flete', cs.length === 2 && cerca(cs[0].detalle.fin.costoTotal, 12621.38, 0.01) && cerca(cs[1].detalle.fin.costoTotal, 11709.82, 0.01));
    chequear(etiqueta + ': el stock sube 40 Terneros y 15 Vacas', (aW[kA('Terneros')] || 0) === aT0 + 40 && (aW[kA('Vacas')] || 0) === aV0 + 15);
    chequear(etiqueta + ': el formulario queda limpio, sin líneas extra', E(W, 'cv-extra-compra').children.length === 0 && E(W, 'cv-guia').value === '' && E(W, 'cv-kbrutos').value === '');
    // ---- venta con dos categorías: los descuentos se reparten por importe bruto ----
    const evV = servidor.filas.eventos_sync.length;
    abrirCV(W, 'Venta');
    poner(W, 'cv-potrero', potrero, 'change'); poner(W, 'cv-cat', 'Terneros', 'change'); poner(W, 'cv-dueno', dueno, 'change'); poner(W, 'cv-cant', 10);
    poner(W, 'cv-fecha', W.fechaISOHoy(), 'change'); poner(W, 'cv-guia', 'n600006'); poner(W, 'cv-destino', 'Frigorifico Canelones', 'change');
    poner(W, 'cv-ptipo', '1ª', 'change'); poner(W, 'cv-pkg', 1.9); poner(W, 'cv-kpie', 4500); poner(W, 'cv-destare-v', 0); poner(W, 'cv-plazo', 30); poner(W, 'cv-imeba', 100);
    E(W, 'cv-agregar-linea-venta').click();
    const v2 = E(W, 'cv-extra-venta').querySelector('.cv-linea');
    const ponerV = (cls, v, ev) => { const e = v2.querySelector(cls); e.value = String(v); e.dispatchEvent(new W.Event(ev || 'input', { bubbles: true })); };
    ponerV('.cvl-cat', 'Vacas', 'change'); ponerV('.cvl-cant', 9999); ponerV('.cvl-ptipo', '2ª', 'change'); ponerV('.cvl-pkg', 4.5); ponerV('.cvl-kres', 1200);
    E(W, 'cv-guardar').click();
    await dormir(60);
    chequear(etiqueta + ': si una categoría pide más de lo que hay, avisa y no vende ninguna', /Solo hay/.test(ultimoToast(W)) && servidor.filas.eventos_sync.slice(evV).filter(r => r.tipo === 'venta').length === 0 && (aW[kA('Terneros')] || 0) === aT0 + 40, ultimoToast(W));
    ponerV('.cvl-cant', 5);
    E(W, 'cv-guardar').click();
    await esperarHasta(() => hayNuevo(servidor, evV, 'venta', 2));
    const vs = servidor.filas.eventos_sync.slice(evV).filter(r => r.tipo === 'venta');
    chequear(etiqueta + ': registra DOS ventas con la misma guía y el destino', vs.length === 2 && vs.every(r => r.detalle.guia === 'N600006' && r.detalle.contraparte === 'Frigorifico Canelones'));
    // bruto 1: 1,9 x 4.500 = 8.550; bruto 2: 4,5 x 1.200 = 5.400; IMEBA 100 en proporción: 61,29 + 38,71
    chequear(etiqueta + ': el importe bruto de cada una sale de su precio y sus kilos (8.550 y 5.400)', vs.length === 2 && cerca(vs[0].detalle.fin.importeBruto, 8550) && cerca(vs[1].detalle.fin.importeBruto, 5400));
    chequear(etiqueta + ': el IMEBA se reparte en proporción al bruto (61,29 + 38,71) y el neto de la primera lo descuenta', vs.length === 2 && cerca(vs[0].detalle.fin.imeba, 61.29) && cerca(vs[1].detalle.fin.imeba, 38.71) && cerca(vs[0].detalle.fin.imeba + vs[1].detalle.fin.imeba, 100, 0.001) && cerca(vs[0].detalle.fin.neto, 8488.71, 0.01));
    chequear(etiqueta + ': el stock baja 10 Terneros y 5 Vacas', (aW[kA('Terneros')] || 0) === aT0 + 30 && (aW[kA('Vacas')] || 0) === aV0 + 10);
    // cambiar de operación descarta las categorías extra
    abrirCV(W, 'Compra'); E(W, 'cv-agregar-linea-compra').click();
    poner(W, 'cv-tipo', 'Venta', 'change');
    chequear(etiqueta + ': al cambiar de operación se descartan las categorías extra', E(W, 'cv-extra-compra').children.length === 0 && E(W, 'cv-extra-venta').children.length === 0);
  }

  // ---- 10c) con precio por pieza los kilos brutos son opcionales ----
  {
    const ev0 = servidor.filas.eventos_sync.length;
    const nuevos = () => servidor.filas.eventos_sync.slice(ev0).filter(r => r.tipo === 'compra');
    const aT0 = aW[kA('Terneros')] || 0;
    abrirCV(W, 'Compra');
    poner(W, 'cv-potrero', potrero, 'change'); poner(W, 'cv-cat', 'Terneros', 'change'); poner(W, 'cv-dueno', dueno, 'change'); poner(W, 'cv-cant', 8);
    poner(W, 'cv-fecha', W.fechaISOHoy(), 'change'); poner(W, 'cv-guia', 'p700007'); poner(W, 'cv-origen', 'Walter Lanfranco', 'change'); poner(W, 'cv-comprador', 'Pedro', 'change');
    poner(W, 'cv-tprecio', 'Kg', 'change'); poner(W, 'cv-pcompra', 450);
    chequear(etiqueta + ': con precio por kg los kilos brutos siguen siendo obligatorios', (E(W, 'cv-guardar').click(), /Kilos brutos/.test(ultimoToast(W)) && nuevos().length === 0), ultimoToast(W));
    poner(W, 'cv-tprecio', 'Pieza', 'change');
    chequear(etiqueta + ': con precio por pieza el rótulo avisa que los kilos son opcionales', /opcional/.test(E(W, 'cv-label-kbrutos').textContent), E(W, 'cv-label-kbrutos').textContent);
    chequear(etiqueta + ': …y la vista previa calcula el importe sin kilos (8 x 450 = 3.600)', /3\.600/.test(E(W, 'cv-resumen-compra').textContent), E(W, 'cv-resumen-compra').textContent);
    E(W, 'cv-guardar').click();
    await esperarHasta(() => nuevos().length >= 1);
    const p1 = nuevos();
    chequear(etiqueta + ': registra la compra sin kilos: importe 3.600, kilos vacíos y el stock sube 8', p1.length === 1 && p1[0].detalle.fin.kilosBrutos === null && p1[0].detalle.fin.kilosNeto === null && cerca(p1[0].detalle.fin.importe, 3600) && p1[0].detalle.fin.tipoPrecio === 'Pieza' && (aW[kA('Terneros')] || 0) === aT0 + 8, JSON.stringify(p1[0] && p1[0].detalle.fin));
    chequear(etiqueta + ': el historial no muestra "— kg neto"', !/— kg/.test(W.__est().potreros[potrero].historial[0].detalle) && /3\.600/.test(W.__est().potreros[potrero].historial[0].detalle), W.__est().potreros[potrero].historial[0].detalle);
    // varias categorías: la segunda por pieza y sin kilos
    const ev1 = servidor.filas.eventos_sync.length;
    abrirCV(W, 'Compra');
    poner(W, 'cv-potrero', potrero, 'change'); poner(W, 'cv-cat', 'Terneros', 'change'); poner(W, 'cv-dueno', dueno, 'change'); poner(W, 'cv-cant', 10);
    poner(W, 'cv-fecha', W.fechaISOHoy(), 'change'); poner(W, 'cv-guia', 'p700008'); poner(W, 'cv-origen', 'Walter Lanfranco', 'change'); poner(W, 'cv-comprador', 'Pedro', 'change');
    poner(W, 'cv-kbrutos', 2000); poner(W, 'cv-pcompra', 1.7);
    E(W, 'cv-agregar-linea-compra').click();
    const lp = E(W, 'cv-extra-compra').querySelector('.cv-linea');
    const ponerP = (cls, v, ev) => { const e = lp.querySelector(cls); e.value = String(v); e.dispatchEvent(new W.Event(ev || 'input', { bubbles: true })); };
    ponerP('.cvl-cat', 'Vacas', 'change'); ponerP('.cvl-cant', 3); ponerP('.cvl-tp', 'Pieza', 'change'); ponerP('.cvl-pr', 500);
    chequear(etiqueta + ': en la línea extra el rótulo también avisa que los kilos son opcionales', /opcional/.test(lp.querySelector('.cvl-lbl-kb').textContent), lp.querySelector('.cvl-lbl-kb').textContent);
    E(W, 'cv-guardar').click();
    await esperarHasta(() => hayNuevo(servidor, ev1, 'compra', 2));
    const p2 = servidor.filas.eventos_sync.slice(ev1).filter(r => r.tipo === 'compra');
    chequear(etiqueta + ': registra las dos (una por kg con kilos, otra por pieza sin kilos)', p2.length === 2 && cerca(p2[0].detalle.fin.importe, 2000 * 0.95 * 1.7, 0.01) && p2[1].detalle.fin.kilosBrutos === null && cerca(p2[1].detalle.fin.importe, 1500), JSON.stringify(p2.map(r => r.detalle.fin && r.detalle.fin.importe)));
  }

  // ---- 11) retrocompatibilidad y datos hostiles ----
  const pX = potrero, kX = W2.claveAnimal('Toros', dueno), antesX = W2.__est().potreros[pX].animales[kX] || 0;
  W2.aplicarEventoRemoto({event_id: 'e-viejo', creado_en: '2026-10-09T13:00:00Z', tipo: 'compra', potrero: pX, dispositivo: 'viejo',
    detalle: {categoria: 'Toros', dueno, cantidad: 2, precio: 800, contraparte: 'Fulano', guia: 'S500005', obs: null}, fecha_cliente: '09/10/2026'}, new Set());
  chequear(`${etiqueta}: un evento viejo (sin fin) se aplica igual y figura "faltan datos"`, (W2.__est().potreros[pX].animales[kX] || 0) === antesX + 2 && W2.movimientosConGuia().find(r => r.guia === 'S500005').faltanDatos === true);
  W2.aplicarEventoRemoto({event_id: 'e-malo', creado_en: '2026-10-09T13:01:00Z', tipo: 'compra', potrero: pX, dispositivo: 'otro',
    detalle: {categoria: 'Toros', dueno, cantidad: 2, precio: 800, contraparte: 'X', guia: 'S500006', fin: {op: 'compra', importe: 'mucho', kilosNeto: 1e99}}, fecha_cliente: '09/10/2026'}, new Set());
  chequear(`${etiqueta}: un evento con números inválidos dentro de fin se descarta entero`, (W2.__est().potreros[pX].animales[kX] || 0) === antesX + 2 && !W2.__est().potreros[pX].historial.some(h => h.origDatos && h.origDatos.guia === 'S500006'));
  W2.aplicarEventoRemoto({event_id: 'e-xss', creado_en: '2026-10-09T13:02:00Z', tipo: 'compra', potrero: pX, dispositivo: 'otro',
    detalle: {categoria: 'Toros', dueno, cantidad: 1, precio: 100, contraparte: '<img src=x onerror=alert(1)>', guia: 'S500007', fin: {op: 'compra', origen: '<script>x</script>', importe: 100, comprador: 'Pedro'}}, fecha_cliente: '09/10/2026'}, new Set());
  const hx = W2.__est().potreros[pX].historial.find(h => h.origDatos && h.origDatos.guia === 'S500007');
  chequear(`${etiqueta}: el texto hostil dentro de fin llega sin < ni >`, !!hx && !/[<>]/.test(JSON.stringify(hx.origDatos)) && !/[<>]/.test(hx.detalle), hx && hx.detalle);

  // ---- Venta con lotes: formulario, eventos y recepción en otros equipos ----
  const vacas = kA('Vacas'), toros = kA('Toros');
  aW[vacas] = 60; aW[toros] = 20;
  const destinoLotes = 'Frigorífico de Prueba';
  const abrirVentaLotes = (cant, guia) => {
    abrirCV(W, 'Venta');
    poner(W, 'cv-potrero', potrero, 'change'); poner(W, 'cv-cat', 'Vacas', 'change'); poner(W, 'cv-dueno', dueno, 'change');
    poner(W, 'cv-cant', cant); poner(W, 'cv-guia', guia);
    E(W, 'cv-destino').add(new W.Option(destinoLotes, destinoLotes));
    poner(W, 'cv-destino', destinoLotes, 'change');
  };
  const zona = E(W, 'cv-lotes');
  const accion = (z, a) => z.querySelector(`[data-lotes-accion="${a}"]`).click();
  const lote = (z, i, campo) => z.querySelectorAll('tbody tr')[i].querySelector(`[data-lote-campo="${campo}"]`);
  const ponerCampo = (el, valor, evento = 'input') => {
    el.value = valor;
    el.dispatchEvent(new W.Event(evento, {bubbles: true}));
  };
  const cargarLote = (z, i, cant, kilosPie, kilosRes, precioKg) => {
    for(const [campo, valor] of Object.entries({cant, kilosPie, kilosRes, precioKg})) ponerCampo(lote(z, i, campo), valor);
  };
  const nuevosDesde = i => servidor.filas.eventos_sync.slice(i);
  const guardar = () => E(W, 'cv-guardar').click();
  const lotes0 = servidor.filas.eventos_sync.length;
  abrirVentaLotes(10, 'L200029');                              // a propósito, distinta del total: los lotes la corrigen
  poner(W, 'cv-ptipo', '2ª', 'change'); poner(W, 'cv-pkg', 5.1); poner(W, 'cv-kpie', 2000); poner(W, 'cv-kres', 1000.1);
  accion(zona, 'dividir');
  chequear(etiqueta + ': dividir en 2ª conserva el total en pie fuera del primer lote',
    ['cant', 'kilosPie', 'kilosRes', 'precioKg'].map(k => lote(zona, 0, k).value).join('|') === '10||1000.1|5.1' &&
    E(W, 'cv-kpie').value === '2000' && !E(W, 'cv-kpie').disabled);
  accion(zona, 'agregar');
  cargarLote(zona, 0, 10, 2000, 1000.1, 5.1);
  cargarLote(zona, 1, 18, 3700, 1800.03, 5.2);
  cargarLote(zona, 2, 1, 200, 100.002, 4);
  const inputPrecio = lote(zona, 2, 'precioKg');
  inputPrecio.focus();
  ponerCampo(inputPrecio, 4);
  chequear(etiqueta + ': el cálculo en vivo conserva el foco y actualiza el importe', W.document.activeElement === inputPrecio &&
    zona.querySelectorAll('.cvl-importe')[2].textContent === '400,01');
  const cantDe = z => z === zona ? E(W, 'cv-cant') : z.closest('.cv-linea').querySelector('.cvl-cant');
  const rotuloCant = z => cantDe(z).closest('.form-row').querySelector('label').textContent;
  chequear(etiqueta + ': la cantidad se suma sola con los lotes y no se escribe a mano', cantDe(zona).value === '29' && cantDe(zona).readOnly &&
    /se suma sola/.test(rotuloCant(zona)) && zona.querySelector('.cvl-control').textContent === '✔ 29 cabezas', cantDe(zona).value + ' ' + zona.querySelector('.cvl-control').textContent);
  accion(zona, 'agregar'); ponerCampo(lote(zona, 3, 'cant'), 6);
  const conCuatro = cantDe(zona).value;
  zona.querySelectorAll('[data-lotes-accion="quitar-fila"]')[3].click();
  chequear(etiqueta + ': agregar o quitar un lote corrige la cantidad', conCuatro === '35' && cantDe(zona).value === '29');
  E(W, 'cv-agregar-linea-venta').click();
  const extra = E(W, 'cv-extra-venta').querySelector('.cv-linea');
  for(const [cls, v] of Object.entries({cat: 'Toros', cant: 1, ptipo: '2ª'}))
    ponerCampo(extra.querySelector('.cvl-' + cls), v, 'change');
  const extraLotes = extra.querySelector('.cv-lotes');
  accion(extraLotes, 'dividir');
  cargarLote(extraLotes, 0, 4, 800, 400, 5);
  cargarLote(extraLotes, 1, 5, 1000, 500, 5);
  chequear(etiqueta + ': la cantidad también se suma sola en las otras categorías', cantDe(extraLotes).value === '9' && cantDe(extraLotes).readOnly && cantDe(zona).value === '29');
  poner(W, 'cv-imeba', 193.61); poner(W, 'cv-pcom-v', 2);
  for(const [campo, malo, bien, aviso] of [
    ['cant', '', 18, /cantidad entera/], ['precioKg', '', 5.2, /precio/],
    ['kilosRes', '', 1800.03, /kilos de res/], ['kilosPie', '', 3700, /todos los lotes/]
  ]){
    ponerCampo(lote(zona, 1, campo), malo);
    guardar();
    chequear(etiqueta + ': lote inválido conserva el formulario y no registra (' + campo + ')',
      /Vacas/.test(ultimoToast(W)) && aviso.test(ultimoToast(W)) &&
      aW[vacas] === 60 && aW[toros] === 20 && !nuevosDesde(lotes0).length &&
      zona.querySelectorAll('tbody tr').length === 3, ultimoToast(W));
    ponerCampo(lote(zona, 1, campo), bien);
  }
  const vistaLotes = E(W, 'cv-resumen-venta').textContent;
  chequear(etiqueta + ': vista previa con los lotes de ambas categorías y el total de la guía',
    (vistaLotes.match(/ Lote:/g) || []).length === 5 && !/lotes:/.test(vistaLotes) &&
    /1\.3 Lote: 1 cabeza · 100 kg pagados · USD 4,00\/kg · importe USD 400,01/.test(vistaLotes) &&
    /2\.1 Lote: 4 cabezas · 400 kg pagados · USD 5,00\/kg · importe USD 2\.000,00/.test(vistaLotes) &&
    /peso promedio en pie: 203,4 kg\/cab · rendimiento: 49,2 %/.test(vistaLotes) &&
    /peso promedio en pie: 200 kg\/cab · rendimiento: 50 %/.test(vistaLotes) && /38 cabezas/.test(vistaLotes), vistaLotes);
  guardar();
  await esperarHasta(() => hayNuevo(servidor, lotes0, 'venta', 2));
  const ventasLotes = nuevosDesde(lotes0).filter(e => e.tipo === 'venta');
  const [ventaLotes, ventaExtra] = ventasLotes;
  const fL = ventaLotes?.detalle.fin, fExtra = ventaExtra?.detalle.fin;
  chequear(etiqueta + ': dos eventos para 38 cabezas, con sumas, promedio ponderado y redondeo por lote',
    ventasLotes.length === 2 && aW[vacas] === 31 && aW[toros] === 11 && fL?.lotes.length === 3 &&
    fL.kilosPie === 5900 && fL.kilosRes === 2900.132 && fL.kilos === 2900.132 && fL.kilosNeto === 5900 &&
    fL.importe === 14860.68 && fL.importeBruto === 14860.68 &&
    fL.lotes.map(l => l.importe).join('|') === '5100.51|9360.16|400.01' &&
    cerca(fL.precioKg, 14860.68 / 2900.132) && cerca(fL.rendimiento, 2900.132 / 5900) && cerca(fL.pesoProm, 5900 / 29), JSON.stringify(fL));
  chequear(etiqueta + ': los descuentos y la comisión se calculan sobre el bruto por categoría',
    fL?.imeba === 148.61 && fExtra?.imeba === 45 && fExtra.importeBruto === 4500 &&
    cerca(fL.neto, 14860.68 * 0.98 - 148.61) && cerca(fExtra.neto, 4365));
  chequear(etiqueta + ': guardar con éxito limpia los lotes principales y las categorías extra',
    !zona.querySelector('tbody') && !E(W, 'cv-extra-venta').children.length);
  for(const receptor of [W2, mv?.win].filter(Boolean)){
    if(!ventaLotes) continue;
    await receptor.sincronizar();
    const hs = receptor.__est().potreros[potrero].historial;
    const h = hs.find(h => h.eventId === ventaLotes.event_id);
    chequear(etiqueta + ': otro equipo ve las cantidades y precios de los lotes en su historial',
      /3 lotes: 10 a 5,10 · 18 a 5,20 · 1 a 4,00/.test(h?.detalle || ''));
    const invalidos = [null, {}, [], Array(51).fill(fL.lotes[0]), [{...fL.lotes[0], precioKg: '5'}],
      [{...fL.lotes[0], importe: Infinity}], [{...fL.lotes[0], kilos: null}]];
    invalidos.forEach((lotes, i) => receptor.aplicarEventoRemoto({...ventaLotes, event_id: 'lote-invalido-' + i,
      detalle: {...ventaLotes.detalle, fin: {...fL, lotes}}}, new Set()));
    chequear(etiqueta + ': el receptor descarta los eventos con lotes inválidos',
      !hs.some(h => h.eventId?.startsWith('lote-invalido-')));
  }
  const hL = W.__est().potreros[potrero].historial.find(h => h.eventId === ventaLotes?.event_id);
  if(hL) W.editarHistorial(hL.id);
  chequear(etiqueta + ': Editar precarga todos los datos de los lotes',
    zona.querySelectorAll('tbody tr').length === 3 && fL.lotes.every((l, i) =>
      ['cant', 'kilosPie', 'kilosRes', 'precioKg'].every(k => Number(lote(zona, i, k).value) === l[k])));
  const editar0 = servidor.filas.eventos_sync.length;
  if(hL){
    guardar();
    await esperarHasta(() => hayNuevo(servidor, editar0, 'venta'));
  }
  const editada = nuevosDesde(editar0).find(e => e.tipo === 'venta');
  chequear(etiqueta + ': guardar la edición conserva el fin y el stock',
    !!editada && JSON.stringify(editada.detalle.fin) === JSON.stringify(fL) && aW[vacas] === 31);
  abrirVentaLotes(3, 'L200003');
  poner(W, 'cv-pkg', 2.5); poner(W, 'cv-kpie', 600); poner(W, 'cv-destare-v', 5);
  accion(zona, 'dividir');
  chequear(etiqueta + ': dividir en 1ª lleva los kilos en pie al primer lote', lote(zona, 0, 'kilosPie').value === '600');
  accion(zona, 'cerrar');
  chequear(etiqueta + ': quitar los lotes vuelve a los campos únicos con los kilos y el precio',
    !zona.querySelector('tbody') && !E(W, 'cv-pkg').closest('.form-row').hidden &&
    E(W, 'cv-pkg').value === '2.5' && E(W, 'cv-kpie').value === '600');
  poner(W, 'cv-cant', 7); accion(zona, 'dividir'); ponerCampo(lote(zona, 0, 'cant'), '');
  chequear(etiqueta + ': los lotes sin cabezas no pisan la cantidad', cantDe(zona).value === '7');
  ponerCampo(lote(zona, 0, 'cant'), 3); ponerCampo(lote(zona, 1, 'cant'), 2); accion(zona, 'cerrar');
  chequear(etiqueta + ': quitar los lotes deja la suma y permite escribir la cantidad', cantDe(zona).value === '5' && !cantDe(zona).readOnly && rotuloCant(zona) === 'Cantidad');
  accion(zona, 'dividir');
  W.reiniciarFormularioCompraVenta();
  chequear(etiqueta + ': reiniciar limpia el editor de lotes', !zona.querySelector('tbody'));

  for(const tipo of ['1ª', '2ª']){
    abrirVentaLotes(3, 'L200003');
    poner(W, 'cv-ptipo', tipo, 'change'); poner(W, 'cv-pkg', 5.12346);
    accion(zona, 'dividir'); accion(zona, 'cerrar');
    chequear(etiqueta + ': quitar lotes en ' + tipo + ' recupera el precio cargado solo y lo redondea',
      E(W, 'cv-pkg').value === '5.1235');
  }
  poner(W, 'cv-kpie', 2100); poner(W, 'cv-pkg', '');
  accion(zona, 'dividir'); accion(zona, 'cerrar');
  chequear(etiqueta + ': quitar lotes conserva el total en pie de 2ª cargado solo', E(W, 'cv-kpie').value === '2100');
  accion(zona, 'dividir'); cargarLote(zona, 0, 1, 700, 350, 5); cargarLote(zona, 1, 2, '', 700, 5); accion(zona, 'cerrar');
  chequear(etiqueta + ': quitar lotes con kilos en pie parciales conserva el total en pie de 2ª', E(W, 'cv-kpie').value === '2100');
  const sumaLotes = i => zona.querySelectorAll('tfoot td')[i].textContent;
  for(const [pie, res, precio, kgPie, kgRes, precioUnico, promedio] of [
    [1000, 1000, '', '2000', '2000', '5', '—'],
    ['', '', 6, '', '', '', '—'],
    [1000, 2000, 6, '2000', '3000', '5.6667', '5,67']
  ]){
    poner(W, 'cv-kpie', '');
    accion(zona, 'dividir');
    cargarLote(zona, 0, 1, 1000, 1000, 5); cargarLote(zona, 1, 2, pie, res, precio);
    chequear(etiqueta + ': Suma muestra el promedio solo con precios y kilos pagados completos', sumaLotes(3) === promedio);
    accion(zona, 'cerrar');
    chequear(etiqueta + ': quitar lotes recupera kilos completos y precio ponderado o único',
      E(W, 'cv-kpie').value === kgPie && E(W, 'cv-kres').value === kgRes && E(W, 'cv-pkg').value === precioUnico);
  }

  abrirVentaLotes(3, 'L200003');
  poner(W, 'cv-destare-v', 5);
  accion(zona, 'dividir'); cargarLote(zona, 0, 1, 400.1, 200, 2.4); cargarLote(zona, 1, 2, 800.2, 401, 2.5);
  const primera0 = servidor.filas.eventos_sync.length;
  const stockPrimera = aW[vacas];
  for(const [campo, aviso, valor] of [['kilosRes', /kilos de res en todos/, 401], ['kilosPie', /kilos en pie en todos/, 800.2]]){
    ponerCampo(lote(zona, 1, campo), '');
    chequear(etiqueta + ': rendimiento incompleto de 1ª aparece como raya (' + campo + ')',
      sumaLotes(4) === '—' && /rendimiento: —/.test(E(W, 'cv-resumen-venta').textContent));
    guardar();
    chequear(etiqueta + ': kilos parciales de 1ª bloquean el registro (' + campo + ')',
      aviso.test(ultimoToast(W)) && !nuevosDesde(primera0).length && aW[vacas] === stockPrimera, ultimoToast(W));
    ponerCampo(lote(zona, 1, campo), valor);
  }
  guardar();
  await esperarHasta(() => hayNuevo(servidor, primera0, 'venta'));
  const primera = nuevosDesde(primera0).find(e => e.tipo === 'venta')?.detalle.fin;
  chequear(etiqueta + ': lotes de 1ª descuentan el destare del peso pagado',
    primera?.kilosPie === 1200.3 && primera.kilosNeto === 1140.285 && primera.kilos === 1140.285 &&
    primera.lotes[0].kilos === 380.095 && primera.importeBruto === 2812.71 &&
    cerca(primera.lotes[1].rendimiento, 401 / 760.19), JSON.stringify(primera));

  abrirVentaLotes(4, 'L200004');
  accion(zona, 'dividir');
  poner(W, 'cv-tipo', 'Compra', 'change');
  chequear(etiqueta + ': pasar a Compra limpia los lotes', !zona.querySelector('tbody'));
  poner(W, 'cv-tipo', 'Venta', 'change');
  accion(zona, 'dividir');
  E(W, 'cv-rapido').click();
  chequear(etiqueta + ': pasar a carga rápida limpia los lotes', !zona.querySelector('tbody'));
  const rapida0 = servidor.filas.eventos_sync.length;
  guardar();
  await esperarHasta(() => hayNuevo(servidor, rapida0, 'venta'));
  const rapida = nuevosDesde(rapida0).find(e => e.tipo === 'venta');
  const hRapida = W.__est().potreros[potrero].historial.find(h => h.eventId === rapida?.event_id);
  if(hRapida) W.entrarModoCompletarCV(hRapida.id);
  E(W, 'cv-destino').add(new W.Option(destinoLotes, destinoLotes));
  poner(W, 'cv-destino', destinoLotes, 'change'); poner(W, 'cv-ptipo', '2ª', 'change');
  accion(zona, 'dividir');
  cargarLote(zona, 0, 1, '', 200, 5); cargarLote(zona, 1, 3, '', 600, 4.5);
  poner(W, 'cv-kpie', 1600);
  const stockCompletar = aW[vacas], completar0 = servidor.filas.eventos_sync.length;
  chequear(etiqueta + ': Completar datos mantiene la cantidad bloqueada', E(W, 'cv-cant').disabled && E(W, 'cv-cant').value === '4');
  ponerCampo(lote(zona, 1, 'cant'), 2);
  guardar();
  chequear(etiqueta + ': en Completar datos los lotes tienen que sumar las cabezas ya registradas', /3 de 4/.test(ultimoToast(W)) &&
    E(W, 'cv-cant').value === '4' && !nuevosDesde(completar0).length && aW[vacas] === stockCompletar, ultimoToast(W));
  ponerCampo(lote(zona, 1, 'cant'), 3);
  guardar();
  await esperarHasta(() => hayNuevo(servidor, completar0, 'correccion'));
  const correccion = nuevosDesde(completar0).find(e => e.tipo === 'correccion')?.detalle;
  chequear(etiqueta + ': completar datos con total en pie de 2ª deja el stock igual',
    correccion?.accion === 'completar_datos' && correccion.fin.lotes.length === 2 &&
    correccion.fin.lotes.every(l => l.kilosPie === null && l.rendimiento === null) &&
    correccion.fin.kilosPie === 1600 && correccion.fin.kilos === 800 && correccion.fin.rendimiento === 0.5 &&
    correccion.fin.importe === 3700 && aW[vacas] === stockCompletar);
  chequear(etiqueta + ': venta sin lotes conserva el fin original completo y la precisión del bruto',
    fv && !Object.hasOwn(fv, 'lotes') && fv.importe === 4.56 * 4232.2 &&
    JSON.stringify(fv) === JSON.stringify({v: 1, op: 'venta', catExcel: 'Vacas Inv', destino: fv.destino,
      precioTipo: '2ª', precioKg: 4.56, kilosPie: 8000, destare: null, kilosNeto: 8000, kilosRes: 4232.2,
      kilos: 4232.2, importe: 4.56 * 4232.2, importeBruto: 4.56 * 4232.2, plazo: 30, imeba: 377.29, inia: 75.46,
      mevir: 37.73, inac: 20, mgap: 76, sepb: 40, gastos: 2.71, descuentos: [377.29, 75.46, 37.73, 20, 76, 40, 2.71].reduce((s, n) => s + n, 0),
      comisionista: 'Directo', pctCom: 0, importeCom: 0, conBoleta: false, ivaCom: 0,
      neto: 4.56 * 4232.2 - [377.29, 75.46, 37.73, 20, 76, 40, 2.71].reduce((s, n) => s + n, 0),
      pesoProm: 400, pesoPromNeto: 400, rendimiento: 4232.2 / 8000}));
}

async function probarMLySinFormulario(archivo){
  console.log(`\n=== ${archivo} ===`);
  const servidor = crearServidor();
  const { win, errores } = await levantar(archivo, servidor);
  chequear(`${archivo}: carga sin errores`, errores.length === 0, errores.join(' | '));
  if(errores.length) return;
  const esPC = archivo.includes('-pc');
  const bg = win.document.getElementById('btn-guias');
  if(bg && bg.style.display !== 'none'){
    bg.click();
    chequear(`${archivo}: ${esPC ? 'María Laura PC tiene el formulario completo' : 'la móvil tiene el formulario rápido'}`, esPC ? !!win.document.getElementById('cv-pc') : !win.document.getElementById('cv-pc') && !!win.document.getElementById('cv-precio'));
  }
  // el receptor y los cálculos existen en todas las versiones completas (la lista los usa)
  if(win.document.getElementById('mg-lista')) chequear(`${archivo}: la lista de guías conoce "faltan datos"`, typeof win.finCompleto === 'function' && win.finCompleto({importe: 5}) === true && win.finCompleto(null) === false);
}

(async () => {
  const archivos = process.argv.slice(2);
  const pcLV = archivos.find(a => a.includes('la-vuelta-pc'));
  const mvLV = archivos.find(a => a.includes('la-vuelta-movil') && !a.includes('campo'));
  if(pcLV) await probarPC(pcLV, mvLV);
  for(const a of archivos.filter(a => a !== pcLV && a !== mvLV && !a.includes('campo') && !a.includes('pone-chico'))) await probarMLySinFormulario(a);
  console.log(`\n${fallas === 0 ? 'TODO OK' : 'HAY FALLAS: ' + fallas}`);
  process.exit(fallas === 0 ? 0 : 1);
})();
