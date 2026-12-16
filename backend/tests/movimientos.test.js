const request = require('supertest');

jest.mock('../src/supabase', () => ({
  from: jest.fn(),
  rpc: jest.fn(),
  auth: { getUser: jest.fn() }
}));

const supabase = require('../src/supabase');
const app = require('../src/app');

const SESION = { Authorization: 'Bearer token-valido' };
const BASE = '/api/facturas/factura-1';

let respuestas;
let filtros;

function membresias() {
  return {
    select: () => ({
      eq: () => ({
        eq: () => Promise.resolve({ data: [{ empresa_id: 'empresa-1' }], error: null })
      })
    })
  };
}

// Consulta de recargos o notas de crédito: guarda los filtros de cada tabla.
function consultaDe(tabla) {
  const q = {
    select: () => q,
    eq: (columna, valor) => { filtros[tabla].push([columna, valor]); return q; },
    order: () => Promise.resolve(respuestas[tabla])
  };
  return q;
}

// Un interés por pago atrasado (decisión 10 de la cliente).
const recargoValido = {
  empresa_id: 'empresa-1',
  fecha: '2026-12-13',
  tipo: 'INTERES',
  concepto: '  Pago atrasado  ',
  monto: 100
};

// Una nota de crédito ligada a la factura (decisión 11 de la cliente).
const notaValida = {
  empresa_id: 'empresa-1',
  numero: '  NC-0001  ',
  fecha: '2026-12-13',
  motivo: '  Descuento por volumen  ',
  monto: 250
};

beforeEach(() => {
  respuestas = {
    recargos: { data: [], error: null },
    notas_credito: { data: [], error: null }
  };
  filtros = { recargos: [], notas_credito: [] };

  supabase.from.mockReset();
  supabase.rpc.mockReset();
  supabase.rpc.mockResolvedValue({ data: 'movimiento-1', error: null });
  supabase.auth.getUser.mockReset();
  supabase.auth.getUser.mockResolvedValue({
    data: { user: { id: 'usuaria-1', email: 'analista.demo@example.com' } },
    error: null
  });
  supabase.from.mockImplementation((tabla) =>
    tabla === 'empresa_usuarios' ? membresias() : consultaDe(tabla)
  );
});

describe('POST /api/facturas/:id/recargos', () => {
  it('registra el recargo en la factura de la URL con la usuaria de la sesión', async () => {
    const respuesta = await request(app).post(BASE + '/recargos').set(SESION)
      .send({ ...recargoValido, usuario_id: 'otra-usuaria', factura_id: 'otra-factura' });

    expect(respuesta.statusCode).toBe(201);
    expect(respuesta.body).toEqual({ id: 'movimiento-1' });
    expect(supabase.rpc).toHaveBeenCalledWith('registrar_recargo', {
      p_empresa_id: 'empresa-1',
      p_factura_id: 'factura-1',
      p_fecha: '2026-12-13',
      p_tipo: 'INTERES',
      p_concepto: 'Pago atrasado',
      p_monto: 100,
      p_usuario_id: 'usuaria-1'
    });
  });

  it('un concepto vacío se guarda como vacío', async () => {
    await request(app).post(BASE + '/recargos').set(SESION).send({ ...recargoValido, concepto: '   ' });

    expect(supabase.rpc.mock.calls[0][1].p_concepto).toBeNull();
  });

  it('responde 403 en una empresa ajena, sin llegar a la base', async () => {
    const respuesta = await request(app).post(BASE + '/recargos').set(SESION)
      .send({ ...recargoValido, empresa_id: 'empresa-ajena' });

    expect(respuesta.statusCode).toBe(403);
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it.each([
    [{ empresa_id: undefined }, 'La empresa es obligatoria'],
    [{ fecha: '13/12/2026' }, 'La fecha no es válida'],
    [{ tipo: 'MULTA' }, 'El tipo debe ser interés o recargo'],
    [{ monto: 0 }, 'El monto debe ser mayor que cero'],
    [{ monto: -10 }, 'El monto debe ser mayor que cero'],
    [{ monto: '100' }, 'El monto debe ser mayor que cero'],
    [{ monto: 10.005 }, 'El monto puede tener hasta 2 decimales']
  ])('responde 400 con %o, sin llegar a la base', async (cambio, mensaje) => {
    const respuesta = await request(app).post(BASE + '/recargos').set(SESION).send({ ...recargoValido, ...cambio });

    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.body.error).toBe(mensaje);
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it('responde 400 con el mensaje de la base si rompe una regla', async () => {
    supabase.rpc.mockResolvedValue({
      data: null,
      error: { code: 'P0001', message: 'La factura 000-001-01-00000102 está anulada' }
    });

    const respuesta = await request(app).post(BASE + '/recargos').set(SESION).send(recargoValido);

    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.body.error).toBe('La factura 000-001-01-00000102 está anulada');
  });

  it('responde 400 si el id de la factura no es válido', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: '22P02', message: 'invalid input syntax for type uuid' } });

    const respuesta = await request(app).post(BASE + '/recargos').set(SESION).send(recargoValido);

    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.body.error).toBe('Los datos no son válidos');
  });

  it('responde 500 sin mostrar el error técnico si falla la base', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: 'XX000', message: 'detalle interno' } });

    const respuesta = await request(app).post(BASE + '/recargos').set(SESION).send(recargoValido);

    expect(respuesta.statusCode).toBe(500);
    expect(respuesta.body.error).toBe('No se pudo registrar el recargo');
  });
});

