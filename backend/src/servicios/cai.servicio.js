// Tabla de CAI de cada proveedor (decisiones 3 y 8 de la cliente y de la
// autora, 15/12/2026): cada CAI con su rango y su fecha límite; los rangos de
// los CAI activos de un proveedor no se cruzan (eso lo revisa la base, con
// el proveedor bloqueado). Un CAI no se borra: se desactiva.
const supabase = require('../supabase');
const { esFechaISO, esTextoConContenido } = require('./validaciones');
const { resultadoDeAnulacion } = require('./anulaciones');

// Formato del SAR: establecimiento-punto de emisión-tipo de documento-correlativo.
const FORMATO_SAR = /^\d{3}-\d{3}-\d{2}-\d{8}$/;
// Los primeros 10 caracteres (000-001-01) dicen dónde se emitió.
const LARGO_PUNTO_DE_EMISION = 10;

function puntoDeEmision(numero) {
  return numero.slice(0, LARGO_PUNTO_DE_EMISION);
}

// Con el formato fijo del SAR, comparar el texto es comparar los números.
// Como el "desde" y el "hasta" tienen el mismo punto de emisión, un número
// que queda entre los dos también lo tiene.
function estaEnElRango(numero, { rango_desde, rango_hasta }) {
  return FORMATO_SAR.test(numero) && rango_desde <= numero && numero <= rango_hasta;
}

// El CAI activo cuyo rango contiene el número de la factura, o null.
function caiQueCubre(numeroFactura, cais) {
  return (cais || []).find((c) => c.activo && estaEnElRango(numeroFactura, c)) || null;
}

// El CAI que se muestra en la lista: el activo que vence más tarde.
function caiActual(cais) {
  return cais
    .filter((c) => c.activo)
    .reduce((actual, c) => (!actual || c.fecha_limite > actual.fecha_limite ? c : actual), null);
}

function ordenarPorFechaLimite(cais) {
  return [...(cais || [])].sort((a, b) => a.fecha_limite.localeCompare(b.fecha_limite));
}

// ---------- Validación ----------

// Las mismas reglas las vuelve a revisar registrar_cai en la base; aquí se
// revisan antes para responder rápido y con un mensaje claro.
function validarCai({ empresa_id, cai, rango_desde, rango_hasta, fecha_limite }) {
  if (!empresa_id) return 'La empresa es obligatoria';
  if (!esTextoConContenido(cai)) return 'Escriba el número de CAI';
  if (!FORMATO_SAR.test(rango_desde) || !FORMATO_SAR.test(rango_hasta)) {
    return 'El rango debe tener el formato 000-001-01-00000001';
  }
  if (puntoDeEmision(rango_desde) !== puntoDeEmision(rango_hasta) || rango_desde > rango_hasta) {
    return 'El "desde" debe ser menor o igual que el "hasta", en el mismo punto de emisión';
  }
  if (!esFechaISO(fecha_limite)) return 'La fecha límite del CAI no es válida';
  return null;
}

// ---------- Registrar y cambiar de estado ----------

// El proveedor sale de la URL y quién registra, de la sesión.
async function registrarCai(proveedorId, datos, usuarioId) {
  const { data, error } = await supabase.rpc('registrar_cai', {
    p_empresa_id: datos.empresa_id,
    p_proveedor_id: proveedorId,
    p_cai: datos.cai.trim(),
    p_rango_desde: datos.rango_desde,
    p_rango_hasta: datos.rango_hasta,
    p_fecha_limite: datos.fecha_limite,
    p_usuario_id: usuarioId
  });
  return { data: error ? null : { id: data }, error };
}

// Devuelve el código de cambiar_estado_cai: OK, NO_EXISTE o SE_CRUZA.
async function cambiarEstadoCai({ caiId, empresaId, activo, usuarioId }) {
  return resultadoDeAnulacion(await supabase.rpc('cambiar_estado_cai', {
    p_cai_id: caiId,
    p_empresa_id: empresaId,
    p_activo: activo,
    p_usuario_id: usuarioId
  }));
}

module.exports = {
  caiQueCubre,
  caiActual,
  ordenarPorFechaLimite,
  validarCai,
  registrarCai,
  cambiarEstadoCai
};
