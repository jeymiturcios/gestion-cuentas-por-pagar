const express = require('express');
const { listarVencimientos } = require('../servicios/vencimientos.servicio');
const { rutaDeLectura } = require('./lectura');

const router = express.Router();

router.get('/', rutaDeLectura(listarVencimientos, 'No se pudieron obtener los vencimientos'));

module.exports = router;
