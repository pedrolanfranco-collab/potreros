#!/usr/bin/env node
/*
 * importar_red_agua.js — pasa la red de agua del Monitor Hidráulico a la PC de La Vuelta (botón "🚰 Red" del mapa).
 *
 * Uso:  node template/importar_red_agua.js <monitor_infra_....json> <dd/mm/aaaa>
 *
 * El .json sale de "Exportar JSON" en el Monitor (el del panel: es la copia buena). La fecha es la del export: la app la
 * muestra, porque esto es una foto y no se actualiza sola. Escribe template/configs/la-vuelta-red-agua.json; después hay
 * que subir versionPc y correr generar.js.
 */
const fs = require('fs');
const path = require('path');

const TIPOS = {llave_agua: 'llave', llave_t: 'llave', llave_x: 'llave', valvula_retencion: 'retencion', tanque: 'tanque'};
const redondear = n => Math.round(n * 1e6) / 1e6;
const metros = (a, b) => Math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * Math.cos(a[0] * Math.PI / 180));

function convertir(datos, fecha) {
  const elems = new Map(Object.values(datos.elems || {}).filter(e => e && e.geom && e.geom.type === 'Point').map(e => [e.id, e]));
  const punto = e => [redondear(e.geom.lat), redondear(e.geom.lng)];
  const canios = [];
  (datos.conns || []).forEach(c => {
    if (c.net !== 'agua' || c.from === c.to) return;
    const a = elems.get(c.from), b = elems.get(c.to);
    if (!a || !b) throw new Error(`el caño ${c.id} apunta a una pieza que no existe`);
    canios.push([...punto(a), ...punto(b)]);
  });
  const piezas = [];
  elems.forEach(e => {
    const tipo = TIPOS[e.type];
    if (!tipo) return;
    const p = {tipo, cod: e.cod || '', nombre: e.name || '', en: punto(e), abierta: e.on !== false};
    const cerradas = (e.outlets || []).filter(s => s && s.open === false).map(s => s.name || 'Salida');
    if (tipo === 'llave' && cerradas.length) p.salidasCerradas = cerradas;
    // las dos salidas de un tanque son dos piezas del Monitor en el mismo lugar: van en un solo cartel
    const junto = tipo === 'tanque' && piezas.find(q => q.tipo === 'tanque' && metros(q.en, p.en) < 10);
    if (junto) {
      junto.cod += ' · ' + p.cod;
      junto.nombre += ' · ' + p.nombre;
      junto.abierta = junto.abierta && p.abierta;
    } else piezas.push(p);
  });
  if (!canios.length || !piezas.length) throw new Error('el archivo no trae caños o piezas: ¿es el export del Monitor?');
  return {fecha, canios, piezas};
}

if (require.main === module) {
  const [archivo, fecha] = process.argv.slice(2);
  if (!archivo || !/^\d{2}\/\d{2}\/\d{4}$/.test(fecha || '')) {
    console.error('Uso: node template/importar_red_agua.js <export del Monitor.json> <dd/mm/aaaa>');
    process.exit(2);
  }
  const red = convertir(JSON.parse(fs.readFileSync(archivo, 'utf8')), fecha);
  const salida = path.join(__dirname, 'configs', 'la-vuelta-red-agua.json');
  const lista = xs => '[\n' + xs.map(x => '    ' + JSON.stringify(x)).join(',\n') + '\n  ]';
  fs.writeFileSync(salida, `{\n  "fecha": ${JSON.stringify(red.fecha)},\n  "canios": ${lista(red.canios)},\n  "piezas": ${lista(red.piezas)}\n}\n`);
  console.log(`escrito: ${salida} (${red.canios.length} caños, ${red.piezas.length} piezas)`);
}

module.exports = {convertir};
