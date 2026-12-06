// Sesion compartida por / (inicio de sesion) y /admin.
// La URL y la llave publica de Supabase llegan desde la API (/api/config),
// asi no quedan escritas en el repositorio y cambian por ambiente.
(function () {
  let clientePrometido = null;

  function obtenerCliente() {
    if (!clientePrometido) {
      clientePrometido = fetch('/api/config', { headers: { Accept: 'application/json' } })
        .then(function (respuesta) {
          if (!respuesta.ok) throw new Error('Configuracion no disponible');
          return respuesta.json();
        })
        .then(function (config) {
          return window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey, {
            auth: { persistSession: true, autoRefreshToken: true }
          });
        })
        .catch(function (error) {
          clientePrometido = null;
          throw error;
        });
    }
    return clientePrometido;
  }

  async function obtenerSesion() {
    const cliente = await obtenerCliente();
    const { data } = await cliente.auth.getSession();
    return data.session;
  }

  async function cerrarSesion() {
    const cliente = await obtenerCliente();
    await cliente.auth.signOut();
  }

  window.Sesion = { obtenerCliente, obtenerSesion, cerrarSesion };
})();
