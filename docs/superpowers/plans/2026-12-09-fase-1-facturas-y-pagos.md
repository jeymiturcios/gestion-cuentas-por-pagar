# Fase 1: Facturas y Pagos · Plan de implementación

> **Cómo se ejecuta:** Josselyn escribe el código y hace los commits; Claude guía cada paso en estilo tutor (qué archivo, fragmento, por qué, cómo probar). Los pasos usan casillas (`- [ ]`) para ir marcando.

**Meta:** que una usuaria pueda ver sus facturas con saldo y estado, registrar facturas y registrar pagos que cubran una o varias facturas, cada cosa en su propia URL.

**Arquitectura:** el arranque común del portal pasa a `frontend/js/portal.js`, y cada pantalla es su propio `.html` + `.js`. La API sigue el patrón rutas + servicios. El pago se guarda con una función de PostgreSQL (`registrar_pago`) que hace todo o nada, y una restricción `unique` evita registrar dos veces el mismo cheque.

**Tecnología:** Node 20 + Express 4.22.3, Jest 29 + Supertest 7, Supabase (PostgreSQL + `supabase-js` 2.119.2), HTML/CSS/JS sin build.

**Diseño:** [docs/superpowers/specs/2026-12-09-sistema-completo-design.md](../specs/2026-12-09-sistema-completo-design.md), secciones 1 a 8.

## Restricciones globales

- Un PR por tarea, desde una rama propia; `main` está protegida (checks "Pruebas del backend" y "SonarCloud Code Analysis").
- Cobertura del backend: no bajar de 96.92 % de líneas (`npm run test:coverage` en `backend/`).
- Las páginas nuevas no llevan `<script>` en línea, salvo la línea de registro de `sw.js` copiada **exacta** de `admin.html` (la CSP la permite por su hash).
- Control de acceso en cada ruta con `sinAccesoAEmpresa(req, empresaId)` → 403 `'No tiene acceso a esa empresa'`.
- Mensajes al usuario en español, sin tecnicismos. Datos demo siempre ficticios.
- ISV predeterminado: 15 %. Monedas: `HNL`, `USD`. Bancos: `BAC`, `OCCIDENTE`, `ATLANTIDA`, `FICOHSA`, `BANPAIS`, `PROMERICA`. Formas de pago: `CHEQUE`, `TRANSFERENCIA`.
- Al agregar páginas, `CACHE_SITIO` en `sw.js` pasa de `cxp-v2` a `cxp-v3`.

## Lo que más puede fallar y ninguna otra prueba cubre

1. **Doble clic en "Registrar pago"** → se guarda una sola vez. Defensas: botón desactivado mientras envía (Tarea 4) y `unique` en la base → 409 (prueba en Tarea 4, verificación SQL en Tarea 3).
2. **Monto mayor que el saldo**, o dos pagos al mismo tiempo a la misma factura → rechazo con mensaje y nada guardado (verificación SQL en Tarea 3).
3. **ISV con decimales** (subtotal 100.10) → ISV 15.02, sin errores de redondeo de JavaScript que rompan `total = subtotal + isv` en la base (prueba en Tarea 2).
4. **Fecha de vencimiento que cruza de mes o de año** (30/12 + 30 días) → 29/01 del año siguiente, sin correrse un día por la zona horaria (prueba en Tarea 2).
5. **Factura de otra empresa o de otro proveedor dentro de un pago** → 400 y nada guardado (verificación SQL en Tarea 3; 403 de empresa ajena en Tarea 4).

---

### Tarea 1: Base común del portal (`portal.js`) y menú con enlaces

**Rama:** `feature/portal-comun`

**Archivos:**
- Crear: `frontend/js/portal.js`
- Modificar: `frontend/js/admin.js` (queda solo lo de Proveedores)
- Modificar: `frontend/admin.html:53-79` (menú) y `:136-139` (scripts)
- Modificar: `frontend/sw.js:10` y `:16-22` (versión y lista de archivos)

