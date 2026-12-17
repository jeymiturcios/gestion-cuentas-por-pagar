const request = require('supertest');

jest.mock('../src/supabase', () => ({
  from: jest.fn(),
  rpc: jest.fn(),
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
let columnasPedidas;

// Como la base real: si se piden columnas sueltas, solo devuelve esas.
function soloColumnas(resultado, columnas) {
  if (!columnas || columnas.includes('*') || !Array.isArray(resultado.data)) return resultado;
  const pedidas = columnas.split(',').map((c) => c.trim());
  const data = resultado.data.map((fila) =>
    Object.fromEntries(pedidas.filter((c) => c in fila).map((c) => [c, fila[c]]))
  );
  return { ...resultado, data };
}

function consulta(tabla) {
  const resultado = respuestas[tabla];
  let columnas;
  const q = {
    select: (pedidas) => { columnas = pedidas; columnasPedidas[tabla] = pedidas; return q; },
    eq: (columna, valor) => { filtros.push([tabla, columna, valor]); return q; },
    insert: (fila) => { filaInsertada = fila; return q; },
    in: () => Promise.resolve(soloColumnas(resultado, columnas)),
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

// Tabla de CAI del proveedor (decisiones 3 y 8): la factura copia el CAI
// cuyo rango contiene su número.
const CAI_DEL_RANGO = {
  cai: 'A1B2C3-D4E5F6-0A1B2C-3D4E5F-6A7B8C-9D',
  rango_desde: '000-001-01-00000001',
  rango_hasta: '000-001-01-00005000',
  fecha_limite: '2027-01-15',
  activo: true
};
const CAI_DE_OTRO_PUNTO = {
  cai: 'OTRO-PUNTO-DE-EMISION',
  rango_desde: '000-002-01-00000001',
  rango_hasta: '000-002-01-00005000',
  fecha_limite: '2027-01-15',
  activo: true
};
const PROVEEDOR = { activo: true, proveedor_cai: [CAI_DE_OTRO_PUNTO, CAI_DEL_RANGO] };

const facturaValida = {
  empresa_id: 'empresa-1',
  proveedor_id: 'proveedor-1',
  numero_factura: '000-001-01-00000200',
  fecha_factura: '2026-12-01',
  dias_credito: 30,
  moneda: 'HNL',
  subtotal_gravado: 10000,
  subtotal_exento: 2000
};

beforeEach(() => {
  respuestas = {
    proveedores: { data: PROVEEDOR, error: null },
    facturas: { data: { id: 'factura-nueva' }, error: null },
    facturas_saldo: { data: [], error: null }
  };
  filaInsertada = null;
  filtros = [];
  columnasPedidas = {};

  supabase.from.mockReset();
  supabase.rpc.mockReset();
  supabase.rpc.mockResolvedValue({ data: 'OK', error: null });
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
  // Cuenta de la cliente a mano: L 10,000 gravado + L 2,000 exento.
  // ISV = 15 % de 10,000 = 1,500. Total bruto = 10,000 + 2,000 + 1,500 = 13,500.
  it('cobra el ISV solo sobre lo gravado y suma el exento al total bruto', () => {
    expect(calcularFactura({
      fecha_factura: '2026-12-01', dias_credito: 30,
      subtotal_gravado: 10000, subtotal_exento: 2000, isv_porcentaje: 15
    })).toEqual({
      fecha_vencimiento: '2026-12-31',
      subtotal_gravado: 10000,
      subtotal_exento: 2000,
      subtotal: 12000,
      isv: 1500,
      total: 13500
    });
  });

  it('una factura toda exenta no paga ISV', () => {
    expect(calcularFactura({
      fecha_factura: '2026-12-01', dias_credito: 0,
      subtotal_gravado: 0, subtotal_exento: 500, isv_porcentaje: 15
    })).toMatchObject({ isv: 0, subtotal: 500, total: 500 });
  });

  it('redondea el ISV al centavo sin error de decimales', () => {
    expect(calcularFactura({
      fecha_factura: '2026-12-01', dias_credito: 0,
      subtotal_gravado: 100.10, subtotal_exento: 0.05, isv_porcentaje: 15
    })).toMatchObject({ isv: 15.02, subtotal: 100.15, total: 115.17 });
  });

  it('cruza de año sin correrse un dia', () => {
    expect(calcularFactura({
      fecha_factura: '2026-12-30', dias_credito: 30,
      subtotal_gravado: 1, subtotal_exento: 0, isv_porcentaje: 15
    }).fecha_vencimiento)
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

  // El clip de la lista: solo cuenta el archivo vigente, no los anulados
  // (un archivo vigente por factura, decisión de la autora, 16/12/2026).
  it('marca tiene_archivo solo si la factura tiene un archivo vigente', async () => {
    respuestas.facturas = {
      data: [
        { id: 'f1', adjuntos: [{ anulado_at: '2026-12-16T10:00:00Z' }, { anulado_at: null }] },
        { id: 'f2', adjuntos: [{ anulado_at: '2026-12-16T10:00:00Z' }] },
        { id: 'f3', adjuntos: [] }
      ],
      error: null
    };
    respuestas.facturas_saldo = {
      data: ['f1', 'f2', 'f3'].map((id) => ({ id, pagado: 0, recargos: 0, notas_credito: 0, saldo: 100, estado_calculado: 'PENDIENTE' })),
      error: null
    };

    const respuesta = await request(app).get('/api/facturas?empresa_id=empresa-1').set(SESION);

    expect(respuesta.statusCode).toBe(200);
    expect(respuesta.body.map((f) => f.tiene_archivo)).toEqual([true, false, false]);
    expect(respuesta.body[0].adjuntos).toBeUndefined();
    expect(columnasPedidas.facturas).toContain('adjuntos(anulado_at)');
  });

  // Regla de la cliente: saldo = total + recargos - pagos - notas de crédito.
  // 11,500 + 200 - 5,000 - 1,000 = 5,700. La base manda los montos como texto.
  it('devuelve como números los recargos y las notas de crédito que calcula la vista', async () => {
    respuestas.facturas = { data: [{ id: 'f1', total: 11500 }], error: null };
    respuestas.facturas_saldo = {
      data: [{
        id: 'f1', pagado: '5000.00', recargos: '200.00', notas_credito: '1000.00',
        saldo: '5700.00', estado_calculado: 'PARCIAL'
      }],
      error: null
    };

    const respuesta = await request(app).get('/api/facturas?empresa_id=empresa-1').set(SESION);

    expect(respuesta.body[0]).toMatchObject({
      pagado: 5000, recargos: 200, notas_credito: 1000, saldo: 5700, estado: 'PARCIAL'
    });
  });

  it('muestra la factura anulada, pero no entre las que tienen saldo', async () => {
    respuestas.facturas = { data: [{ id: 'f1' }, { id: 'f2' }], error: null };
    respuestas.facturas_saldo = {
      data: [
        { id: 'f1', pagado: 0, recargos: 0, notas_credito: 0, saldo: 0, estado_calculado: 'ANULADA' },
        { id: 'f2', pagado: 0, recargos: 0, notas_credito: 0, saldo: 920, estado_calculado: 'VENCIDA' }
      ],
      error: null
    };

    const todas = await request(app).get('/api/facturas?empresa_id=empresa-1').set(SESION);
    const conSaldo = await request(app).get('/api/facturas?empresa_id=empresa-1&con_saldo=true').set(SESION);

    expect(todas.body.map((f) => f.estado)).toEqual(['ANULADA', 'VENCIDA']);
    expect(conSaldo.body.map((f) => f.id)).toEqual(['f2']);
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
      .send({ ...facturaValida, subtotal: 1, total: 1, isv: 1 });

    expect(respuesta.statusCode).toBe(201);
    expect(filaInsertada).toMatchObject({
      fecha_vencimiento: '2026-12-31',
      subtotal_gravado: 10000,
      subtotal_exento: 2000,
      subtotal: 12000,
      isv_porcentaje: 15,
      isv: 1500,
      total: 13500,
      tipo_cambio: 1,
      cai: CAI_DEL_RANGO.cai,
      rango_cai: '000-001-01-00000001 al 000-001-01-00005000'
    });
    expect(filtros).toContainEqual(['proveedores', 'empresa_id', 'empresa-1']);
  });

  it('respeta una tasa de ISV de 0 % y no la cambia por 15 %', async () => {
    await request(app).post('/api/facturas').set(SESION).send({ ...facturaValida, isv_porcentaje: 0 });

    expect(filaInsertada).toMatchObject({ isv_porcentaje: 0, isv: 0, total: 12000 });
  });

  it('si no viene el subtotal exento lo toma como 0', async () => {
    const { subtotal_exento, ...sinExento } = facturaValida;

    await request(app).post('/api/facturas').set(SESION).send(sinExento);

    expect(filaInsertada).toMatchObject({ subtotal_exento: 0, subtotal: 10000, isv: 1500, total: 11500 });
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
    respuestas.proveedores = { data: { activo: true, proveedor_cai: [] }, error: null };

    await request(app).post('/api/facturas').set(SESION).send(facturaValida);

    expect(filaInsertada).toMatchObject({ cai: null, rango_cai: null });
  });

  // Decisión de la autora (15/12/2026): sin CAI que la cubra, se avisa en
  // pantalla pero se deja guardar.
  it.each([
    ['su número está fuera de todo rango', '000-001-01-00009999'],
    ['su número no tiene el formato del SAR', 'FAC-200'],
    // Como texto quedaría entre el "desde" y el "hasta": solo el formato lo deja fuera.
    ['su correlativo tiene un dígito de menos', '000-001-01-0000020'],
    ['su número es de un punto de emisión sin CAI', '000-003-01-00000200']
  ])('se guarda sin CAI si %s', async (_caso, numero) => {
    const respuesta = await request(app).post('/api/facturas').set(SESION).send({ ...facturaValida, numero_factura: numero });

    expect(respuesta.statusCode).toBe(201);
    expect(filaInsertada).toMatchObject({ cai: null, rango_cai: null });
  });

  it('los extremos del rango cuentan como dentro', async () => {
    await request(app).post('/api/facturas').set(SESION).send({ ...facturaValida, numero_factura: '000-001-01-00005000' });

    expect(filaInsertada.cai).toBe(CAI_DEL_RANGO.cai);
  });

  it('no usa un CAI desactivado aunque su rango contenga el número', async () => {
    respuestas.proveedores = { data: { activo: true, proveedor_cai: [{ ...CAI_DEL_RANGO, activo: false }] }, error: null };

    await request(app).post('/api/facturas').set(SESION).send(facturaValida);

    expect(filaInsertada).toMatchObject({ cai: null, rango_cai: null });
  });

  it('copia el CAI del rango aunque ya estuviera vencido en la fecha de la factura (solo se avisa)', async () => {
    respuestas.proveedores = { data: { activo: true, proveedor_cai: [{ ...CAI_DEL_RANGO, fecha_limite: '2026-11-30' }] }, error: null };

    const respuesta = await request(app).post('/api/facturas').set(SESION).send(facturaValida);

    expect(respuesta.statusCode).toBe(201);
    expect(filaInsertada.cai).toBe(CAI_DEL_RANGO.cai);
  });

  it('responde 400 si el proveedor está desactivado, sin guardar la factura', async () => {
    respuestas.proveedores = { data: { ...PROVEEDOR, activo: false }, error: null };

    const respuesta = await request(app).post('/api/facturas').set(SESION).send(facturaValida);

    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.body.error).toBe('El proveedor está desactivado: actívelo para registrarle facturas');
    expect(filaInsertada).toBeNull();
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
    [{ subtotal_gravado: -5 }, 'El subtotal gravado debe ser un número desde 0'],
    [{ subtotal_gravado: '1000' }, 'El subtotal gravado debe ser un número desde 0'],
    [{ subtotal_gravado: undefined }, 'El subtotal gravado debe ser un número desde 0'],
    [{ subtotal_exento: -1 }, 'El subtotal exento debe ser un número desde 0'],
    [{ subtotal_exento: '0' }, 'El subtotal exento debe ser un número desde 0'],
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

describe('POST /api/facturas/:id/anular', () => {
  const RUTA = '/api/facturas/factura-1/anular';
  const anulacion = { empresa_id: 'empresa-1', motivo: 'Factura duplicada' };

  it('anula con la usuaria de la sesión, no con la que mande el navegador', async () => {
    const respuesta = await request(app).post(RUTA).set(SESION)
      .send({ ...anulacion, usuario_id: 'otra-usuaria' });

    expect(respuesta.statusCode).toBe(200);
    expect(supabase.rpc).toHaveBeenCalledWith('anular_factura', {
      p_factura_id: 'factura-1',
      p_empresa_id: 'empresa-1',
      p_usuario_id: 'usuaria-1',
      p_motivo: 'Factura duplicada'
    });
  });

  it('responde 400 sin empresa', async () => {
    const respuesta = await request(app).post(RUTA).set(SESION).send({ motivo: 'x' });

    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.body.error).toBe('La empresa es obligatoria');
  });

  it.each([undefined, '', '   ', 5])('responde 400 si el motivo es %p, sin llegar a la base', async (motivo) => {
    const respuesta = await request(app).post(RUTA).set(SESION).send({ ...anulacion, motivo });

    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.body.error).toBe('Escriba el motivo de la anulación');
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it('responde 403 en una empresa ajena, sin llegar a la base', async () => {
    const respuesta = await request(app).post(RUTA).set(SESION)
      .send({ ...anulacion, empresa_id: 'empresa-ajena' });

    expect(respuesta.statusCode).toBe(403);
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ['SIN_MOTIVO', 400, 'Escriba el motivo de la anulación'],
    ['NO_EXISTE', 404, 'La factura no existe en esta empresa'],
    ['YA_ANULADA', 409, 'Esta factura ya está anulada'],
    ['TIENE_MOVIMIENTOS', 409, 'Primero anule los pagos, notas de crédito y recargos de esta factura']
  ])('si la base responde %s da %i', async (resultado, estado, mensaje) => {
    supabase.rpc.mockResolvedValue({ data: resultado, error: null });

    const respuesta = await request(app).post(RUTA).set(SESION).send(anulacion);

    expect(respuesta.statusCode).toBe(estado);
    expect(respuesta.body.error).toBe(mensaje);
  });

  it('responde 404 si el id de la factura no es válido', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: '22P02' } });

    const respuesta = await request(app).post(RUTA).set(SESION).send(anulacion);

    expect(respuesta.statusCode).toBe(404);
  });

  it('responde 500 si falla la base', async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: 'XX000' } });

    const respuesta = await request(app).post(RUTA).set(SESION).send(anulacion);

    expect(respuesta.statusCode).toBe(500);
    expect(respuesta.body.error).toBe('No se pudo anular la factura');
  });
});