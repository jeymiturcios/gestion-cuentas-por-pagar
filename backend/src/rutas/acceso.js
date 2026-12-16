// Regla de acceso que comparten todas las rutas: la usuaria solo puede
// trabajar con las empresas que verificarSesion encontró en sus membresías.
function sinAccesoAEmpresa(req, empresaId) {
  return !req.usuario.empresas.includes(empresaId);
}

const SIN_ACCESO = 'No tiene acceso a esa empresa';

module.exports = { sinAccesoAEmpresa, SIN_ACCESO };
