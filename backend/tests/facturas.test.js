const request = require('supertest');

jest.mock('../src/supabase', () => ({
  from: jest.fn(),
  auth: { getUser: jest.fn() }
}));

const supabase = require('../src/supabase');
const app = require('../src/app');
const { calcularFactura } = require('../src/servicios/facturas.servicio');

const SESION = { Authorization: 'Bearer token-valido' };

// Lo que "responde la base" para cada tabla, y lo que la API le pidió.
let respuestas;
let filaInsertada;
let filtros;

function consulta(tabla) {
  const resultado = respuestas[tabla];
  const q = {
    select: () => q,
    eq: (columna, valor) => { filtros.push([tabla, columna, valor]); return q; },
    insert: (fila) => { filaInsertada = fila; return q; },
    in: () => Promise.resolve(resultado),
    order: () => Promise.resolve(resultado),
    single: () => Promise.resolve(resultado),
    maybeSingle: () => Promise.resolve(resultado)
  };
  return q;
}

function membresias() {
  return {
    select: () => ({
      eq: () => ({
        eq: () => Promise.resolve({ data: [{ empresa_id: 'empresa-1' }], error: null })
      })
    })
  };
}

const PROVEEDOR = {
  cai: 'A1B2C3-D4E5F6-0A1B2C-3D4E5F-6A7B8C-9D',
  cai_rango_desde: '000-001-01-00000001',
  cai_rango_hasta: '000-001-01-00005000'
};

const facturaValida = {
  empresa_id: 'empresa-1',
  proveedor_id: 'proveedor-1',
  numero_factura: '000-001-01-00000200',
  fecha_factura: '2026-12-01',
  dias_credito: 30,
  moneda: 'HNL',
  subtotal: 10000
};

beforeEach(() => {
  respuestas = {
    proveedores: { data: PROVEEDOR, error: null },
    facturas: { data: { id: 'factura-nueva' }, error: null },
    facturas_saldo: { data: [], error: null }
  };
  filaInsertada = null;
  filtros = [];

  supabase.from.mockReset();
  supabase.auth.getUser.mockReset();
  supabase.auth.getUser.mockResolvedValue({
    data: { user: { id: 'usuaria-1', email: 'analista.demo@example.com' } },
    error: null
  });
  supabase.from.mockImplementation((tabla) =>
    tabla === 'empresa_usuarios' ? membresias() : consulta(tabla)
  );
});

describe('calcularFactura', () => {
  it('calcula vencimiento, ISV y total con 15 %', () => {
    expect(calcularFactura({ fecha_factura: '2026-12-01', dias_credito: 30, subtotal: 10000, isv_porcentaje: 15 }))
      .toEqual({ fecha_vencimiento: '2026-12-31', subtotal: 10000, isv: 1500, total: 11500 });
  });

  it('redondea el ISV al centavo sin error de decimales', () => {
    expect(calcularFactura({ fecha_factura: '2026-12-01', dias_credito: 0, subtotal: 100.10, isv_porcentaje: 15 }))
      .toMatchObject({ isv: 15.02, total: 115.12 });
  });

  it('cruza de año sin correrse un dia', () => {
    expect(calcularFactura({ fecha_factura: '2026-12-30', dias_credito: 30, subtotal: 1, isv_porcentaje: 15 }).fecha_vencimiento)
      .toBe('2027-01-29');
  });
});