describe('POST /api/facturas/:id/notas-credito', () => {
  it('registra la nota sin proveedor ni saldo del navegador: los pone la base', async () => {
    const respuesta = await request(app).post(BASE + '/notas-credito').set(SESION)
      .send({ ...notaValida, proveedor_id: 'otro-proveedor', saldo: 999999, usuario_id: 'otra-usuaria' });

    expect(respuesta.statusCode).toBe(201);
    expect(respuesta.body).toEqual({ id: 'movimiento-1' });
    expect(supabase.rpc).toHaveBeenCalledWith('registrar_nota_credito', {
      p_empresa_id: 'empresa-1',
      p_factura_id: 'factura-1',
      p_numero: 'NC-0001',
      p_fecha: '2026-12-13',
      p_motivo: 'Descuento por volumen',
      p_monto: 250,
      p_usuario_id: 'usuaria-1'
    });
  });

  it('responde 403 en una empresa ajena, sin llegar a la base', async () => {
    const respuesta = await request(app).post(BASE + '/notas-credito').set(SESION)
      .send({ ...notaValida, empresa_id: 'empresa-ajena' });

    expect(respuesta.statusCode).toBe(403);
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it.each([
    [{ empresa_id: undefined }, 'La empresa es obligatoria'],
    [{ numero: '   ' }, 'Escriba el número de la nota de crédito'],
    [{ fecha: '2026-13' }, 'La fecha no es válida'],
    [{ motivo: '' }, 'Escriba el motivo de la nota de crédito'],
    [{ motivo: '   ' }, 'Escriba el motivo de la nota de crédito'],
    [{ monto: 0 }, 'El monto debe ser mayor que cero'],
    [{ monto: 0.001 }, 'El monto puede tener hasta 2 decimales']
  ])('responde 400 con %o, sin llegar a la base', async (cambio, mensaje) => {
    const respuesta = await request(app).post(BASE + '/notas-credito').set(SESION).send({ ...notaValida, ...cambio });

    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.body.error).toBe(mensaje);
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it('responde 409 si el número ya está registrado para el proveedor', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: '23505' } });

    const respuesta = await request(app).post(BASE + '/notas-credito').set(SESION).send(notaValida);

    expect(respuesta.statusCode).toBe(409);
    expect(respuesta.body.error).toBe('Ese número de nota de crédito ya está registrado para este proveedor');
  });

  it('responde 400 si la nota supera el saldo', async () => {
    supabase.rpc.mockResolvedValue({
      data: null,
      error: { code: 'P0001', message: 'La nota de crédito supera el saldo de la factura 000-001-01-00000102' }
    });

    const respuesta = await request(app).post(BASE + '/notas-credito').set(SESION).send(notaValida);

    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.body.error).toBe('La nota de crédito supera el saldo de la factura 000-001-01-00000102');
  });

  it('responde 500 sin mostrar el error técnico si falla la base', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: 'XX000', message: 'detalle interno' } });

    const respuesta = await request(app).post(BASE + '/notas-credito').set(SESION).send(notaValida);

    expect(respuesta.statusCode).toBe(500);
    expect(respuesta.body.error).toBe('No se pudo registrar la nota de crédito');
  });
});

