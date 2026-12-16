const capturarErrores = require('../middlewares/capturarErrores');
const { hoyEnHonduras } = require('../servicios/fechas');
const { sinAccesoAEmpresa, SIN_ACCESO } = require('./acceso');

// Ruta GET que lee datos de una empresa con la fecha de hoy como corte
// (Vencimientos, Inicio, Reportes). La fecha la pone el servidor, no el navegador.
// leer(empresaId, fechaCorte) devuelve { data, error }.
function rutaDeLectura(leer, falloAlLeer) {
  return capturarErrores(async (req, res) => {
    const { empresa_id } = req.query;

    if (!empresa_id) {
      return res.status(400).json({ error: 'La empresa es obligatoria' });
    }

    if (sinAccesoAEmpresa(req, empresa_id)) {
      return res.status(403).json({ error: SIN_ACCESO });
    }

    const { data, error } = await leer(empresa_id, hoyEnHonduras());

    if (error) {
      return res.status(500).json({ error: falloAlLeer });
    }

    res.json(data);
  });
}

module.exports = { rutaDeLectura };