**Interfaces:**
- Produce `window.Portal` con:
  - `iniciar({ alCambiarEmpresa: function (empresa) {} }) → Promise<boolean>`: hace todo lo que hoy hacen las secciones 1 y 2 de `admin.js` (sesión, empresas, selector, Salir, avisos sin conexión). Devuelve `false` si no hay sesión o no hay empresas (ya mostró el mensaje en `#estado-tabla`, que toda pantalla debe tener). Llama `alCambiarEmpresa(empresa)` al elegir otra empresa, al volver la conexión y **una vez antes de terminar de iniciar**; por eso las pantallas usan `Portal.api` y `Portal.empresaActual` directamente, no algo que devuelva `iniciar`.
  - `api(ruta, { metodo = 'GET', cuerpo } = {}) → Promise<any>`: igual que la de hoy, más `Content-Type: application/json` cuando hay cuerpo. Si la respuesta no es `ok`, lanza un `Error` cuyo `message` es `body.error` de la API (o un texto genérico si no viene).
  - `empresaActual() → { id, razon_social, nombre_comercial } | undefined`: la empresa elegida, buscada en la lista del servidor (no en el `<select>`).
  - `celda(etiqueta, principal, secundario) → HTMLTableCellElement` y `mostrarEstado(idElemento, texto)`: movidas tal cual desde `admin.js`.
  - `formatoFecha(fechaISO) → string` (`'15 ene 2027'`, con `es-HN`) y `formatoMonto(monto, moneda) → string` (`'L 11,500.00'` o `'$ 920.00'`).

- [ ] **Paso 1: Crear `portal.js`** con lo de las secciones 1 y 2 de `admin.js` dentro de `iniciar`. Las funciones que no dependen de la sesión (`celda`, formatos) van fuera, en el mismo objeto `window.Portal`.
- [ ] **Paso 2: Dejar `admin.js` solo con Proveedores**: arranca con `await Portal.iniciar({ alCambiarEmpresa: cargarProveedores });` y `cargarProveedores(empresa)` recibe la empresa por parámetro.
- [ ] **Paso 3: Scripts en `admin.html`**: supabase, `sesion.js`, `portal.js`, `admin.js` y la línea del `sw.js` sin tocar. El menú **no** cambia todavía: el enlace a Facturas se activa en la Tarea 2 y el de Pagos en la Tarea 4, cuando sus páginas existen (si no, producción tendría enlaces a un 404).
- [ ] **Paso 4: `sw.js`**: `CACHE_SITIO = 'cxp-v3'` y `'/js/portal.js'` en la lista.
- [ ] **Paso 5: Probar a mano** con `npm run dev` en `backend/` y el portal en el navegador: inicia sesión, `/admin` se ve igual que antes, cambiar de empresa recarga la tabla, Salir vuelve al login, la consola no tiene errores de CSP.
- [ ] **Paso 6: Pruebas del backend sin cambios**: `cd backend; npm test` → todas pasan.
- [ ] **Paso 7: Commit y PR**

```powershell
git switch -c feature/portal-comun
git add frontend/js/portal.js frontend/js/admin.js frontend/admin.html frontend/sw.js docs/superpowers
git commit -m "refactor(portal): separar el arranque comun en portal.js"
```

---

### Tarea 2: Facturas (API + pantalla)

**Rama:** `feature/facturas`

**Archivos:**
- Crear: `backend/src/servicios/facturas.servicio.js`, `backend/src/rutas/facturas.rutas.js`, `backend/tests/facturas.test.js`
- Crear: `frontend/facturas.html`, `frontend/js/facturas.js`
- Modificar: `backend/src/app.js:52-53` (montar `/api/facturas`), `frontend/sw.js` (`'/facturas'`, `'/js/facturas.js'` y `'/api/facturas'` en `API_DE_LECTURA`), `frontend/css/estilos.css` (estilos del `<dialog>`)

