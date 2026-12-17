const capturarErrores = require('../middlewares/capturarErrores');
const { hoyEnHonduras } = require('../servicios/fechas');
const { sinAccesoAEmpresa, SIN_ACCESO } = require('./acceso');

// La empresa tiene que venir y ser una a la que la usuaria tiene acceso.
// En un GET viene en la dirección; en un POST, en el cuerpo.
// Devuelve { estado, error } si no se puede seguir, o null si se puede.
function revisarEmpresa(req, empresaId = req.query.empresa_id) {
  if (!empresaId) return { estado: 400, error: 'La empresa es obligatoria' };
  if (sinAccesoAEmpresa(req, empresaId)) return { estado: 403, error: SIN_ACCESO };
  return null;
}

// Ruta GET que lee datos de una empresa con la fecha de hoy como corte
// (Vencimientos, Inicio, Reportes). La fecha la pone el servidor, no el navegador.
// leer(empresaId, fechaCorte) devuelve { data, error }.
function rutaDeLectura(leer, falloAlLeer) {
  return capturarErrores(async (req, res) => {
    const problema = revisarEmpresa(req);
    if (problema) {
      return res.status(problema.estado).json({ error: problema.error });
    }

    const { data, error } = await leer(req.query.empresa_id, hoyEnHonduras());

    if (error) {
      return res.status(500).json({ error: falloAlLeer });
    }

    res.json(data);
  });
}

module.exports = { revisarEmpresa, rutaDeLectura };
