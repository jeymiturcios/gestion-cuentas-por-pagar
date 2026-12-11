// Revisiones que comparten los servicios (facturas, pagos…), para que una
// misma regla no se escriba dos veces.

const MONEDAS = ['HNL', 'USD'];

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

module.exports = {
  MONEDAS,
  esNumero,
  esFechaISO,
  esTextoConContenido,
  faltaTipoCambio
};
