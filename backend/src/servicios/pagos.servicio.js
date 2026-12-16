const supabase = require('../supabase');
const {
  MONEDAS, esFechaISO, esTextoConContenido, faltaTipoCambio, esMontoPositivo, tieneHastaDosDecimales
} = require('./validaciones');
const { nombreDeUsuario } = require('./formato');
const { resultadoDeAnulacion } = require('./anulaciones');

const FORMAS_PAGO = ['CHEQUE', 'TRANSFERENCIA'];
const BANCOS = ['BAC', 'OCCIDENTE', 'ATLANTIDA', 'FICOHSA', 'BANPAIS', 'PROMERICA'];

// ---------- Validación ----------

function validarPago(datos) {
  return validarDatosDelPago(datos) || validarAplicaciones(datos.aplicaciones);
}

function validarDatosDelPago(datos) {
  const { empresa_id, proveedor_id, fecha, moneda, tipo_cambio, forma_pago, banco, numero_cuenta, referencia } = datos;

  if (!empresa_id) return 'La empresa es obligatoria';
  if (!proveedor_id) return 'El proveedor es obligatorio';
  if (!esFechaISO(fecha)) return 'La fecha del pago no es válida';
  if (!MONEDAS.includes(moneda)) return 'La moneda debe ser lempiras o dólares';
  if (faltaTipoCambio(moneda, tipo_cambio)) return 'El tipo de cambio es obligatorio para pagos en dólares';
  if (!FORMAS_PAGO.includes(forma_pago)) return 'La forma de pago debe ser cheque o transferencia';
  if (!BANCOS.includes(banco)) return 'Elija un banco de la lista';
  if (!esTextoConContenido(numero_cuenta)) return 'El número de cuenta es obligatorio';
  if (!esTextoConContenido(referencia)) return 'El número de cheque o referencia es obligatorio';

  return null;
}

// Las mismas reglas las vuelve a revisar registrar_pago en la base; aquí se
// revisan antes para responder rápido y con un mensaje claro.
function validarAplicaciones(aplicaciones) {
  if (!Array.isArray(aplicaciones) || aplicaciones.length === 0) return 'Elija al menos una factura';
  if (aplicaciones.some((a) => !esTextoConContenido(a.factura_id))) return 'Elija al menos una factura';
  if (aplicaciones.some((a) => !esMontoPositivo(a.monto))) return 'Los montos deben ser mayores que cero';
  if (aplicaciones.some((a) => !tieneHastaDosDecimales(a.monto))) return 'Los montos pueden tener hasta 2 decimales';

  const facturas = new Set(aplicaciones.map((a) => a.factura_id));
  if (facturas.size !== aplicaciones.length) return 'Una factura aparece dos veces en el pago';

  return null;
}

// ---------- Registrar ----------

// Solo pasa lo que la función de la base necesita. El total no se manda:
// registrar_pago lo suma a partir de las aplicaciones.
function parametrosDelPago(datos, usuarioId) {
  return {
    p_empresa_id: datos.empresa_id,
    p_proveedor_id: datos.proveedor_id,
    p_fecha: datos.fecha,
    p_moneda: datos.moneda,
    p_tipo_cambio: datos.moneda === 'HNL' ? 1 : datos.tipo_cambio,
    p_forma_pago: datos.forma_pago,
    p_banco: datos.banco,
    p_numero_cuenta: datos.numero_cuenta.trim(),
    p_referencia: datos.referencia.trim(),
    p_nota: esTextoConContenido(datos.nota) ? datos.nota.trim() : null,
    p_usuario_id: usuarioId,
    p_aplicaciones: datos.aplicaciones.map((a) => ({ factura_id: a.factura_id, monto: a.monto }))
  };
}

// Todo o nada: la función registrar_pago guarda el pago, sus aplicaciones y
// la auditoría, o no guarda nada.
async function registrarPago(datos, usuarioId) {
  const { data, error } = await supabase.rpc('registrar_pago', parametrosDelPago(datos, usuarioId));
  return { data: error ? null : { id: data }, error };
}

// ---------- Anular ----------

// La función anular_pago revisa y anula todo o nada, y devuelve un código:
// OK, SIN_MOTIVO, NO_EXISTE o YA_ANULADO. Las facturas recuperan su saldo
// solas, porque el saldo se calcula sin contar lo anulado.
async function anularPago({ pagoId, empresaId, usuarioId, motivo }) {
  return resultadoDeAnulacion(await supabase.rpc('anular_pago', {
    p_pago_id: pagoId,
    p_empresa_id: empresaId,
    p_usuario_id: usuarioId,
    p_motivo: motivo.trim()
  }));
}

// ---------- Listar ----------

const COLUMNAS_DE_PAGO = [
  'id, fecha, monto, moneda, forma_pago, banco, numero_cuenta, referencia, nota',
  'anulado_at, motivo_anulacion',
  'proveedores(nombre_comercial)',
  'registrado_por:usuarios!pagos_created_by_fkey(nombre, email)',
  'pago_aplicaciones(monto_aplicado, facturas(numero_factura))'
].join(', ');

// Deja cada pago con campos simples para la pantalla.
function aplanarPago(pago) {
  const { proveedores, registrado_por, pago_aplicaciones, ...datos } = pago;
  return {
    ...datos,
    monto: Number(pago.monto),
    proveedor: proveedores ? proveedores.nombre_comercial : null,
    registrado_por: nombreDeUsuario(registrado_por),
    facturas: (pago_aplicaciones || []).map((a) => ({
      numero_factura: a.facturas ? a.facturas.numero_factura : null,
      monto: Number(a.monto_aplicado)
    }))
  };
}

async function listarPagos(empresaId) {
  const { data, error } = await supabase
    .from('pagos')
    .select(COLUMNAS_DE_PAGO)
    .eq('empresa_id', empresaId)
    .order('fecha', { ascending: false });

  if (error) return { data: null, error };
  return { data: data.map(aplanarPago), error: null };
}

module.exports = {
  validarPago,
  registrarPago,
  anularPago,
  listarPagos
};
