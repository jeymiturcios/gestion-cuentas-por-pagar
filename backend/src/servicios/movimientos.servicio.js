// Notas de crédito y recargos de una factura (decisiones 10 y 11 de la cliente).
// Las reglas de dinero (saldo, factura anulada, quién) las revisa la base
// dentro de cada función, con la factura bloqueada: aquí solo se revisa la
// forma de los datos para responder rápido y con un mensaje claro.
const supabase = require('../supabase');
const { esFechaISO, esTextoConContenido, validarMonto } = require('./validaciones');
const { nombreDeUsuario } = require('./formato');
const { resultadoDeAnulacion } = require('./anulaciones');

const TIPOS_RECARGO = ['INTERES', 'RECARGO'];

const COLUMNAS = {
  recargos: [
    'id, fecha, tipo, concepto, monto, anulado_at, motivo_anulacion',
    'registrado_por:usuarios!recargos_created_by_fkey(nombre, email)'
  ].join(', '),
  notas_credito: [
    'id, numero, fecha, motivo, monto, anulado_at, motivo_anulacion',
    'registrado_por:usuarios!notas_credito_created_by_fkey(nombre, email)'
  ].join(', ')
};

// ---------- Validación ----------

function validarRecargo({ empresa_id, fecha, tipo, monto }) {
  if (!empresa_id) return 'La empresa es obligatoria';
  if (!esFechaISO(fecha)) return 'La fecha no es válida';
  if (!TIPOS_RECARGO.includes(tipo)) return 'El tipo debe ser interés o recargo';
  return validarMonto(monto);
}

function validarNotaCredito({ empresa_id, numero, fecha, motivo, monto }) {
  if (!empresa_id) return 'La empresa es obligatoria';
  if (!esTextoConContenido(numero)) return 'Escriba el número de la nota de crédito';
  if (!esFechaISO(fecha)) return 'La fecha no es válida';
  if (!esTextoConContenido(motivo)) return 'Escriba el motivo de la nota de crédito';
  return validarMonto(monto);
}

// ---------- Registrar ----------

async function registrarConFuncion(funcion, parametros) {
  const { data, error } = await supabase.rpc(funcion, parametros);
  return { data: error ? null : { id: data }, error };
}

// La factura sale de la URL y quién registra, de la sesión.
function registrarRecargo(facturaId, datos, usuarioId) {
  return registrarConFuncion('registrar_recargo', {
    p_empresa_id: datos.empresa_id,
    p_factura_id: facturaId,
    p_fecha: datos.fecha,
    p_tipo: datos.tipo,
    p_concepto: esTextoConContenido(datos.concepto) ? datos.concepto.trim() : null,
    p_monto: datos.monto,
    p_usuario_id: usuarioId
  });
}

// El proveedor no se manda: la base lo toma de la factura.
function registrarNotaCredito(facturaId, datos, usuarioId) {
  return registrarConFuncion('registrar_nota_credito', {
    p_empresa_id: datos.empresa_id,
    p_factura_id: facturaId,
    p_numero: datos.numero.trim(),
    p_fecha: datos.fecha,
    p_motivo: datos.motivo.trim(),
    p_monto: datos.monto,
    p_usuario_id: usuarioId
  });
}

// ---------- Anular ----------

// Devuelve el código de anular_movimiento: OK, SIN_MOTIVO, NO_EXISTE,
// YA_ANULADO o DEJA_SALDO_NEGATIVO.
async function anularMovimiento({ tipo, movimientoId, facturaId, empresaId, usuarioId, motivo }) {
  return resultadoDeAnulacion(await supabase.rpc('anular_movimiento', {
    p_tipo: tipo,
    p_movimiento_id: movimientoId,
    p_factura_id: facturaId,
    p_empresa_id: empresaId,
    p_usuario_id: usuarioId,
    p_motivo: motivo.trim()
  }));
}

// ---------- Listar ----------

function consultarMovimientos(tabla, facturaId, empresaId) {
  return supabase
    .from(tabla)
    .select(COLUMNAS[tabla])
    .eq('factura_id', facturaId)
    .eq('empresa_id', empresaId)
    .order('fecha');
}

function aplanarMovimiento({ registrado_por, ...datos }) {
  return { ...datos, monto: Number(datos.monto), registrado_por: nombreDeUsuario(registrado_por) };
}

async function listarMovimientos(facturaId, empresaId) {
  const [recargos, notas] = await Promise.all([
    consultarMovimientos('recargos', facturaId, empresaId),
    consultarMovimientos('notas_credito', facturaId, empresaId)
  ]);

  const error = recargos.error || notas.error;
  if (error) return { data: null, error };

  return {
    data: {
      recargos: recargos.data.map(aplanarMovimiento),
      notas_credito: notas.data.map(aplanarMovimiento)
    },
    error: null
  };
}

module.exports = {
  validarRecargo,
  validarNotaCredito,
  registrarRecargo,
  registrarNotaCredito,
  anularMovimiento,
  listarMovimientos
};
