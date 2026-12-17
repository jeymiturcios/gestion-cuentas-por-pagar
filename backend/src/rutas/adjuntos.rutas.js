// Archivos adjuntos de una factura:
//   GET  /api/facturas/:facturaId/adjuntos
//   POST /api/facturas/:facturaId/adjuntos/subida          (1. permiso para subir)
//   POST /api/facturas/:facturaId/adjuntos                 (3. confirmar y registrar)
//   GET  /api/facturas/:facturaId/adjuntos/:adjuntoId/enlace
//   POST /api/facturas/:facturaId/adjuntos/:adjuntoId/anular
// La Gerente y la Analista pueden: basta con pertenecer a la empresa.
// Quién sube o anula sale de la sesión.
const express = require('express');
const {
  validarSubida,
  validarConfirmacion,
  prepararSubida,
  confirmarSubida,
  listarAdjuntos,
  enlaceDeAdjunto,
  anularAdjunto
} = require('../servicios/adjuntos.servicio');
const capturarErrores = require('../middlewares/capturarErrores');
const { revisarEmpresa } = require('./lectura');
const { rutaDeAnular } = require('./anulacion');

const router = express.Router({ mergeParams: true });

const NO_EXISTE_LA_FACTURA = { estado: 404, error: 'La factura no existe en esta empresa' };
const NO_EXISTE_EL_ARCHIVO = { estado: 404, error: 'El archivo no existe en esta factura' };
// Un solo archivo vigente por factura (decisión de la autora, 16/12/2026).
const YA_TIENE_ARCHIVO = { estado: 409, error: 'Esta factura ya tiene un archivo. Para cambiarlo, anule el actual.' };

// Cómo se le explica a la usuaria cada error del servicio. Sin "error" fijo,
// se usa el mensaje que trae (las reglas de la base ya lo traen escrito).
const ERRORES = {
  subida: {
    NO_EXISTE: NO_EXISTE_LA_FACTURA,
    FACTURA_ANULADA: { estado: 409, error: 'La factura está anulada: no se le adjuntan archivos' },
    YA_TIENE_ARCHIVO
  },
  confirmacion: {
    RUTA_AJENA: { estado: 400, error: 'Ese archivo no es de esta factura' },
    SIN_ARCHIVO: { estado: 400, error: 'No se encontró el archivo subido. Intente subirlo de nuevo.' },
    ARCHIVO_INVALIDO: { estado: 400 },
    YA_TIENE_ARCHIVO,
    P0001: { estado: 400 },
    23505: { estado: 409, error: 'Ese archivo ya está registrado' }
  },
  enlace: {
    NO_EXISTE: NO_EXISTE_EL_ARCHIVO,
    ANULADO: { estado: 409, error: 'Este archivo está anulado: ya no se puede abrir' }
  }
};

function responderError(res, error, traducciones, falloGeneral) {
  const traduccion = traducciones[error.code];
  if (!traduccion) return res.status(500).json({ error: falloGeneral });
  return res.status(traduccion.estado).json({ error: traduccion.error || error.message });
}

// Revisa los datos y la empresa del cuerpo; devuelve true si ya respondió.
function rechazarCuerpo(req, res, validar) {
  const errorDeValidacion = validar(req.body);
  if (errorDeValidacion) {
    res.status(400).json({ error: errorDeValidacion });
    return true;
  }
  const problema = revisarEmpresa(req, req.body.empresa_id);
  if (problema) {
    res.status(problema.estado).json({ error: problema.error });
    return true;
  }
  return false;
}

function rechazarSinEmpresa(req, res) {
  const problema = revisarEmpresa(req);
  if (problema) res.status(problema.estado).json({ error: problema.error });
  return Boolean(problema);
}

router.get('/adjuntos', capturarErrores(async (req, res) => {
  if (rechazarSinEmpresa(req, res)) return;

  const { data, error } = await listarAdjuntos(req.params.facturaId, req.query.empresa_id);
  if (error) return res.status(500).json({ error: 'No se pudieron obtener los archivos' });
  res.json(data);
}));

router.post('/adjuntos/subida', capturarErrores(async (req, res) => {
  if (rechazarCuerpo(req, res, validarSubida)) return;

  const { data, error } = await prepararSubida(req.params.facturaId, req.body);
  if (error) return responderError(res, error, ERRORES.subida, 'No se pudo preparar la subida del archivo');
  res.status(201).json(data);
}));

router.post('/adjuntos', capturarErrores(async (req, res) => {
  if (rechazarCuerpo(req, res, validarConfirmacion)) return;

  const { data, error } = await confirmarSubida(req.params.facturaId, req.body, req.usuario.id);
  if (error) return responderError(res, error, ERRORES.confirmacion, 'No se pudo guardar el archivo');
  res.status(201).json(data);
}));

router.get('/adjuntos/:adjuntoId/enlace', capturarErrores(async (req, res) => {
  if (rechazarSinEmpresa(req, res)) return;

  const { facturaId, adjuntoId } = req.params;
  const { data, error } = await enlaceDeAdjunto(adjuntoId, facturaId, req.query.empresa_id);
  if (error) return responderError(res, error, ERRORES.enlace, 'No se pudo abrir el archivo');
  res.json(data);
}));

// Nada se borra: el archivo equivocado se anula con motivo (decisión de la autora, 16/12/2026).
router.post('/adjuntos/:adjuntoId/anular', rutaDeAnular({
  anular: (parametros, datos) => anularAdjunto({
    adjuntoId: parametros.adjuntoId,
    facturaId: parametros.facturaId,
    ...datos
  }),
  respuestas: {
    OK: { estado: 200, cuerpo: { mensaje: 'Archivo anulado' } },
    NO_EXISTE: { estado: 404, cuerpo: { error: NO_EXISTE_EL_ARCHIVO.error } },
    YA_ANULADO: { estado: 409, cuerpo: { error: 'Este archivo ya está anulado' } }
  },
  falloAlAnular: 'No se pudo anular el archivo'
}));

module.exports = router;