**Interfaces:**
- Consume: `window.Portal` (Tarea 1).
- Produce:
  - `calcularFactura({ fecha_factura, dias_credito, subtotal, isv_porcentaje }) → { fecha_vencimiento, subtotal, isv, total }` (función pura).
  - `validarFactura(datos) → string | null`.
  - `crearFactura(datos) → Promise<{ data, error }>`: lee el proveedor (`cai`, `cai_rango_desde`, `cai_rango_hasta`) filtrando por `id` y `empresa_id`; si no existe devuelve `{ data: null, error: { code: 'PROVEEDOR' } }`.
  - `listarFacturas(empresaId, { proveedorId, conSaldo }) → Promise<{ data, error }>`, cada factura con `proveedor` (nombre comercial), `pagado`, `saldo` y `estado`.
  - `GET /api/facturas?empresa_id&proveedor_id&con_saldo=true` y `POST /api/facturas` (los usa la Tarea 4).

- [ ] **Paso 1: Escribir las pruebas de `calcularFactura`** en `facturas.test.js` (se importan del servicio, sin HTTP):

```js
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
```

- [ ] **Paso 2: Correrlas y verlas fallar**: `npx jest tests/facturas.test.js` → FAIL (`calcularFactura is not a function`).
- [ ] **Paso 3: Implementar `calcularFactura`**. Todo en centavos enteros para no arrastrar errores de JavaScript, y fechas en UTC:

```js
const centavos = Math.round(subtotal * 100);
const isvCentavos = Math.round(centavos * isv_porcentaje / 100);
// subtotal = centavos / 100, isv = isvCentavos / 100, total = (centavos + isvCentavos) / 100
const fecha = new Date(fecha_factura + 'T00:00:00Z');
fecha.setUTCDate(fecha.getUTCDate() + dias_credito);
// fecha_vencimiento = fecha.toISOString().slice(0, 10)
```

- [ ] **Paso 4: Correr y ver pasar** las 3 pruebas.
- [ ] **Paso 5: Escribir las pruebas HTTP** con el mismo simulador de `proveedores.test.js` (un objeto de consulta por tabla: `facturas`, `facturas_saldo`, `proveedores`, `empresa_usuarios`):
  - `GET` sin `empresa_id` → 400 `'La empresa es obligatoria'`; empresa ajena → 403.
  - `GET` une saldo y estado: facturas `[{ id: 'f1', ... }]` + saldos `[{ id: 'f1', pagado: 2000, saldo: 2600, estado_calculado: 'PARCIAL' }]` → `body[0]` tiene `saldo: 2600` y `estado: 'PARCIAL'`.
  - `GET ...&con_saldo=true` deja fuera la factura con `saldo: 0`.
  - `POST` válido → 201, y lo que se inserta trae `isv: 1500`, `total: 11500`, `fecha_vencimiento: '2026-12-31'` y el `cai` del proveedor, aunque el cuerpo mande otro `total`.
  - `POST` con `moneda: 'HNL'` y `tipo_cambio: 25` → se inserta `tipo_cambio: 1`.
  - Validaciones → 400: falta `numero_factura` (`'El número de factura es obligatorio'`), `dias_credito: -1`, `moneda: 'EUR'`, `subtotal: -5`, `isv_porcentaje: 101`, `USD` sin `tipo_cambio`.
  - Proveedor de otra empresa → 400 `'El proveedor no existe en esta empresa'`.
  - Error `{ code: '23505' }` al insertar → 409 `'Esa factura ya está registrada para este proveedor'`.
  - Otro error → 500 `'No se pudo registrar la factura'` / `'No se pudieron obtener las facturas'`.
