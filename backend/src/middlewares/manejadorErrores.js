// eslint-disable-next-line no-unused-vars
function manejadorErrores(error, req, res, next) {
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'El cuerpo de la peticion no es JSON valido' });
  }

  if (process.env.NODE_ENV !== 'test') {
    console.error(error);
  }

  res.status(500).json({ error: 'Error interno del servidor' });
}

module.exports = manejadorErrores;