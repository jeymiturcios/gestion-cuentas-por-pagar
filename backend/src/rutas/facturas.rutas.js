const express = require('express');
const {
  validarFactura,
  crearFactura,
  listarFacturas,
  anularFactura
} = require('../servicios/facturas.servicio');
const { validarAnulacion } = require('../servicios/validaciones');
const capturarErrores = require('../middlewares/capturarErrores');
const { sinAccesoAEmpresa } = require('./acceso');
const rutasMovimientos = require('./movimientos.rutas');

const router = express.Router();

// Cómo se le explica a la usuaria cada resultado de anular_factura.
const RESPUESTAS_ANULACION = {
  OK: { estado: 200, cuerpo: { mensaje: 'Factura anulada' } },
  SIN_MOTIVO: { estado: 400, cuerpo: { error: 'Escriba el motivo de la anulación' } },
  NO_EXISTE: { estado: 404, cuerpo: { error: 'La factura no existe en esta empresa' } },
  YA_ANULADA: { estado: 409, cuerpo: { error: 'Esta factura ya está anulada' } },
  TIENE_MOVIMIENTOS: {
    estado: 409,
    cuerpo: { error: 'Primero anule los pagos, notas de crédito y recargos de esta factura' }
  }
};
const FALLO_AL_ANULAR = { estado: 500, cuerpo: { error: 'No se pudo anular la factura' } };

router.get('/', capturarErrores(async (req, res) => {
  const { empresa_id, proveedor_id, con_saldo } = req.query;

  if (!empresa_id) {
    return res.status(400).json({ error: 'La empresa es obligatoria' });
  }

  if (sinAccesoAEmpresa(req, empresa_id)) {
    return res.status(403).json({ error: 'No tiene acceso a esa empresa' });
  }

  const { data, error } = await listarFacturas(empresa_id, {
    proveedorId: proveedor_id,
    conSaldo: con_saldo === 'true'
  });

  if (error) {
    return res.status(500).json({ error: 'No se pudieron obtener las facturas' });
  }

  res.json(data);
}));

router.post('/', capturarErrores(async (req, res) => {
  const errorDeValidacion = validarFactura(req.body);
  if (errorDeValidacion) {
    return res.status(400).json({ error: errorDeValidacion });
  }

  if (sinAccesoAEmpresa(req, req.body.empresa_id)) {
    return res.status(403).json({ error: 'No tiene acceso a esa empresa' });
  }

  const { data, error } = await crearFactura(req.body);

  if (error && error.code === 'PROVEEDOR') {
    return res.status(400).json({ error: 'El proveedor no existe en esta empresa' });
  }

  if (error && error.code === '23505') {
    return res.status(409).json({ error: 'Esa factura ya está registrada para este proveedor' });
  }

  if (error) {
    return res.status(500).json({ error: 'No se pudo registrar la factura' });
  }

  res.status(201).json(data);
}));

// La Gerente y la Analista pueden anular (decisión de la autora, 10/12/2026):
// basta con pertenecer a la empresa. Quién anula sale de la sesión.
router.post('/:id/anular', capturarErrores(async (req, res) => {
  const errorDeValidacion = validarAnulacion(req.body);
  if (errorDeValidacion) {
    return res.status(400).json({ error: errorDeValidacion });
  }

  if (sinAccesoAEmpresa(req, req.body.empresa_id)) {
    return res.status(403).json({ error: 'No tiene acceso a esa empresa' });
  }

  const { resultado, error } = await anularFactura({
    facturaId: req.params.id,
    empresaId: req.body.empresa_id,
    usuarioId: req.usuario.id,
    motivo: req.body.motivo
  });

  const respuesta = (!error && RESPUESTAS_ANULACION[resultado]) || FALLO_AL_ANULAR;
  res.status(respuesta.estado).json(respuesta.cuerpo);
}));

// Notas de crédito y recargos de una factura: /api/facturas/:facturaId/...
// Van dentro de este router para que la sesión se revise una sola vez.
router.use('/:facturaId', rutasMovimientos);

module.exports = router;