- [ ] **Paso 6: Verlas fallar**: `npx jest tests/facturas.test.js` → FAIL (404 en `/api/facturas`).
- [ ] **Paso 7: Implementar servicio y rutas.** `listarFacturas` hace dos consultas: `facturas` con `select('*, proveedores(nombre_comercial)')`, `.eq('empresa_id')`, `.eq('proveedor_id')` solo si viene, `.order('fecha_vencimiento')`; después `facturas_saldo` con `select('id, pagado, saldo, estado_calculado').in('id', ids)` (se salta si no hay facturas), y se unen por `id`. Montar en `app.js` igual que proveedores.
- [ ] **Paso 8: Correr todo con cobertura**: `npm run test:coverage` → todo PASS, líneas ≥ 96.92 %.
- [ ] **Paso 9: Pantalla `/facturas`**: en `admin.html`, Facturas pasa de `<span … aria-disabled="true">` con `<em>Pronto</em>` a `<a class="portal-item" href="/facturas">`. `facturas.html` copia la estructura de `admin.html` (marca Facturas como `activo` + `aria-current="page"`). Indicadores: con saldo, vencidas, saldo en L, saldo en $. Tabla: proveedor, número, fecha, vence, total, saldo, estado (pills: Pendiente `pill-gris`, Parcial `pill-naranja`, Vencida `pill-rojo`, Pagada `pill-verde`). Buscador + `<select>` de estado. El `<dialog>` de **Registrar factura** muestra el vencimiento, el ISV y el total mientras se escribe (mismo cálculo en centavos), avisa si el CAI del proveedor está vencido o no tiene (sin bloquear), desactiva el botón mientras envía y muestra el `message` del error si la API rechaza.
- [ ] **Paso 10: Probar a mano**: registrar una factura demo de L 1,000 a 30 días → aparece como Pendiente con total L 1,150.00; registrar el mismo número otra vez → mensaje de repetida; cambiar de empresa → la lista cambia.
- [ ] **Paso 11: Commit y PR**

```powershell
git switch main; git pull; git switch -c feature/facturas
git add backend/src backend/tests/facturas.test.js frontend
git commit -m "feat(facturas): listar con saldo y registrar facturas"
```

---

### Tarea 3: Migración 05, función `registrar_pago`

**Rama:** `feature/pagos` (la misma de la Tarea 4; esta tarea es su primer commit)

**Archivos:**
- Crear: `database/05_registrar_pago.sql`

**Interfaces:**
- Produce: `registrar_pago(p_empresa_id uuid, p_proveedor_id uuid, p_fecha date, p_moneda tipo_moneda, p_tipo_cambio numeric, p_forma_pago forma_pago, p_banco banco, p_numero_cuenta text, p_referencia text, p_nota text, p_usuario_id uuid, p_aplicaciones jsonb) returns uuid`. `p_aplicaciones` = `[{ "factura_id": "<uuid>", "monto": 123.45 }]`. Las reglas de negocio fallan con `raise exception` (código `P0001`) y el cheque repetido con `23505`.

Esta función no la cubre Jest (Jest simula Supabase), así que va completa en el plan y se verifica en el editor SQL de Supabase.

- [ ] **Paso 1: Escribir la migración** (encabezado con el mismo estilo de `04_…sql`):

