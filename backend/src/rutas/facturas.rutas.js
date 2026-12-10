const express = require('express');
const {
  validarFactura,
  crearFactura,
  listarFacturas
} = require('../servicios/facturas.servicio');
const capturarErrores = require('../middlewares/capturarErrores');
const { sinAccesoAEmpresa } = require('./acceso');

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

  if (error && error.code === '23505') {
    return res.status(409).json({ error: 'Esa factura ya está registrada para este proveedor' });
  }

  if (error) {
    return res.status(500).json({ error: 'No se pudo registrar la factura' });
  }

  res.status(201).json(data);
}));

module.exports = router;
