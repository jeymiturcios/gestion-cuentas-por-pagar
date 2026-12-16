// Cómo se muestran los datos que vienen de la base, igual en todas las listas.

// Quién registró un movimiento: su nombre o, si no tiene, su correo.
function nombreDeUsuario(usuario) {
  return usuario ? (usuario.nombre || usuario.email) : null;
}

module.exports = { nombreDeUsuario };