```sql
begin;

alter table pagos drop constraint if exists uq_pagos_referencia;
alter table pagos add constraint uq_pagos_referencia
  unique (empresa_id, banco, numero_cuenta, referencia);

create or replace function registrar_pago(
  p_empresa_id uuid, p_proveedor_id uuid, p_fecha date,
  p_moneda tipo_moneda, p_tipo_cambio numeric,
  p_forma_pago forma_pago, p_banco banco,
  p_numero_cuenta text, p_referencia text, p_nota text,
  p_usuario_id uuid, p_aplicaciones jsonb
) returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_pago_id uuid;
  v_total   numeric(14,2) := 0;
  v_aplic   record;
  v_factura record;
  v_saldo   numeric(14,2);
begin
  if jsonb_typeof(p_aplicaciones) <> 'array' or jsonb_array_length(p_aplicaciones) = 0 then
    raise exception 'El pago debe aplicarse al menos a una factura';
  end if;

  if (select count(distinct e->>'factura_id') from jsonb_array_elements(p_aplicaciones) e)
     <> jsonb_array_length(p_aplicaciones) then
    raise exception 'Una factura aparece dos veces en el pago';
  end if;

  -- Bloquear las facturas (en orden fijo) hasta terminar: dos pagos a la vez no se pasan del saldo
  perform 1 from facturas
   where id in (select (e->>'factura_id')::uuid from jsonb_array_elements(p_aplicaciones) e)
   order by id
   for update;

  for v_aplic in
    select (e->>'factura_id')::uuid as factura_id, (e->>'monto')::numeric(14,2) as monto
    from jsonb_array_elements(p_aplicaciones) e
  loop
    select id, numero_factura, moneda, proveedor_id, empresa_id into v_factura
      from facturas where id = v_aplic.factura_id;

    if not found or v_factura.empresa_id <> p_empresa_id or v_factura.proveedor_id <> p_proveedor_id then
      raise exception 'Una de las facturas no pertenece a este proveedor';
    end if;
    if v_factura.moneda <> p_moneda then
      raise exception 'La factura % está en otra moneda', v_factura.numero_factura;
    end if;
    if v_aplic.monto is null or v_aplic.monto <= 0 then
      raise exception 'Los montos deben ser mayores que cero';
    end if;

    select saldo into v_saldo from facturas_saldo where id = v_aplic.factura_id;
    if v_aplic.monto > v_saldo then
      raise exception 'El monto supera el saldo de la factura %', v_factura.numero_factura;
    end if;

    v_total := v_total + v_aplic.monto;
  end loop;

  insert into pagos (empresa_id, proveedor_id, fecha, monto, moneda, tipo_cambio,
                     forma_pago, banco, numero_cuenta, referencia, nota, created_by)
  values (p_empresa_id, p_proveedor_id, p_fecha, v_total, p_moneda, p_tipo_cambio,
          p_forma_pago, p_banco, trim(p_numero_cuenta), trim(p_referencia), p_nota, p_usuario_id)
  returning id into v_pago_id;

  insert into pago_aplicaciones (pago_id, factura_id, empresa_id, monto_aplicado)
  select v_pago_id, (e->>'factura_id')::uuid, p_empresa_id, (e->>'monto')::numeric(14,2)
  from jsonb_array_elements(p_aplicaciones) e;

  insert into auditoria (empresa_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (p_empresa_id, p_usuario_id, 'REGISTRAR', 'pago', v_pago_id::text,
          jsonb_build_object('monto', v_total, 'referencia', p_referencia, 'aplicaciones', p_aplicaciones));

  return v_pago_id;
end;
$$;

revoke execute on function registrar_pago(uuid, uuid, date, tipo_moneda, numeric, forma_pago, banco, text, text, text, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function registrar_pago(uuid, uuid, date, tipo_moneda, numeric, forma_pago, banco, text, text, text, uuid, jsonb)
  to service_role;

commit;
```

- [ ] **Paso 2: Correrla en el editor SQL de Supabase** → sin errores. Correrla otra vez → tampoco (se puede repetir).
- [ ] **Paso 3: Verificar las reglas dentro de una transacción que se deshace** (no deja datos):

```sql
begin;
-- a) válido: abono de 1000 a la factura 102 (saldo 4600) → devuelve un uuid
select registrar_pago('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',
  current_date,'HNL',1,'CHEQUE','BAC','0001-PRUEBA','CHQ-TEST-1',null,null,
  '[{"factura_id":"30000000-0000-0000-0000-000000000002","monto":1000}]');
select saldo from facturas_saldo where id = '30000000-0000-0000-0000-000000000002'; -- 3600.00
rollback;
```

  Y cada uno de estos, por separado (cada uno en su `begin; … rollback;`), debe fallar con el mensaje indicado y sin dejar pagos: monto 99999 → `'El monto supera el saldo…'`; la misma llamada válida dos veces seguidas → `duplicate key … uq_pagos_referencia`; factura `…0003` (USD) en un pago `HNL` → `'…está en otra moneda'`; factura `…0004` (Demo Sur) → `'…no pertenece a este proveedor'`.
