// Sumas de dinero. Todo en centavos enteros: en JavaScript 0.1 + 0.2 da
// 0.30000000000000004, y en un total eso termina en un centavo de diferencia.

const CENTAVOS_POR_UNIDAD = 100;

function aCentavos(monto) {
  return Math.round(monto * CENTAVOS_POR_UNIDAD);
}

// Lempiras y dólares nunca se suman entre sí: un total por cada moneda.
function sumarPorMoneda(lista, campo) {
  const centavos = { HNL: 0, USD: 0 };
  lista.forEach((fila) => { centavos[fila.moneda] += aCentavos(fila[campo]); });
  return { HNL: centavos.HNL / CENTAVOS_POR_UNIDAD, USD: centavos.USD / CENTAVOS_POR_UNIDAD };
}

module.exports = { aCentavos, sumarPorMoneda };
