// Resumen de la pantalla de Inicio. No calcula nada nuevo: reutiliza las
// facturas con saldo, la clasificación de Vencimientos y la lista de pagos.
const { listarFacturas } = require('./facturas.servicio');
const { listarPagos } = require('./pagos.servicio');
const { clasificarVencimientos } = require('./vencimientos.servicio');
const { sumarPorMoneda } = require('./montos');

const CANTIDAD_ULTIMOS_PAGOS = 5;

function enCifras(grupo) {
  return { cantidad: grupo.facturas.length, totales: grupo.totales };
}

function resumirFacturas(facturasConSaldo, fechaCorte) {
  const { vencidas, en_7_dias } = clasificarVencimientos(facturasConSaldo, fechaCorte);
  return {
    fecha_corte: fechaCorte,
    saldo: sumarPorMoneda(facturasConSaldo, 'saldo'),
    vencido: enCifras(vencidas),
    en_7_dias: enCifras(en_7_dias)
  };
}

// La lista de pagos ya viene del más reciente al más viejo. Un pago anulado no cuenta.
function ultimosPagos(pagos) {
  return pagos.filter((p) => !p.anulado_at).slice(0, CANTIDAD_ULTIMOS_PAGOS);
}

async function obtenerResumen(empresaId, fechaCorte) {
  const [facturas, pagos] = await Promise.all([
    listarFacturas(empresaId, { conSaldo: true }),
    listarPagos(empresaId)
  ]);

  const error = facturas.error || pagos.error;
  if (error) return { data: null, error };

  return {
    data: { ...resumirFacturas(facturas.data, fechaCorte), ultimos_pagos: ultimosPagos(pagos.data) },
    error: null
  };
}

module.exports = { obtenerResumen };
