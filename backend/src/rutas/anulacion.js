// La ruta POST .../anular, la misma para facturas, pagos, recargos y notas
// de crédito. Nada se borra: se anula con motivo obligatorio (decisión 6 de
// la cliente). Quién anula sale de la sesión, nunca del navegador.
// La base devuelve un código (OK, NO_EXISTE…) y aquí se traduce al mensaje
// para la usuaria.
const { validarAnulacion } = require('../servicios/validaciones');
const capturarErrores = require('../middlewares/capturarErrores');
const { sinAccesoAEmpresa, SIN_ACCESO } = require('./acceso');

const SIN_MOTIVO = { estado: 400, cuerpo: { error: 'Escriba el motivo de la anulación' } };

// anular(parametrosDeLaUrl, { empresaId, usuarioId, motivo }) llama al servicio.
// respuestas traduce cada código que no sea SIN_MOTIVO; uno desconocido o un
// error de la base responde 500 con falloAlAnular.
function rutaDeAnular({ anular, respuestas, falloAlAnular }) {
  const traducciones = { SIN_MOTIVO, ...respuestas };
  const fallo = { estado: 500, cuerpo: { error: falloAlAnular } };

  return capturarErrores(async (req, res) => {
    const errorDeValidacion = validarAnulacion(req.body);
    if (errorDeValidacion) {
      return res.status(400).json({ error: errorDeValidacion });
    }

    if (sinAccesoAEmpresa(req, req.body.empresa_id)) {
      return res.status(403).json({ error: SIN_ACCESO });
    }

    const { resultado, error } = await anular(req.params, {
      empresaId: req.body.empresa_id,
      usuarioId: req.usuario.id,
      motivo: req.body.motivo
    });

    const respuesta = (!error && traducciones[resultado]) || fallo;
    res.status(respuesta.estado).json(respuesta.cuerpo);
  });
}

module.exports = { rutaDeAnular };
