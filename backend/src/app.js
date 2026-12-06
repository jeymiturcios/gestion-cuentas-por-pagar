const express = require('express');
const cors = require('cors');
const rutasProveedores = require('./rutas/proveedores.rutas');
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

app.use('/api/proveedores', capturarErrores(verificarSesion), rutasProveedores);

app.use((req, res) => {
  res.status(404).json({
    error: 'Ruta no encontrada',
    ruta: req.originalUrl
  });
});

app.use(manejarErrores);

module.exports = app;
