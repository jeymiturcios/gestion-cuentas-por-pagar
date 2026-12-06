const express = require('express');
const cors = require('cors');
const rutasProveedores = require('./rutas/proveedores.rutas');
const rutasEmpresas = require('./rutas/empresas.rutas');
const verificarSesion = require('./middlewares/verificarSesion');
const manejarErrores = require('./middlewares/manejadorErrores');
const capturarErrores= require('./middlewares/capturarErrores');


const NOMBRE_SERVICIO = 'cuentas-por-pagar-api';

const app = express();

app.disable('x-powered-by');


app.use(cors());
app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({
    estado: 'ok',
    servicio: NOMBRE_SERVICIO,
    version: process.env.npm_package_version || '0.1.0',
    fecha: new Date().toISOString()
  });
});

// Datos publicos que el navegador necesita para iniciar sesion con Supabase Auth.
// La llave anonima es publica por diseno: lo que protege los datos son las politicas RLS.
app.get('/api/config', (req, res) => {
  const { SUPABASE_URL, SUPABASE_ANON_KEY } = process.env;

  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    return res.status(503).json({ error: 'Configuracion incompleta' });
  }

  res.json({ supabaseUrl: SUPABASE_URL, supabaseAnonKey: SUPABASE_ANON_KEY });
});

app.use('/api/empresas', capturarErrores(verificarSesion), rutasEmpresas);
app.use('/api/proveedores', capturarErrores(verificarSesion), rutasProveedores);

app.use((req, res) => {
  res.status(404).json({
    error: 'Ruta no encontrada',
    ruta: req.originalUrl
  });
});

app.use(manejarErrores);

module.exports = app;
