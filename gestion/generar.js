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
    desgloseHa: { propia: 654, pastoreo: 156 }, reparto: null, duenosCorregidos: null,
    // Filas de eventos_sync (columna id) hacia Piquete anteriores a su potrero_creado (14/9/2026). La app las descartó
    // porque no conocía el potrero, y los mismos animales se cargaron de nuevo el 14/9 y el 18/9. Pedro confirmó las
    // cantidades de la app el 26/12/2026.
    eventosDescartados: [
      '6ded9bae-b1de-45d5-895d-956c21a07d1e',   // ingreso del 11/9, repetido el 18/9
      '66a91339-9b83-4363-b273-b23aac8ab55b',   // pase OMBU -> Piquete del 13/9, repetido el 14/9
      // Terneros de los potreros 10 y 11: dos correcciones restan nacimientos que nunca llegaron a la base (el 12/9/2026
      // los inserts fallaban). La app no baja de cero; el motor sí. Aprobado por Pedro el 28/12/2026.
      '9e915b0f-7e91-4959-bd5b-2dc1940b4692',   // corrección del 8/9 (-2, potrero 10)
      '62f2d852-fbe5-461a-a5d4-d36a0a6ed16e',   // corrección del 12/9 (-7, potrero 11)
      '8f9c2073-84a5-4a69-9123-31b8125db5f1',   // 5 nacimientos del 11/9 cargados otra vez el 12/9 (potrero 11)
      '26126ea3-5225-4523-b926-24c56d8a81aa',   // ajuste del 28/12 (-1, potrero 10): solo para la app, ver motor.md
    ] },
  { clave: 'maria_laura', config: 'maria-laura', duenosPropios: ['Silvia', 'Silvia Dutra'],
    desgloseHa: null,   // todo en pastoreo
    reparto: [
      { nombre: 'Silvia', duenos: ['Silvia', 'Silvia Dutra'], partes: 1 },
      { nombre: 'Mili', duenos: ['Mili'], partes: 1 },
      { nombre: 'Perico', duenos: ['Perico'], partes: 1 },
    ],
    // Movimientos del 9/11/2026 que solo corrigieron el dueño ("Pedro" -> Mili y Perico, según el SNIG). La dotación por
    // dueño los toma desde el ingreso (decisión de Pedro, 25/12/2026). El balance y la carga siguen con la fecha real.
    duenosCorregidos: { desde: '2026-09-11', eventos: [
      'e219fda0-6a26-4bcb-a4ee-0dcd1ae871ae',
      'a8644c33-3f4a-4c17-9337-02d879812dc3',
      'd61cd220-d6d9-43fc-842d-a99218802288',
      '7c62bd5b-5643-4d32-b461-fa96cdd342b4',
      '233fd50e-9c69-427a-807b-891fbc9d76bd',
    ] } },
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
    reparto: c.reparto,
    duenosCorregidos: c.duenosCorregidos,
    eventosDescartados: c.eventosDescartados || [],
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
