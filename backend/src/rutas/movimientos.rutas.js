// Rutas de notas de crédito y recargos de una factura:
//   GET  /api/facturas/:facturaId/movimientos
//   POST /api/facturas/:facturaId/recargos
//   POST /api/facturas/:facturaId/notas-credito
//   POST /api/facturas/:facturaId/(recargos|notas-credito)/:movimientoId/anular
// La Gerente y la Analista pueden: basta con pertenecer a la empresa.
// Quién registra o anula sale de la sesión.
const express = require('express');
const {
  validarRecargo,
  validarNotaCredito,
  registrarRecargo,
  registrarNotaCredito,
  anularMovimiento,
  listarMovimientos
} = require('../servicios/movimientos.servicio');
const { validarAnulacion } = require('../servicios/validaciones');
const capturarErrores = require('../middlewares/capturarErrores');
const { sinAccesoAEmpresa } = require('./acceso');

const router = express.Router({ mergeParams: true });

const SIN_ACCESO = 'No tiene acceso a esa empresa';
const SIN_MOTIVO = { estado: 400, cuerpo: { error: 'Escriba el motivo de la anulación' } };

// Lo único que cambia entre recargos y notas de crédito: su tipo, sus
// funciones y cómo se le explica cada resultado a la usuaria.
const MOVIMIENTOS = {
  recargos: {
    tipo: 'RECARGO',
    validar: validarRecargo,
    registrar: registrarRecargo,
    falloAlRegistrar: 'No se pudo registrar el recargo',
    falloAlAnular: 'No se pudo anular el recargo',
    anulacion: {
      OK: { estado: 200, cuerpo: { mensaje: 'Recargo anulado' } },
      SIN_MOTIVO,
      NO_EXISTE: { estado: 404, cuerpo: { error: 'El recargo no existe en esta factura' } },
      YA_ANULADO: { estado: 409, cuerpo: { error: 'Este recargo ya está anulado' } },
      DEJA_SALDO_NEGATIVO: {
        estado: 409,
        cuerpo: { error: 'Este recargo ya está pagado: primero anule el pago que lo cubrió' }
      }
    }
  },
  'notas-credito': {
    tipo: 'NOTA_CREDITO',
    validar: validarNotaCredito,
    registrar: registrarNotaCredito,
    repetido: 'Ese número de nota de crédito ya está registrado para este proveedor',
    falloAlRegistrar: 'No se pudo registrar la nota de crédito',
    falloAlAnular: 'No se pudo anular la nota de crédito',
    anulacion: {
      OK: { estado: 200, cuerpo: { mensaje: 'Nota de crédito anulada' } },
      SIN_MOTIVO,
      NO_EXISTE: { estado: 404, cuerpo: { error: 'La nota de crédito no existe en esta factura' } },
      YA_ANULADO: { estado: 409, cuerpo: { error: 'Esta nota de crédito ya está anulada' } }
    }
  }
};

// P0001 son las reglas de la base (saldo, factura anulada…): su mensaje ya
// está escrito para la usuaria.
function respuestaDeErrorAlRegistrar(error, movimiento) {
  if (error.code === '23505' && movimiento.repetido) return { estado: 409, error: movimiento.repetido };
  if (error.code === 'P0001') return { estado: 400, error: error.message };
  if (error.code === '22P02') return { estado: 400, error: 'Los datos no son válidos' };
  return { estado: 500, error: movimiento.falloAlRegistrar };
}

function registrarEn(movimiento) {
  return capturarErrores(async (req, res) => {
    const errorDeValidacion = movimiento.validar(req.body);
    if (errorDeValidacion) {
      return res.status(400).json({ error: errorDeValidacion });
    }

    if (sinAccesoAEmpresa(req, req.body.empresa_id)) {
      return res.status(403).json({ error: SIN_ACCESO });
    }

    const { data, error } = await movimiento.registrar(req.params.facturaId, req.body, req.usuario.id);

    if (error) {
      const { estado, error: mensaje } = respuestaDeErrorAlRegistrar(error, movimiento);
      return res.status(estado).json({ error: mensaje });
    }

    res.status(201).json(data);
  });
}

function anularEn(movimiento) {
  return capturarErrores(async (req, res) => {
    const errorDeValidacion = validarAnulacion(req.body);
    if (errorDeValidacion) {
      return res.status(400).json({ error: errorDeValidacion });
    }

    if (sinAccesoAEmpresa(req, req.body.empresa_id)) {
      return res.status(403).json({ error: SIN_ACCESO });
    }

    const { resultado, error } = await anularMovimiento({
      tipo: movimiento.tipo,
      movimientoId: req.params.movimientoId,
      facturaId: req.params.facturaId,
      empresaId: req.body.empresa_id,
      usuarioId: req.usuario.id,
      motivo: req.body.motivo
    });

    const fallo = { estado: 500, cuerpo: { error: movimiento.falloAlAnular } };
    const respuesta = (!error && movimiento.anulacion[resultado]) || fallo;
    res.status(respuesta.estado).json(respuesta.cuerpo);
  });
}

router.get('/movimientos', capturarErrores(async (req, res) => {
  const { empresa_id } = req.query;

  if (!empresa_id) {
    return res.status(400).json({ error: 'La empresa es obligatoria' });
  }

  if (sinAccesoAEmpresa(req, empresa_id)) {
    return res.status(403).json({ error: SIN_ACCESO });
  }

  const { data, error } = await listarMovimientos(req.params.facturaId, empresa_id);

  if (error) {
    return res.status(500).json({ error: 'No se pudieron obtener las notas de crédito y recargos' });
  }

  res.json(data);
}));

for (const [ruta, movimiento] of Object.entries(MOVIMIENTOS)) {
  router.post(`/${ruta}`, registrarEn(movimiento));
  router.post(`/${ruta}/:movimientoId/anular`, anularEn(movimiento));
}

module.exports = router;
