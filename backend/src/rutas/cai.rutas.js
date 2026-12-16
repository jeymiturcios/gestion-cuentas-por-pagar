// Tabla de CAI de un proveedor:
//   POST  /api/proveedores/:proveedorId/cai
//   PATCH /api/proveedores/:proveedorId/cai/:caiId/estado
// La Gerente y la Analista pueden: basta con pertenecer a la empresa.
// Quién registra o cambia el estado sale de la sesión.
const express = require('express');
const { validarCai, registrarCai, cambiarEstadoCai } = require('../servicios/cai.servicio');
const { validarCambioDeEstado } = require('../servicios/validaciones');
const capturarErrores = require('../middlewares/capturarErrores');
const { sinAccesoAEmpresa, SIN_ACCESO } = require('./acceso');

const router = express.Router({ mergeParams: true });

const RESPUESTAS_ESTADO = {
  OK: { estado: 200, cuerpo: { mensaje: 'Listo' } },
  NO_EXISTE: { estado: 404, cuerpo: { error: 'El CAI no existe en esta empresa' } },
  SE_CRUZA: {
    estado: 409,
    cuerpo: { error: 'Este CAI se cruza con otro CAI activo del proveedor: desactive ese primero' }
  }
};
const FALLO_AL_CAMBIAR = { estado: 500, cuerpo: { error: 'No se pudo cambiar el estado del CAI' } };

// P0001 son las reglas de registrar_cai (rango que se cruza, proveedor de
// otra empresa…): su mensaje ya está escrito para la usuaria.
function respuestaDeErrorAlRegistrar(error) {
  if (error.code === 'P0001') return { estado: 400, error: error.message };
  if (error.code === '22P02') return { estado: 400, error: 'Los datos no son válidos' };
  return { estado: 500, error: 'No se pudo registrar el CAI' };
}

router.post('/', capturarErrores(async (req, res) => {
  const errorDeValidacion = validarCai(req.body);
  if (errorDeValidacion) {
    return res.status(400).json({ error: errorDeValidacion });
  }

  if (sinAccesoAEmpresa(req, req.body.empresa_id)) {
    return res.status(403).json({ error: SIN_ACCESO });
  }

  const { data, error } = await registrarCai(req.params.proveedorId, req.body, req.usuario.id);

  if (error) {
    const { estado, error: mensaje } = respuestaDeErrorAlRegistrar(error);
    return res.status(estado).json({ error: mensaje });
  }

  res.status(201).json(data);
}));

router.patch('/:caiId/estado', capturarErrores(async (req, res) => {
  const errorDeValidacion = validarCambioDeEstado(req.body, 'el CAI');
  if (errorDeValidacion) {
    return res.status(400).json({ error: errorDeValidacion });
  }

  const { empresa_id, activo } = req.body;
  if (sinAccesoAEmpresa(req, empresa_id)) {
    return res.status(403).json({ error: SIN_ACCESO });
  }

  const { resultado, error } = await cambiarEstadoCai({
    caiId: req.params.caiId,
    empresaId: empresa_id,
    activo,
    usuarioId: req.usuario.id
  });

  const respuesta = (!error && RESPUESTAS_ESTADO[resultado]) || FALLO_AL_CAMBIAR;
  res.status(respuesta.estado).json(respuesta.cuerpo);
}));

module.exports = router;
