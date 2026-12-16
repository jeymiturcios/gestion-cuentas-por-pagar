// Fechas de calendario como las escribe la base ('AAAA-MM-DD').

// La cliente trabaja en Honduras: "hoy" es la fecha de allá, no la de UTC
// (a las 9 de la noche en Tegucigalpa ya es el día siguiente en UTC).
const ZONA_HONDURAS = 'America/Tegucigalpa';
const MS_POR_DIA = 24 * 60 * 60 * 1000;

// en-CA escribe la fecha como AAAA-MM-DD.
const formatoISO = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONA_HONDURAS, year: 'numeric', month: '2-digit', day: '2-digit'
});

function hoyEnHonduras() {
  return formatoISO.format(new Date());
}

// Días de calendario de una fecha a otra. En UTC, para que la zona horaria
// no corra la cuenta un día.
function diasEntre(desde, hasta) {
  return Math.round((Date.parse(hasta + 'T00:00:00Z') - Date.parse(desde + 'T00:00:00Z')) / MS_POR_DIA);
}

module.exports = { hoyEnHonduras, diasEntre };
