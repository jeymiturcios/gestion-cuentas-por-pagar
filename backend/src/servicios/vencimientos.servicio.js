const { listarFacturas } = require('./facturas.servicio');
const { diasEntre } = require('./fechas');
const { sumarPorMoneda } = require('./montos');

// Plazos de aviso: decisión de la autora (16/12/2026), por confirmar con la cliente.
const DIAS_AVISO_PRONTO = 7;
const DIAS_AVISO_MES = 30;

// Días vencidos = fecha de corte − fecha de vencimiento (requisitos.md).
// Positivo: ya venció. Cero o negativo: todavía no.
function conDiasVencidos(factura, fechaCorte) {
  return { ...factura, dias_vencidos: diasEntre(factura.fecha_vencimiento, fechaCorte) };
}

function grupo(facturas) {
  return { facturas, totales: sumarPorMoneda(facturas, 'saldo') };
}

function entre(desde, hasta) {
  return (f) => -f.dias_vencidos >= desde && -f.dias_vencidos <= hasta;
}

// Recibe facturas con saldo y las reparte por cuánto falta para que venzan.
// Las que vencen después de 30 días no entran en ningún grupo.
function clasificarVencimientos(facturas, fechaCorte) {
  const conDias = facturas.map((f) => conDiasVencidos(f, fechaCorte));
  return {
    fecha_corte: fechaCorte,
    vencidas: grupo(conDias.filter((f) => f.dias_vencidos > 0)),
    en_7_dias: grupo(conDias.filter(entre(0, DIAS_AVISO_PRONTO))),
    en_30_dias: grupo(conDias.filter(entre(DIAS_AVISO_PRONTO + 1, DIAS_AVISO_MES)))
  };
}

async function listarVencimientos(empresaId, fechaCorte) {
  const { data, error } = await listarFacturas(empresaId, { conSaldo: true });
  if (error) return { data: null, error };
  return { data: clasificarVencimientos(data, fechaCorte), error: null };
}

module.exports = { clasificarVencimientos, listarVencimientos };
