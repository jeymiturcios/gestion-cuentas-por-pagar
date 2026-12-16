// Lo que devuelven las funciones de la base que responden con un código
// (anular_factura, anular_movimiento, anular_pago, cambiar_estado_cai):
// un código como OK o NO_EXISTE, que la ruta traduce.
// Un id que no es un uuid válido (22P02) no puede existir en la empresa.
function resultadoDeAnulacion({ data, error }) {
  if (error && error.code === '22P02') return { resultado: 'NO_EXISTE', error: null };
  if (error) return { resultado: null, error };
  return { resultado: data, error: null };
}

module.exports = { resultadoDeAnulacion };
