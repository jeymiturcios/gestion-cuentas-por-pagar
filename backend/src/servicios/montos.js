// Sumas de dinero. Todo en centavos enteros: en JavaScript 0.1 + 0.2 da
// 0.30000000000000004, y en un total eso termina en un centavo de diferencia.

const CENTAVOS_POR_UNIDAD = 100;
const MONEDAS = ['HNL', 'USD'];

function aCentavos(monto) {
  return Math.round(monto * CENTAVOS_POR_UNIDAD);
}

// Suma un campo de una lista que ya es de una sola moneda.
function sumar(lista, campo) {
  return lista.reduce((suma, fila) => suma + aCentavos(fila[campo]), 0) / CENTAVOS_POR_UNIDAD;
}

// Lempiras y dólares nunca se suman entre sí: un total por cada moneda.
function sumarPorMoneda(lista, campo) {
  return Object.fromEntries(MONEDAS.map((moneda) =>
    [moneda, sumar(lista.filter((fila) => fila.moneda === moneda), campo)]
  ));
}

module.exports = { MONEDAS, aCentavos, sumar, sumarPorMoneda };
