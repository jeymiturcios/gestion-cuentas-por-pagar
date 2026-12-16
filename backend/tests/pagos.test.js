const request = require('supertest');

jest.mock('../src/supabase', () => ({
  from: jest.fn(),
  rpc: jest.fn(),
  auth: { getUser: jest.fn() }
}));

const supabase = require('../src/supabase');
const app = require('../src/app');

const SESION = { Authorization: 'Bearer token-valido' };

let respuestaPagos;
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

function consultaDePagos() {
  const q = {
    select: () => q,
    eq: (columna, valor) => { filtros.push([columna, valor]); return q; },
    order: () => Promise.resolve(respuestaPagos)
  };
  return q;
}

// Un cheque que paga dos facturas (decisión 5 de la cliente).
const pagoValido = {
  empresa_id: 'empresa-1',
  proveedor_id: 'proveedor-1',
  fecha: '2026-12-10',
  moneda: 'HNL',
  forma_pago: 'CHEQUE',
  banco: 'BAC',
  numero_cuenta: '0001-2345',
  referencia: 'CHQ-0001',
  nota: 'Abono de diciembre',
  aplicaciones: [
    { factura_id: 'factura-1', monto: 11500 },
    { factura_id: 'factura-2', monto: 1000 }
  ]
};

beforeEach(() => {
  respuestaPagos = { data: [], error: null };
  filtros = [];

  supabase.from.mockReset();
  supabase.rpc.mockReset();
  supabase.rpc.mockResolvedValue({ data: 'pago-1', error: null });
  supabase.auth.getUser.mockReset();
  supabase.auth.getUser.mockResolvedValue({
    data: { user: { id: 'usuaria-1', email: 'analista.demo@example.com' } },
    error: null
  });
  supabase.from.mockImplementation((tabla) =>
    tabla === 'empresa_usuarios' ? membresias() : consultaDePagos()
  );
});

