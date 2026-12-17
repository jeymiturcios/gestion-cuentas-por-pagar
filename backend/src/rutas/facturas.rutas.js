const express = require('express');
const {
  validarFactura,
  crearFactura,
  listarFacturas,
  anularFactura
} = require('../servicios/facturas.servicio');
const capturarErrores = require('../middlewares/capturarErrores');
const { sinAccesoAEmpresa } = require('./acceso');
const { rutaDeAnular } = require('./anulacion');
const rutasMovimientos = require('./movimientos.rutas');
const rutasAdjuntos = require('./adjuntos.rutas');

const router = express.Router();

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

  if (error && error.code === 'PROVEEDOR_INACTIVO') {
    return res.status(400).json({ error: 'El proveedor está desactivado: actívelo para registrarle facturas' });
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
// basta con pertenecer a la empresa.
router.post('/:id/anular', rutaDeAnular({
  anular: (parametros, datos) => anularFactura({ facturaId: parametros.id, ...datos }),
  respuestas: {
    OK: { estado: 200, cuerpo: { mensaje: 'Factura anulada' } },
    NO_EXISTE: { estado: 404, cuerpo: { error: 'La factura no existe en esta empresa' } },
    YA_ANULADA: { estado: 409, cuerpo: { error: 'Esta factura ya está anulada' } },
    TIENE_MOVIMIENTOS: {
      estado: 409,
      cuerpo: { error: 'Primero anule los pagos, notas de crédito y recargos de esta factura' }
    }
  },
  falloAlAnular: 'No se pudo anular la factura'
}));

// Notas de crédito, recargos y archivos de una factura: /api/facturas/:facturaId/...
// Van dentro de este router para que la sesión se revise una sola vez.
router.use('/:facturaId', rutasMovimientos);
router.use('/:facturaId', rutasAdjuntos);

module.exports = router;