describe('GET /api/facturas', () => {
  it('responde 400 si falta la empresa', async () => {
    const respuesta = await request(app).get('/api/facturas').set(SESION);

    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.body.error).toBe('La empresa es obligatoria');
  });

  it('responde 403 con una empresa ajena', async () => {
    const respuesta = await request(app).get('/api/facturas?empresa_id=empresa-ajena').set(SESION);

    expect(respuesta.statusCode).toBe(403);
    expect(supabase.from).not.toHaveBeenCalledWith('facturas');
  });

  it('une cada factura con su saldo y su estado', async () => {
    respuestas.facturas = {
      data: [{ id: 'f1', numero_factura: '000-001-01-00000102', total: 4600, proveedores: { nombre_comercial: 'Cables Demo' } }],
      error: null
    };
    respuestas.facturas_saldo = {
      data: [{ id: 'f1', pagado: 2000, saldo: 2600, estado_calculado: 'PARCIAL' }],
      error: null
    };

    const respuesta = await request(app).get('/api/facturas?empresa_id=empresa-1').set(SESION);

    expect(respuesta.statusCode).toBe(200);
    expect(respuesta.body[0]).toMatchObject({
      id: 'f1', proveedor: 'Cables Demo', pagado: 2000, saldo: 2600, estado: 'PARCIAL'
    });
    expect(respuesta.body[0].proveedores).toBeUndefined();
  });

  it('con con_saldo=true deja fuera las facturas pagadas y filtra por proveedor', async () => {
    respuestas.facturas = { data: [{ id: 'f1' }, { id: 'f2' }], error: null };
    respuestas.facturas_saldo = {
      data: [
        { id: 'f1', pagado: 11500, saldo: 0, estado_calculado: 'PAGADA' },
        { id: 'f2', pagado: 0, saldo: 920, estado_calculado: 'VENCIDA' }
      ],
      error: null
    };

    const respuesta = await request(app)
      .get('/api/facturas?empresa_id=empresa-1&proveedor_id=proveedor-1&con_saldo=true')
      .set(SESION);

    expect(respuesta.body.map((f) => f.id)).toEqual(['f2']);
    expect(filtros).toContainEqual(['facturas', 'proveedor_id', 'proveedor-1']);
  });

  it('responde una lista vacia sin consultar saldos si no hay facturas', async () => {
    respuestas.facturas = { data: [], error: null };

    const respuesta = await request(app).get('/api/facturas?empresa_id=empresa-1').set(SESION);

    expect(respuesta.body).toEqual([]);
    expect(supabase.from).not.toHaveBeenCalledWith('facturas_saldo');
  });

  it('responde 500 si falla la consulta de facturas', async () => {
    respuestas.facturas = { data: null, error: { message: 'falla' } };

    const respuesta = await request(app).get('/api/facturas?empresa_id=empresa-1').set(SESION);

    expect(respuesta.statusCode).toBe(500);
    expect(respuesta.body.error).toBe('No se pudieron obtener las facturas');
  });

  it('responde 500 si falla la consulta de saldos', async () => {
    respuestas.facturas = { data: [{ id: 'f1' }], error: null };
    respuestas.facturas_saldo = { data: null, error: { message: 'falla' } };

    const respuesta = await request(app).get('/api/facturas?empresa_id=empresa-1').set(SESION);

    expect(respuesta.statusCode).toBe(500);
  });
});

