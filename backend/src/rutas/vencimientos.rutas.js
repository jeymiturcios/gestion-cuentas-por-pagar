const express = require('express');
const { listarVencimientos } = require('../servicios/vencimientos.servicio');
const { hoyEnHonduras } = require('../servicios/fechas');
const capturarErrores = require('../middlewares/capturarErrores');
const { sinAccesoAEmpresa, SIN_ACCESO } = require('./acceso');

const router = express.Router();

// La fecha de corte es hoy: la pone el servidor, no el navegador.
router.get('/', capturarErrores(async (req, res) => {
  const { empresa_id } = req.query;

  if (!empresa_id) {
    return res.status(400).json({ error: 'La empresa es obligatoria' });
  }

  if (sinAccesoAEmpresa(req, empresa_id)) {
    return res.status(403).json({ error: SIN_ACCESO });
  }

  const { data, error } = await listarVencimientos(empresa_id, hoyEnHonduras());

  if (error) {
    return res.status(500).json({ error: 'No se pudieron obtener los vencimientos' });
  }

  res.json(data);
}));

module.exports = router;