- [ ] **Paso 4: Commit**

```powershell
git switch main; git pull; git switch -c feature/pagos
git add database/05_registrar_pago.sql
git commit -m "feat(db): registrar pagos con una funcion que hace todo o nada"
```

---

### Tarea 4: Pagos (API + pantalla)

**Rama:** `feature/pagos` (sigue de la Tarea 3; el PR lleva las dos)

**Archivos:**
- Crear: `backend/src/servicios/pagos.servicio.js`, `backend/src/rutas/pagos.rutas.js`, `backend/tests/pagos.test.js`
- Crear: `frontend/pagos.html`, `frontend/js/pagos.js`
- Modificar: `backend/src/app.js` (montar `/api/pagos`), `frontend/sw.js` (`'/pagos'`, `'/js/pagos.js'`, `'/api/pagos'`)

**Interfaces:**
- Consume: `registrar_pago` (Tarea 3), `GET /api/facturas?proveedor_id&con_saldo=true` (Tarea 2), `window.Portal` (Tarea 1).
- Produce:
  - `validarPago(datos) → string | null`.
  - `registrarPago(datos, usuarioId) → Promise<{ data: uuid, error }>`: `supabase.rpc('registrar_pago', { p_empresa_id, …, p_usuario_id: usuarioId, p_aplicaciones: datos.aplicaciones })`.
  - `listarPagos(empresaId) → Promise<{ data, error }>`: `select('*, proveedores(nombre_comercial), usuarios(nombre), pago_aplicaciones(monto_aplicado, facturas(numero_factura))')`, `.eq('empresa_id')`, `.order('fecha', { ascending: false })`.
  - `POST /api/pagos` → 201 `{ id }`. `GET /api/pagos?empresa_id`.

- [ ] **Paso 1: Escribir las pruebas** en `pagos.test.js` (el simulador de Supabase agrega `rpc: jest.fn()`):
  - `POST` válido (dos aplicaciones) → 201 `{ id: 'pago-1' }`, y `rpc` se llamó con `'registrar_pago'`, `p_usuario_id: 'usuaria-1'` (sale de la sesión, aunque el cuerpo mande otro) y `p_aplicaciones` igual a lo enviado.
  - Empresa ajena → 403 y `rpc` no se llamó.
  - Validaciones → 400 y `rpc` no se llamó: sin `aplicaciones` o vacía (`'Elija al menos una factura'`), monto `0` o `-5`, la misma `factura_id` dos veces, `banco: 'OTRO'`, `forma_pago: 'EFECTIVO'`, `referencia: '   '`, `USD` sin `tipo_cambio`.
  - `rpc` responde `{ error: { code: '23505' } }` → 409 `'Ese cheque o referencia ya fue registrado'`.
  - `rpc` responde `{ error: { code: 'P0001', message: 'El monto supera el saldo de la factura 000-001-01-00000102' } }` → 400 con ese mismo mensaje.
  - `rpc` responde `{ error: { code: '22P02' } }` → 400 `'Los datos del pago no son válidos'`.
  - Otro error → 500 `'No se pudo registrar el pago'`.
  - `GET` sin `empresa_id` → 400; ajena → 403; válido → 200 con la lista; error → 500 `'No se pudieron obtener los pagos'`.
