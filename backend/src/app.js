const express = require('express');
const cors = require('cors');
const rutasProveedores = require('./rutas/proveedores.rutas');
const rutasEmpresas = require('./rutas/empresas.rutas');
const rutasFacturas = require('./rutas/facturas.rutas');
const rutasPagos = require('./rutas/pagos.rutas');
const rutasVencimientos = require('./rutas/vencimientos.rutas');
const rutasResumen = require('./rutas/resumen.rutas');
const rutasReportes = require('./rutas/reportes.rutas');
const verificarSesion = require('./middlewares/verificarSesion');
const manejarErrores = require('./middlewares/manejadorErrores');
const capturarErrores= require('./middlewares/capturarErrores');


const NOMBRE_SERVICIO = 'cuentas-por-pagar-api';

const app = express();

app.disable('x-powered-by');

// El frontend y la API viven en el mismo dominio, asi que el navegador no necesita CORS.
// Solo se autoriza a otro origen si se declara en ORIGENES_PERMITIDOS (separados por coma),
// por ejemplo un frontend de desarrollo en otro puerto.
function origenesPermitidos() {
  return (process.env.ORIGENES_PERMITIDOS || '')
    .split(',')
    .map((origen) => origen.trim())
    .filter(Boolean);
}

app.use(cors({
  origin: (origen, responder) => responder(null, origenesPermitidos().includes(origen))
}));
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
app.use('/api/facturas', capturarErrores(verificarSesion), rutasFacturas);
app.use('/api/pagos', capturarErrores(verificarSesion), rutasPagos);
app.use('/api/vencimientos', capturarErrores(verificarSesion), rutasVencimientos);
app.use('/api/resumen', capturarErrores(verificarSesion), rutasResumen);
app.use('/api/reportes', capturarErrores(verificarSesion), rutasReportes);

app.use((req, res) => {
  res.status(404).json({
    error: 'Ruta no encontrada',
    ruta: req.originalUrl
  });
});

app.use(manejarErrores);

module.exports = app;
