// Cómo se muestran los datos que vienen de la base, igual en todas las listas.

// Quién registró un movimiento: su nombre o, si no tiene, su correo.
function nombreDeUsuario(usuario) {
  return usuario ? (usuario.nombre || usuario.email) : null;
}

// 2026-12-15 → 15/12/2026, como se escriben las fechas en Honduras.
function fechaCorta(fechaISO) {
  const [anio, mes, dia] = fechaISO.split('-');
  return `${dia}/${mes}/${anio}`;
}

module.exports = { nombreDeUsuario, fechaCorta };
