const express = require('express');
const { obtenerResumen } = require('../servicios/resumen.servicio');
const { rutaDeLectura } = require('./lectura');

const router = express.Router();

router.get('/', rutaDeLectura(obtenerResumen, 'No se pudo obtener el resumen'));

module.exports = router;