describe('POST /api/facturas/:id/(recargos|notas-credito)/:movimiento/anular', () => {
  const anulacion = { empresa_id: 'empresa-1', motivo: '  Importe equivocado  ' };

  it.each([
    ['recargos', 'RECARGO', 'Recargo anulado'],
    ['notas-credito', 'NOTA_CREDITO', 'Nota de crédito anulada']
  ])('anula en %s con la usuaria de la sesión', async (ruta, tipo, mensaje) => {
    supabase.rpc.mockResolvedValue({ data: 'OK', error: null });

    const respuesta = await request(app).post(`${BASE}/${ruta}/movimiento-9/anular`).set(SESION)
      .send({ ...anulacion, usuario_id: 'otra-usuaria' });

    expect(respuesta.statusCode).toBe(200);
    expect(respuesta.body).toEqual({ mensaje });
    expect(supabase.rpc).toHaveBeenCalledWith('anular_movimiento', {
      p_tipo: tipo,
      p_movimiento_id: 'movimiento-9',
      p_factura_id: 'factura-1',
      p_empresa_id: 'empresa-1',
      p_usuario_id: 'usuaria-1',
      p_motivo: 'Importe equivocado'
    });
  });

  it.each([
    [{ motivo: '   ' }, 'Escriba el motivo de la anulación'],
    [{ motivo: undefined }, 'Escriba el motivo de la anulación'],
    [{ empresa_id: undefined }, 'La empresa es obligatoria']
  ])('responde 400 con %o, sin llegar a la base', async (cambio, mensaje) => {
    const respuesta = await request(app).post(BASE + '/recargos/movimiento-9/anular').set(SESION)
      .send({ ...anulacion, ...cambio });

    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.body.error).toBe(mensaje);
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it('responde 403 en una empresa ajena, sin llegar a la base', async () => {
    const respuesta = await request(app).post(BASE + '/notas-credito/movimiento-9/anular').set(SESION)
      .send({ ...anulacion, empresa_id: 'empresa-ajena' });

    expect(respuesta.statusCode).toBe(403);
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ['recargos', 'NO_EXISTE', 404, 'El recargo no existe en esta factura'],
    ['recargos', 'YA_ANULADO', 409, 'Este recargo ya está anulado'],
    ['recargos', 'DEJA_SALDO_NEGATIVO', 409, 'Este recargo ya está pagado: primero anule el pago que lo cubrió'],
    ['notas-credito', 'NO_EXISTE', 404, 'La nota de crédito no existe en esta factura'],
    ['notas-credito', 'YA_ANULADO', 409, 'Esta nota de crédito ya está anulada']
  ])('en %s traduce %s en %i', async (ruta, codigo, estado, mensaje) => {
    supabase.rpc.mockResolvedValue({ data: codigo, error: null });

    const respuesta = await request(app).post(`${BASE}/${ruta}/movimiento-9/anular`).set(SESION).send(anulacion);

    expect(respuesta.statusCode).toBe(estado);
    expect(respuesta.body.error).toBe(mensaje);
  });

  it('un id que no es válido responde que no existe', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: '22P02', message: 'invalid input syntax for type uuid' } });

    const respuesta = await request(app).post(BASE + '/notas-credito/no-es-uuid/anular').set(SESION).send(anulacion);

    expect(respuesta.statusCode).toBe(404);
    expect(respuesta.body.error).toBe('La nota de crédito no existe en esta factura');
  });

  it.each([
    [{ data: null, error: { code: 'XX000', message: 'detalle interno' } }],
    [{ data: 'CODIGO_DESCONOCIDO', error: null }]
  ])('responde 500 sin mostrar el error técnico (%o)', async (resultadoDeLaBase) => {
    supabase.rpc.mockResolvedValue(resultadoDeLaBase);

    const respuesta = await request(app).post(BASE + '/recargos/movimiento-9/anular').set(SESION).send(anulacion);

    expect(respuesta.statusCode).toBe(500);
    expect(respuesta.body.error).toBe('No se pudo anular el recargo');
  });
});