describe('POST /api/pagos', () => {
  it('registra el pago con la usuaria de la sesión y deja que la base sume el total', async () => {
    const respuesta = await request(app).post('/api/pagos').set(SESION)
      .send({ ...pagoValido, usuario_id: 'otra-usuaria', monto: 1, tipo_cambio: 25 });

    expect(respuesta.statusCode).toBe(201);
    expect(respuesta.body).toEqual({ id: 'pago-1' });
    expect(supabase.rpc).toHaveBeenCalledWith('registrar_pago', {
      p_empresa_id: 'empresa-1',
      p_proveedor_id: 'proveedor-1',
      p_fecha: '2026-12-10',
      p_moneda: 'HNL',
      p_tipo_cambio: 1,
      p_forma_pago: 'CHEQUE',
      p_banco: 'BAC',
      p_numero_cuenta: '0001-2345',
      p_referencia: 'CHQ-0001',
      p_nota: 'Abono de diciembre',
      p_usuario_id: 'usuaria-1',
      p_aplicaciones: [
        { factura_id: 'factura-1', monto: 11500 },
        { factura_id: 'factura-2', monto: 1000 }
      ]
    });
  });

  it('en dólares manda el tipo de cambio recibido', async () => {
    await request(app).post('/api/pagos').set(SESION)
      .send({ ...pagoValido, moneda: 'USD', tipo_cambio: 24.85 });

    expect(supabase.rpc.mock.calls[0][1].p_tipo_cambio).toBe(24.85);
  });

  it('a la base solo llegan la factura y el monto de cada aplicación', async () => {
    await request(app).post('/api/pagos').set(SESION).send({
      ...pagoValido,
      aplicaciones: [{ factura_id: 'factura-1', monto: 50, saldo: 999999, empresa_id: 'empresa-ajena' }]
    });

    expect(supabase.rpc.mock.calls[0][1].p_aplicaciones).toEqual([{ factura_id: 'factura-1', monto: 50 }]);
  });

  it('una nota vacía se guarda como vacía', async () => {
    await request(app).post('/api/pagos').set(SESION).send({ ...pagoValido, nota: '   ' });

    expect(supabase.rpc.mock.calls[0][1].p_nota).toBeNull();
  });

  it('responde 403 en una empresa ajena, sin llegar a la base', async () => {
    const respuesta = await request(app).post('/api/pagos').set(SESION)
      .send({ ...pagoValido, empresa_id: 'empresa-ajena' });

    expect(respuesta.statusCode).toBe(403);
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it.each([
    [{ empresa_id: undefined }, 'La empresa es obligatoria'],
    [{ proveedor_id: undefined }, 'El proveedor es obligatorio'],
    [{ fecha: '10/12/2026' }, 'La fecha del pago no es válida'],
    [{ moneda: 'EUR' }, 'La moneda debe ser lempiras o dólares'],
    [{ moneda: 'USD' }, 'El tipo de cambio es obligatorio para pagos en dólares'],
    [{ forma_pago: 'EFECTIVO' }, 'La forma de pago debe ser cheque o transferencia'],
    [{ banco: 'OTRO' }, 'Elija un banco de la lista'],
    [{ numero_cuenta: '  ' }, 'El número de cuenta es obligatorio'],
    [{ referencia: '   ' }, 'El número de cheque o referencia es obligatorio'],
    [{ aplicaciones: undefined }, 'Elija al menos una factura'],
    [{ aplicaciones: [] }, 'Elija al menos una factura'],
    [{ aplicaciones: [{ factura_id: '', monto: 10 }] }, 'Elija al menos una factura'],
    [{ aplicaciones: [{ factura_id: 'factura-1', monto: 0 }] }, 'Los montos deben ser mayores que cero'],
    [{ aplicaciones: [{ factura_id: 'factura-1', monto: -5 }] }, 'Los montos deben ser mayores que cero'],
    [{ aplicaciones: [{ factura_id: 'factura-1', monto: '100' }] }, 'Los montos deben ser mayores que cero'],
    [{ aplicaciones: [{ factura_id: 'factura-1', monto: 10.005 }] }, 'Los montos pueden tener hasta 2 decimales'],
    [
      { aplicaciones: [{ factura_id: 'factura-1', monto: 10 }, { factura_id: 'factura-1', monto: 20 }] },
      'Una factura aparece dos veces en el pago'
    ]
  ])('responde 400 con %o, sin llegar a la base', async (cambio, mensaje) => {
    const respuesta = await request(app).post('/api/pagos').set(SESION).send({ ...pagoValido, ...cambio });

    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.body.error).toBe(mensaje);
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it('responde 409 si el cheque o la referencia ya se registró', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: '23505' } });

    const respuesta = await request(app).post('/api/pagos').set(SESION).send(pagoValido);

    expect(respuesta.statusCode).toBe(409);
    expect(respuesta.body.error).toBe('Ese cheque o referencia ya fue registrado');
  });

  it('responde 400 con el mensaje de la base si rompe una regla del pago', async () => {
    supabase.rpc.mockResolvedValue({
      data: null,
      error: { code: 'P0001', message: 'El monto supera el saldo de la factura 000-001-01-00000102' }
    });

    const respuesta = await request(app).post('/api/pagos').set(SESION).send(pagoValido);

    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.body.error).toBe('El monto supera el saldo de la factura 000-001-01-00000102');
  });

  it('responde 400 si algún id no es válido', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: '22P02', message: 'invalid input syntax for type uuid' } });

    const respuesta = await request(app).post('/api/pagos').set(SESION).send(pagoValido);

    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.body.error).toBe('Los datos del pago no son válidos');
  });

  it('responde 500 sin mostrar el error técnico si falla la base', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: 'XX000', message: 'detalle interno' } });

    const respuesta = await request(app).post('/api/pagos').set(SESION).send(pagoValido);

    expect(respuesta.statusCode).toBe(500);
    expect(respuesta.body.error).toBe('No se pudo registrar el pago');
  });
});

describe('GET /api/pagos', () => {
  it('responde 400 sin empresa', async () => {
    const respuesta = await request(app).get('/api/pagos').set(SESION);

    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.body.error).toBe('La empresa es obligatoria');
  });

  it('responde 403 en una empresa ajena, sin consultar pagos', async () => {
    const respuesta = await request(app).get('/api/pagos?empresa_id=empresa-ajena').set(SESION);

    expect(respuesta.statusCode).toBe(403);
    expect(supabase.from).not.toHaveBeenCalledWith('pagos');
  });

  it('lista los pagos de la empresa con proveedor, quién lo registró y las facturas pagadas', async () => {
    respuestaPagos = {
      data: [{
        id: 'pago-1', fecha: '2026-12-10', monto: '12500.00', moneda: 'HNL',
        proveedores: { nombre_comercial: 'Cables Demo' },
        registrado_por: { nombre: 'Gerente Demo', email: 'gerente.demo@example.com' },
        pago_aplicaciones: [
          { monto_aplicado: '11500.00', facturas: { numero_factura: '000-001-01-00000101' } },
          { monto_aplicado: '1000.00', facturas: { numero_factura: '000-001-01-00000102' } }
        ]
      }],
      error: null
    };

    const respuesta = await request(app).get('/api/pagos?empresa_id=empresa-1').set(SESION);

    expect(respuesta.statusCode).toBe(200);
    expect(filtros).toContainEqual(['empresa_id', 'empresa-1']);
    expect(respuesta.body).toEqual([{
      id: 'pago-1', fecha: '2026-12-10', monto: 12500, moneda: 'HNL',
      proveedor: 'Cables Demo',
      registrado_por: 'Gerente Demo',
      facturas: [
        { numero_factura: '000-001-01-00000101', monto: 11500 },
        { numero_factura: '000-001-01-00000102', monto: 1000 }
      ]
    }]);
  });

  it('si la usuaria no tiene nombre, muestra su correo', async () => {
    respuestaPagos = {
      data: [{
        id: 'pago-1', monto: 1, proveedores: null,
        registrado_por: { nombre: '', email: 'analista.demo@example.com' },
        pago_aplicaciones: []
      }],
      error: null
    };

    const respuesta = await request(app).get('/api/pagos?empresa_id=empresa-1').set(SESION);

    expect(respuesta.body[0]).toMatchObject({ proveedor: null, registrado_por: 'analista.demo@example.com' });
  });

  it('responde 500 si falla la base', async () => {
    respuestaPagos = { data: null, error: { message: 'falla' } };

    const respuesta = await request(app).get('/api/pagos?empresa_id=empresa-1').set(SESION);

    expect(respuesta.statusCode).toBe(500);
    expect(respuesta.body.error).toBe('No se pudieron obtener los pagos');
  });
});

