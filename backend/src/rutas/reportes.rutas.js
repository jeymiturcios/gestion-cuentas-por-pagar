const express = require('express');
const {
  validarEstadoDeCuenta,
  obtenerEstadoDeCuenta,
  obtenerBalances,
  obtenerPendientes
} = require('../servicios/reportes.servicio');
const { estadoDeCuentaEnExcel } = require('../servicios/reportes.excel');
const { hoyEnHonduras } = require('../servicios/fechas');
const capturarErrores = require('../middlewares/capturarErrores');
const { revisarEmpresa, rutaDeLectura } = require('./lectura');

const TIPO_EXCEL = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const router = express.Router();

router.get('/balances', rutaDeLectura(obtenerBalances, 'No se pudo obtener el balance por proveedor'));
router.get('/pendientes', rutaDeLectura(obtenerPendientes, 'No se pudieron obtener las facturas pendientes'));

// El nombre del archivo lleva el código del proveedor: solo letras, números y guiones.
function nombreDelExcel(estado) {
  const codigo = estado.proveedor.codigo.replace(/[^A-Za-z0-9-]/g, '');
  return 'estado-de-cuenta-' + codigo + '-' + estado.fecha_corte + '.xlsx';
}

async function enviarExcel(res, estado) {
  const archivo = await estadoDeCuentaEnExcel(estado);
  res.set('Content-Type', TIPO_EXCEL);
  res.set('Content-Disposition', 'attachment; filename="' + nombreDelExcel(estado) + '"');
  res.send(Buffer.from(archivo));
}

// La fecha de corte la elige la usuaria (para sacar el de un mes anterior);
// si no la manda, es hoy. Con formato=xlsx se descarga en Excel.
router.get('/estado-cuenta', capturarErrores(async (req, res) => {
  const problema = revisarEmpresa(req);
  if (problema) {
    return res.status(problema.estado).json({ error: problema.error });
  }

  const errorDeValidacion = validarEstadoDeCuenta(req.query);
  if (errorDeValidacion) {
    return res.status(400).json({ error: errorDeValidacion });
  }

  const { empresa_id, proveedor_id, fecha_corte = hoyEnHonduras(), formato } = req.query;
  const { data, error } = await obtenerEstadoDeCuenta(empresa_id, proveedor_id, fecha_corte);

  if (error && error.code === 'NO_EXISTE') {
    return res.status(404).json({ error: 'El proveedor no existe en esta empresa' });
  }

  if (error) {
    return res.status(500).json({ error: 'No se pudo obtener el estado de cuenta' });
  }

  if (formato === 'xlsx') {
    return enviarExcel(res, data);
  }

  res.json(data);
}));

module.exports = router;
