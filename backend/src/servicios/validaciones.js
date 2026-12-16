// Revisiones que comparten los servicios (facturas, pagos, notas de crédito
// y recargos), para que una misma regla no se escriba dos veces.

const MONEDAS = ['HNL', 'USD'];
const CENTAVOS_POR_UNIDAD = 100;
const TOLERANCIA_DECIMALES = 1e-6; // 10.01 * 100 da 1000.9999999999999 en JavaScript

function esNumero(valor) {
  return typeof valor === 'number' && Number.isFinite(valor);
}

// Fecha como la manda un <input type="date">: AAAA-MM-DD.
function esFechaISO(valor) {
  return /^\d{4}-\d{2}-\d{2}$/.test(valor || '');
}

function esTextoConContenido(valor) {
  return typeof valor === 'string' && valor.trim() !== '';
}

// En dólares hace falta la tasa del día; en lempiras siempre es 1.
function faltaTipoCambio(moneda, tipoCambio) {
  return moneda === 'USD' && !(esNumero(tipoCambio) && tipoCambio > 0);
}

function esMontoPositivo(valor) {
  return esNumero(valor) && valor > 0;
}

function tieneHastaDosDecimales(monto) {
  const centavos = monto * CENTAVOS_POR_UNIDAD;
  return Math.abs(centavos - Math.round(centavos)) < TOLERANCIA_DECIMALES;
}

// Un solo monto (nota de crédito o recargo).
function validarMonto(monto) {
  if (!esMontoPositivo(monto)) return 'El monto debe ser mayor que cero';
  if (!tieneHastaDosDecimales(monto)) return 'El monto puede tener hasta 2 decimales';
  return null;
}

// Nada se borra: se anula con motivo obligatorio (decisión de la autora, 10/12/2026).
function validarAnulacion({ empresa_id, motivo }) {
  if (!empresa_id) return 'La empresa es obligatoria';
  if (!esTextoConContenido(motivo)) return 'Escriba el motivo de la anulación';
  return null;
}

// Activar o desactivar algo (proveedor, CAI): nada se borra.
// queCosa completa el mensaje: "el proveedor", "el CAI".
function validarCambioDeEstado({ empresa_id, activo }, queCosa) {
  if (!empresa_id) return 'La empresa es obligatoria';
  if (typeof activo !== 'boolean') return `Indique si ${queCosa} queda activo o no`;
  return null;
}

module.exports = {
  validarCambioDeEstado,
  MONEDAS,
  esNumero,
  esFechaISO,
  esTextoConContenido,
  faltaTipoCambio,
  esMontoPositivo,
  tieneHastaDosDecimales,
  validarMonto,
  validarAnulacion
};
