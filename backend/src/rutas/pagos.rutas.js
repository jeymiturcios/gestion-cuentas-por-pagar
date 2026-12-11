const express = require('express');
const { validarPago, registrarPago, listarPagos } = require('../servicios/pagos.servicio');
const capturarErrores = require('../middlewares/capturarErrores');
const { sinAccesoAEmpresa } = require('./acceso');

const router = express.Router();

// Cómo se le explica a la usuaria un pago que la base no aceptó.
// P0001 son las reglas de registrar_pago (saldo, moneda, proveedor…):
// su mensaje ya está escrito para la usuaria.
function respuestaDeErrorDePago(error) {
  if (error.code === '23505') return { estado: 409, error: 'Ese cheque o referencia ya fue registrado' };
  if (error.code === 'P0001') return { estado: 400, error: error.message };
  if (error.code === '22P02') return { estado: 400, error: 'Los datos del pago no son válidos' };
  return { estado: 500, error: 'No se pudo registrar el pago' };
}

router.get('/', capturarErrores(async (req, res) => {
  const { empresa_id } = req.query;

  if (!empresa_id) {
    return res.status(400).json({ error: 'La empresa es obligatoria' });
  }

  if (sinAccesoAEmpresa(req, empresa_id)) {
    return res.status(403).json({ error: 'No tiene acceso a esa empresa' });
  }

  const { data, error } = await listarPagos(empresa_id);

  if (error) {
    return res.status(500).json({ error: 'No se pudieron obtener los pagos' });
  }

  res.json(data);
}));

// La Gerente y la Analista pueden registrar pagos (decisión 4 de la cliente):
// basta con pertenecer a la empresa. Quién lo registró sale de la sesión.
router.post('/', capturarErrores(async (req, res) => {
  const errorDeValidacion = validarPago(req.body);
  if (errorDeValidacion) {
    return res.status(400).json({ error: errorDeValidacion });
  }

  if (sinAccesoAEmpresa(req, req.body.empresa_id)) {
    return res.status(403).json({ error: 'No tiene acceso a esa empresa' });
  }

  const { data, error } = await registrarPago(req.body, req.usuario.id);

  if (error) {
    const { estado, error: mensaje } = respuestaDeErrorDePago(error);
    return res.status(estado).json({ error: mensaje });
  }

  res.status(201).json(data);
}));

module.exports = router;