describe('POST /api/facturas', () => {
  it('crea la factura con los montos calculados por el servidor y el CAI del proveedor', async () => {
    const respuesta = await request(app)
      .post('/api/facturas')
      .set(SESION)
      .send({ ...facturaValida, total: 1, isv: 1 });

    expect(respuesta.statusCode).toBe(201);
    expect(filaInsertada).toMatchObject({
      fecha_vencimiento: '2026-12-31',
      isv_porcentaje: 15,
      isv: 1500,
      total: 11500,
      tipo_cambio: 1,
      cai: PROVEEDOR.cai,
      rango_cai: '000-001-01-00000001 al 000-001-01-00005000'
    });
    expect(filtros).toContainEqual(['proveedores', 'empresa_id', 'empresa-1']);
  });

  it('respeta un ISV de 0 % (factura exenta) y no lo cambia por 15 %', async () => {
    await request(app).post('/api/facturas').set(SESION).send({ ...facturaValida, isv_porcentaje: 0 });

    expect(filaInsertada).toMatchObject({ isv_porcentaje: 0, isv: 0, total: 10000 });
  });

  it('en lempiras guarda tipo de cambio 1 aunque se mande otro', async () => {
    await request(app).post('/api/facturas').set(SESION).send({ ...facturaValida, tipo_cambio: 25 });

    expect(filaInsertada.tipo_cambio).toBe(1);
  });

  it('en dolares guarda el tipo de cambio recibido', async () => {
    await request(app).post('/api/facturas').set(SESION)
      .send({ ...facturaValida, moneda: 'USD', tipo_cambio: 24.85 });

    expect(filaInsertada.tipo_cambio).toBe(24.85);
  });

  it('un proveedor sin CAI deja el CAI vacio', async () => {
    respuestas.proveedores = { data: { cai: null, cai_rango_desde: null, cai_rango_hasta: null }, error: null };

    await request(app).post('/api/facturas').set(SESION).send(facturaValida);

    expect(filaInsertada).toMatchObject({ cai: null, rango_cai: null });
  });

  it.each([
    [{ empresa_id: undefined }, 'La empresa es obligatoria'],
    [{ proveedor_id: undefined }, 'El proveedor es obligatorio'],
    [{ numero_factura: '  ' }, 'El número de factura es obligatorio'],
    [{ fecha_factura: '01/12/2026' }, 'La fecha de la factura no es válida'],
    [{ dias_credito: -1 }, 'Los días de crédito deben ser un número entero desde 0'],
    [{ dias_credito: 2.5 }, 'Los días de crédito deben ser un número entero desde 0'],
    [{ moneda: 'EUR' }, 'La moneda debe ser lempiras o dólares'],
    [{ moneda: 'USD' }, 'El tipo de cambio es obligatorio para facturas en dólares'],
    [{ subtotal: -5 }, 'El subtotal debe ser un número desde 0'],
    [{ subtotal: '1000' }, 'El subtotal debe ser un número desde 0'],
    [{ isv_porcentaje: 101 }, 'El ISV debe estar entre 0 y 100 %']
  ])('responde 400 con %o', async (cambio, mensaje) => {
    const respuesta = await request(app).post('/api/facturas').set(SESION).send({ ...facturaValida, ...cambio });

    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.body.error).toBe(mensaje);
    expect(filaInsertada).toBeNull();
  });

  it('responde 403 en una empresa ajena', async () => {
    const respuesta = await request(app).post('/api/facturas').set(SESION)
      .send({ ...facturaValida, empresa_id: 'empresa-ajena' });

    expect(respuesta.statusCode).toBe(403);
    expect(filaInsertada).toBeNull();
  });

  it('responde 400 si el proveedor no es de la empresa', async () => {
    respuestas.proveedores = { data: null, error: null };

    const respuesta = await request(app).post('/api/facturas').set(SESION).send(facturaValida);

    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.body.error).toBe('El proveedor no existe en esta empresa');
    expect(filaInsertada).toBeNull();
  });

  it('responde 500 si falla la consulta del proveedor', async () => {
    respuestas.proveedores = { data: null, error: { message: 'falla' } };

    const respuesta = await request(app).post('/api/facturas').set(SESION).send(facturaValida);

    expect(respuesta.statusCode).toBe(500);
  });

  it('responde 409 si el numero ya existe para ese proveedor', async () => {
    respuestas.facturas = { data: null, error: { code: '23505' } };

    const respuesta = await request(app).post('/api/facturas').set(SESION).send(facturaValida);

    expect(respuesta.statusCode).toBe(409);
    expect(respuesta.body.error).toBe('Esa factura ya está registrada para este proveedor');
  });

  it('responde 500 si falla el registro', async () => {
    respuestas.facturas = { data: null, error: { code: 'XX000' } };

    const respuesta = await request(app).post('/api/facturas').set(SESION).send(facturaValida);

    expect(respuesta.statusCode).toBe(500);
    expect(respuesta.body.error).toBe('No se pudo registrar la factura');
  });
});
