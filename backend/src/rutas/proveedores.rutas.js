const express = require('express');
const {
  validarProveedor,
  crearProveedor,
  listarProveedores,
  actualizarProveedor,
  cambiarEstadoProveedor
} = require('../servicios/proveedores.servicio');
const { validarCambioDeEstado } = require('../servicios/validaciones');
const capturarErrores = require('../middlewares/capturarErrores');
const { sinAccesoAEmpresa, SIN_ACCESO } = require('./acceso');
const rutasCai = require('./cai.rutas');

const router = express.Router();

// El código y el RTN no se repiten dentro de la empresa (decisión de la
// autora, 15/12/2026). La base dice cuál se repitió por el nombre de la regla.
const REPETIDOS = [
  { regla: 'uq_proveedores_codigo_empresa', mensaje: 'Ese código ya está registrado en esta empresa' },
  { regla: 'uq_proveedores_rtn_empresa', mensaje: 'Ese RTN o NIT ya está registrado en esta empresa' }
];

function mensajeDeRepetido(error) {
  if (error.code !== '23505') return null;
  const repetido = REPETIDOS.find((r) => (error.message || '').includes(r.regla));
  return repetido ? repetido.mensaje : null;
}

// Lo común de crear y editar: valida, revisa el acceso y traduce el resultado.
function guardarCon(guardar, { estadoOk, fallo }) {
  return capturarErrores(async (req, res) => {
    const errorDeValidacion = validarProveedor(req.body);
    if (errorDeValidacion) {
      return res.status(400).json({ error: errorDeValidacion });
    }

    if (sinAccesoAEmpresa(req, req.body.empresa_id)) {
      return res.status(403).json({ error: SIN_ACCESO });
    }

    const { data, error } = await guardar(req);

    if (error) {
      const repetido = mensajeDeRepetido(error);
      return repetido
        ? res.status(409).json({ error: repetido })
        : res.status(500).json({ error: fallo });
    }

    if (!data) {
      return res.status(404).json({ error: 'Proveedor no encontrado' });
    }

    res.status(estadoOk).json(data);
  });
}

router.post('/', guardarCon((req) => crearProveedor(req.body), {
  estadoOk: 201,
  fallo: 'No se pudo registrar el proveedor'
}));

router.put('/:id', guardarCon((req) => actualizarProveedor(req.params.id, req.body), {
  estadoOk: 200,
  fallo: 'No se pudo actualizar el proveedor'
}));

router.get('/', capturarErrores(async (req, res) => {
  const { empresa_id, incluir_inactivos } = req.query;

  if (!empresa_id) {
    return res.status(400).json({ error: 'La empresa es obligatoria' });
  }

  if (sinAccesoAEmpresa(req, empresa_id)) {
    return res.status(403).json({ error: SIN_ACCESO });
  }

  const { data, error } = await listarProveedores(empresa_id, { incluirInactivos: incluir_inactivos === 'true' });

  if (error) {
    return res.status(500).json({ error: 'No se pudieron obtener los proveedores' });
  }

  res.json(data);
}));

// Nada se borra: se desactiva y se puede volver a activar (decisión de la
// autora, 15/12/2026). La Gerente y la Analista pueden.
router.patch('/:id/estado', capturarErrores(async (req, res) => {
  const errorDeValidacion = validarCambioDeEstado(req.body, 'el proveedor');
  if (errorDeValidacion) {
    return res.status(400).json({ error: errorDeValidacion });
  }

  const { empresa_id, activo } = req.body;
  if (sinAccesoAEmpresa(req, empresa_id)) {
    return res.status(403).json({ error: SIN_ACCESO });
  }

  const { data, error } = await cambiarEstadoProveedor(req.params.id, empresa_id, activo);

  if (error) {
    return res.status(500).json({ error: 'No se pudo cambiar el estado del proveedor' });
  }

  if (!data) {
    return res.status(404).json({ error: 'Proveedor no encontrado' });
  }

  res.json(data);
}));

// Su tabla de CAI: /api/proveedores/:proveedorId/cai/...
router.use('/:proveedorId/cai', rutasCai);

module.exports = router;
