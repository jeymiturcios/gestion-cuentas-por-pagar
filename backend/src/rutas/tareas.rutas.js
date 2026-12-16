// Tareas que corre Vercel solo, una vez al día (vercel.json → crons):
//   GET /api/tareas/avisos-cai
// Las protege verificarTareaProgramada, no la sesión de una usuaria.
const express = require('express');
const { enviarAvisosCai } = require('../servicios/avisos-cai.servicio');
const capturarErrores = require('../middlewares/capturarErrores');

const router = express.Router();

router.get('/avisos-cai', capturarErrores(async (req, res) => {
  const { data, error } = await enviarAvisosCai();

  if (error) {
    return res.status(500).json({ error: 'No se pudieron revisar los CAI' });
  }

  if (data.correos_fallidos > 0) {
    return res.status(500).json({
      error: 'No se pudieron enviar todos los avisos',
      correos_enviados: data.correos_enviados,
      correos_fallidos: data.correos_fallidos
    });
  }

  res.json({ correos_enviados: data.correos_enviados, proveedores_por_vencer: data.proveedores_por_vencer });
}));

module.exports = router;