describe('GET /api/facturas/:id/movimientos', () => {
  it('responde 401 sin sesión', async () => {
    const respuesta = await request(app).get(BASE + '/movimientos?empresa_id=empresa-1');

    expect(respuesta.statusCode).toBe(401);
    expect(supabase.from).not.toHaveBeenCalledWith('recargos');
  });

  it('revisa la sesión una sola vez por pedido', async () => {
    await request(app).get(BASE + '/movimientos?empresa_id=empresa-1').set(SESION);

    expect(supabase.auth.getUser).toHaveBeenCalledTimes(1);
  });

  it('responde 400 sin empresa', async () => {
    const respuesta = await request(app).get(BASE + '/movimientos').set(SESION);

    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.body.error).toBe('La empresa es obligatoria');
  });

  it('responde 403 en una empresa ajena, sin consultar', async () => {
    const respuesta = await request(app).get(BASE + '/movimientos?empresa_id=empresa-ajena').set(SESION);

    expect(respuesta.statusCode).toBe(403);
    expect(supabase.from).not.toHaveBeenCalledWith('recargos');
    expect(supabase.from).not.toHaveBeenCalledWith('notas_credito');
  });

  it('lista los recargos y las notas de la factura, con quién los registró', async () => {
    respuestas.recargos = {
      data: [{
        id: 'recargo-1', fecha: '2026-12-13', tipo: 'INTERES', concepto: 'Pago atrasado', monto: '100.00',
        anulado_at: null, motivo_anulacion: null,
        registrado_por: { nombre: 'Analista Demo', email: 'analista.demo@example.com' }
      }],
      error: null
    };
    respuestas.notas_credito = {
      data: [{
        id: 'nota-1', numero: 'NC-0001', fecha: '2026-12-13', motivo: 'Descuento', monto: '250.00',
        anulado_at: '2026-12-13T10:00:00Z', motivo_anulacion: 'Importe equivocado',
        registrado_por: { nombre: '', email: 'gerente.demo@example.com' }
      }],
      error: null
    };

    const respuesta = await request(app).get(BASE + '/movimientos?empresa_id=empresa-1').set(SESION);

    expect(respuesta.statusCode).toBe(200);
    for (const tabla of ['recargos', 'notas_credito']) {
      expect(filtros[tabla]).toContainEqual(['factura_id', 'factura-1']);
      expect(filtros[tabla]).toContainEqual(['empresa_id', 'empresa-1']);
    }
    expect(respuesta.body).toEqual({
      recargos: [{
        id: 'recargo-1', fecha: '2026-12-13', tipo: 'INTERES', concepto: 'Pago atrasado', monto: 100,
        anulado_at: null, motivo_anulacion: null, registrado_por: 'Analista Demo'
      }],
      notas_credito: [{
        id: 'nota-1', numero: 'NC-0001', fecha: '2026-12-13', motivo: 'Descuento', monto: 250,
        anulado_at: '2026-12-13T10:00:00Z', motivo_anulacion: 'Importe equivocado',
        registrado_por: 'gerente.demo@example.com'
      }]
    });
  });

  it.each(['recargos', 'notas_credito'])('responde 500 si falla la consulta de %s', async (tabla) => {
    respuestas[tabla] = { data: null, error: { message: 'falla' } };

    const respuesta = await request(app).get(BASE + '/movimientos?empresa_id=empresa-1').set(SESION);

    expect(respuesta.statusCode).toBe(500);
    expect(respuesta.body.error).toBe('No se pudieron obtener las notas de crédito y recargos');
  });
});