// Nada se borra: el pago se anula con motivo y la factura recupera su saldo
// sola, porque el saldo se calcula (decisión 6 de la cliente).
describe('POST /api/pagos/:id/anular', () => {
  const anulacion = { empresa_id: 'empresa-1', motivo: '  Cheque registrado con el monto equivocado  ' };
  const RUTA = '/api/pagos/pago-9/anular';

  beforeEach(() => {
    supabase.rpc.mockResolvedValue({ data: 'OK', error: null });
  });

  it('anula con la usuaria de la sesión y el motivo sin espacios de más', async () => {
    const respuesta = await request(app).post(RUTA).set(SESION)
      .send({ ...anulacion, usuario_id: 'otra-usuaria' });

    expect(respuesta.statusCode).toBe(200);
    expect(respuesta.body).toEqual({ mensaje: 'Pago anulado' });
    expect(supabase.rpc).toHaveBeenCalledWith('anular_pago', {
      p_pago_id: 'pago-9',
      p_empresa_id: 'empresa-1',
      p_usuario_id: 'usuaria-1',
      p_motivo: 'Cheque registrado con el monto equivocado'
    });
  });

  it('responde 400 sin motivo, sin llegar a la base', async () => {
    const respuesta = await request(app).post(RUTA).set(SESION).send({ empresa_id: 'empresa-1', motivo: '   ' });

    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.body.error).toBe('Escriba el motivo de la anulación');
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it('responde 400 sin empresa', async () => {
    const respuesta = await request(app).post(RUTA).set(SESION).send({ motivo: 'Error' });

    expect(respuesta.statusCode).toBe(400);
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it('responde 403 en una empresa ajena, sin llegar a la base', async () => {
    const respuesta = await request(app).post(RUTA).set(SESION).send({ ...anulacion, empresa_id: 'empresa-ajena' });

    expect(respuesta.statusCode).toBe(403);
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ['SIN_MOTIVO', 400, 'Escriba el motivo de la anulación'],
    ['NO_EXISTE', 404, 'El pago no existe en esta empresa'],
    ['YA_ANULADO', 409, 'Este pago ya está anulado']
  ])('traduce %s de la base a %i', async (codigo, estado, mensaje) => {
    supabase.rpc.mockResolvedValue({ data: codigo, error: null });

    const respuesta = await request(app).post(RUTA).set(SESION).send(anulacion);

    expect(respuesta.statusCode).toBe(estado);
    expect(respuesta.body.error).toBe(mensaje);
  });

  it('responde 404 si el id no es válido', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: '22P02', message: 'invalid input syntax for type uuid' } });

    const respuesta = await request(app).post('/api/pagos/no-es-uuid/anular').set(SESION).send(anulacion);

    expect(respuesta.statusCode).toBe(404);
    expect(respuesta.body.error).toBe('El pago no existe en esta empresa');
  });

  it('responde 500 sin mostrar el error técnico si falla la base', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: 'XX000', message: 'detalle interno' } });

    const respuesta = await request(app).post(RUTA).set(SESION).send(anulacion);

    expect(respuesta.statusCode).toBe(500);
    expect(respuesta.body.error).toBe('No se pudo anular el pago');
  });

  it('responde 500 si la base devuelve un código desconocido', async () => {
    supabase.rpc.mockResolvedValue({ data: 'OTRA_COSA', error: null });

    const respuesta = await request(app).post(RUTA).set(SESION).send(anulacion);

    expect(respuesta.statusCode).toBe(500);
  });
});