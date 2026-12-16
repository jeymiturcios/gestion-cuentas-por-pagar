(function () {
  const formulario = document.getElementById('formulario-login');
  const correo = document.getElementById('correo');
  const contrasena = document.getElementById('contrasena');
  const boton = document.getElementById('boton-ingresar');
  const mensaje = document.getElementById('mensaje-login');
  const alternar = document.getElementById('alternar-contrasena');

  function mostrarError(texto) {
    mensaje.textContent = texto;
    mensaje.hidden = false;
  }

  function ocupado(estaOcupado) {
    boton.disabled = estaOcupado;
    boton.querySelector('span').textContent = estaOcupado ? 'Ingresando…' : 'Iniciar sesión';
  }

  alternar.addEventListener('click', function () {
    const visible = contrasena.type === 'text';
    contrasena.type = visible ? 'password' : 'text';
    alternar.setAttribute('aria-pressed', String(!visible));
    alternar.setAttribute('aria-label', visible ? 'Mostrar contraseña' : 'Ocultar contraseña');
  });

  // Si ya hay sesion, no tiene sentido mostrar el formulario.
  window.Sesion.obtenerSesion()
    .then(function (sesion) {
      if (sesion) window.location.replace('/inicio');
    })
    .catch(function () {
      mostrarError('El servicio de inicio de sesión no está disponible. Intente de nuevo en unos minutos.');
    });

  formulario.addEventListener('submit', async function (evento) {
    evento.preventDefault();
    mensaje.hidden = true;

    if (!formulario.checkValidity()) {
      formulario.reportValidity();
      return;
    }

    ocupado(true);
    try {
      const cliente = await window.Sesion.obtenerCliente();
      const { error } = await cliente.auth.signInWithPassword({
        email: correo.value.trim(),
        password: contrasena.value
      });

      if (error) {
        // Mismo mensaje para correo o contraseña: no revela cuál de los dos existe.
        mostrarError('Correo o contraseña incorrectos.');
        contrasena.value = '';
        contrasena.focus();
        ocupado(false);
        return;
      }

      // Sesión nueva, datos nuevos: no se hereda la copia sin conexión de otra cuenta.
      if ('caches' in window) await caches.delete('cxp-datos-v1').catch(function () { /* nada que borrar */ });
      window.location.replace('/inicio');
    } catch (e) {
      mostrarError('No se pudo conectar. Revise su conexión e intente de nuevo.');
      ocupado(false);
    }
  });
})();