- [ ] **Paso 2: Verlas fallar**: `npx jest tests/pagos.test.js` → FAIL (404).
- [ ] **Paso 3: Implementar servicio y rutas**; la traducción de errores (`23505` → 409, `P0001` → 400 con `error.message`, `22P02` → 400, resto → 500) va en una función del servicio, `traducirErrorDePago(error) → { estado, mensaje }`, para que la ruta quede corta.
- [ ] **Paso 4: Correr todo con cobertura**: `npm run test:coverage` → todo PASS, líneas ≥ 96.92 %.
- [ ] **Paso 5: Pantalla `/pagos`**: en `admin.html` y `facturas.html`, Pagos pasa a `<a class="portal-item" href="/pagos">`. Tabla con fecha, proveedor, forma de pago · banco, referencia, facturas pagadas, monto y "Registrado por". `<dialog>` de **Registrar pago**:
  1. `<select>` de proveedor → pide `GET /api/facturas?empresa_id&proveedor_id&con_saldo=true` y lista las facturas **vencidas primero**, después por fecha de vencimiento.
  2. Cada factura con casilla y monto (lleno con su saldo, con `max` igual al saldo). Si se marca una de otra moneda que las ya marcadas, se avisa y no se deja.
  3. Fecha (hoy por defecto), forma de pago, banco, número de cuenta, cheque o referencia, nota; tipo de cambio solo si la moneda es USD.
  4. Total en vivo. El botón **se desactiva al enviar** y vuelve a activarse solo si hubo error; al guardar cierra el diálogo y recarga la tabla.
- [ ] **Paso 6: Probar a mano**: con las facturas demo, pagar 1000 de la `…102` → en `/facturas` aparece como Parcial con saldo L 3,600.00; repetir el mismo cheque → mensaje de ya registrado; doble clic rápido en Guardar → un solo pago en la tabla.
- [ ] **Paso 7: Commit y PR** (la rama lleva la migración de la Tarea 3)

```powershell
git add backend/src backend/tests/pagos.test.js frontend
git commit -m "feat(pagos): registrar pagos aplicados a una o varias facturas"
```

---

### Tarea 5: Datos demo y menú final

**Rama:** `feature/datos-demo`

**Archivos:**
- Crear: `database/seed/03_pagos_demo.sql`
- Modificar: `README.md` (orden para correr migraciones y semillas: agregar `05_registrar_pago.sql` y `seed/03_pagos_demo.sql`)

Las facturas demo ya existen en `seed/01_datos_demo.sql`. Esta semilla completa los estados en Demo Norte, con ids fijos y `on conflict do nothing` como las demás:

| Factura | Qué se agrega | Estado que se ve |
|---|---|---|
| `…101` (L 11,500, vencida) | pago `40000000-…-0001`, cheque `CHQ-DEMO-0001`, BAC, aplica 11,500 | Pagada |
| `…102` (L 4,600, vence 20/12) | pago `40000000-…-0002`, transferencia `TRF-DEMO-0002`, Ficohsa, aplica 2,000 | Parcial |
| `…045` (US$ 920, vencida) | nada | Vencida |
| nueva `30000000-…-0006`, Imprenta Ejemplo, `000-001-01-00000046`, 01/12/2026, 30 días, L 3,000 + ISV | nada | Pendiente |

Los pagos demo se insertan directo (no con `registrar_pago`) para poder fijar sus ids; `created_by` = `(select id from usuarios where email = 'gerente.demo@example.com')`.

- [ ] **Paso 1: Escribir la semilla** y correrla dos veces en Supabase → la segunda no agrega nada.
- [ ] **Paso 2: Verificar**: `select numero_factura, saldo, estado_calculado from facturas_saldo where empresa_id = '10000000-0000-0000-0000-000000000001' order by numero_factura;` → `…045` VENCIDA, `…046` PENDIENTE, `…101` PAGADA 0.00, `…102` PARCIAL 2600.00.
- [ ] **Paso 3: Recorrido completo en producción** (después del merge y el deploy), con la usuaria demo: `/` → `/admin` → `/facturas` → `/pagos`, y anotar lo que se ve en cada uno para el guion de la sección 15.
- [ ] **Paso 4: Commit y PR**

```powershell
git switch main; git pull; git switch -c feature/datos-demo
git add database/seed/03_pagos_demo.sql README.md
git commit -m "chore(seed): pagos demo para ver todos los estados de factura"
```
