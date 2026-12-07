// Genera gestion/datos-campos.js (window.GESTION_CAMPOS) desde template/configs/la-vuelta.js y maria-laura.js.
// Uso (desde la raíz del repo):  node gestion/generar.js          -> escribe datos-campos.js
//                                node gestion/generar.js --check  -> sale con 1 si datos-campos.js está desfasado
// Copia de la lógica de calcAreaHa() de template/potreros.template.html (superficie cuando el potrero no trae "area").
const fs = require('fs');
const path = require('path');

const raiz = path.join(__dirname, '..');
const salida = path.join(__dirname, 'datos-campos.js');

// Campos de gestión. Los dueños propios y el corte de carga los fija este generador (no el config de la app).
const CAMPOS = [
  { clave: 'la_vuelta', config: 'la-vuelta', duenosPropios: ['Pedro Lanfranco', 'Silvia Dutra', 'Fideicomiso', ''],
    // Superficie: 654 ha propias y 156 ha en pastoreo (dato de Pedro, Plan Agropecuario). Solo informativo en la página.
    desgloseHa: { propia: 654, pastoreo: 156 } },
  { clave: 'maria_laura', config: 'maria-laura', duenosPropios: ['Silvia', 'Silvia Dutra'],
    desgloseHa: null },   // todo en pastoreo
];
const CARGA_HASTA = '2026-09-30';

function calcAreaHa(coords){
  if(!coords || coords.length<3) return 0;
  const latRef = coords.reduce((s,c)=>s+c[0],0)/coords.length;
  const mPerDegLat = 110574;
  const mPerDegLon = 111320 * Math.cos(latRef * Math.PI/180);
  const pts = coords.map(c=>[ c[1]*mPerDegLon, c[0]*mPerDegLat ]);
  let area2 = 0;
  for(let i=0;i<pts.length;i++){
    const [x1,y1] = pts[i];
    const [x2,y2] = pts[(i+1)%pts.length];
    area2 += (x1*y2 - x2*y1);
  }
  return Math.abs(area2/2) / 10000;
}

const redondear = n => Math.round(n * 100) / 100;

function campoDatos(c){
  const cfg = require(path.join(raiz, 'template', 'configs', c.config + '.js'));
  const potreros = (cfg.potrerosGeo || []).map(p => {
    const ha = Number.isFinite(Number(p.area)) && p.area !== '' && p.area !== null ? Number(p.area) : calcAreaHa(p.coords);
    return { nombre: String(p.nombre), ha: redondear(ha) };
  });
  // Un potrero doble ocupa el mismo terreno que sus partes: se lo deja afuera de la superficie (ver haFisicas()).
  const dobles = Object.keys(cfg.potrerosDobles || {}).map(d => ({ doble: d, partes: cfg.potrerosDobles[d] }));
  const seed = {};
  Object.keys(cfg.cargaInicialSeed || {}).forEach(p => { seed[p] = { animales: cfg.cargaInicialSeed[p].animales || {} }; });
  // Potreros renombrados (config nombresViejosPotrero, ej. "Cerro" -> "Rincon"): la app los traduce al leer eventos viejos.
  const nombresViejos = Object.assign({}, cfg.nombresViejosPotrero || {});
  return {
    nombre: cfg.nombre,
    seed,
    potreros,
    nombresViejos,
    dobles,
    duenosPropios: c.duenosPropios,
    cargaHasta: CARGA_HASTA,
    desgloseHa: c.desgloseHa,
    vacasPrenadasTemporada: cfg.vacasPrenadasTemporada || 0,
    ovejasEncarneradasTemporada: cfg.ovejasEncarneradasTemporada || 0,
  };
}

function construir(){
  const datos = {};
  CAMPOS.forEach(c => { datos[c.clave] = campoDatos(c); });
  return '// GENERADO por gestion/generar.js desde template/configs/. No editar a mano: correr node gestion/generar.js\n' +
    'window.GESTION_CAMPOS = ' + JSON.stringify(datos, null, 1).replace(/</g, '\\u003c') + ';\n';
}

const nuevo = construir();
if (process.argv.includes('--check')) {
  const actual = fs.existsSync(salida) ? fs.readFileSync(salida, 'utf8') : '';
  if (actual !== nuevo) { console.error('gestion/datos-campos.js desfasado: correr node gestion/generar.js'); process.exit(1); }
  console.log('gestion/datos-campos.js al día');
} else {
  fs.writeFileSync(salida, nuevo);
  console.log('✓ escrito', path.relative(raiz, salida), (nuevo.length / 1024).toFixed(0) + ' KB');
}
