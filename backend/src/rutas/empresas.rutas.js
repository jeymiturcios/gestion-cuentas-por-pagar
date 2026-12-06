const express = require('express');
const capturarErrores = require('../middlewares/capturarErrores');
const { listarEmpresasDe } = require('../servicios/empresas.servicio');

const router = express.Router();

router.get('/', capturarErrores(async (req, res) => {
  const { data, error } = await listarEmpresasDe(req.usuario.empresas);

  if (error) {
    return res.status(500).json({ error: 'No se pudieron obtener las empresas' });
  }

  res.json(data);
}));

module.exports = router;
