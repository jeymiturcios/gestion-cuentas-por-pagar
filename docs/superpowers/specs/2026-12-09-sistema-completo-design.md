# Diseño: sistema completo de Cuentas por Pagar

> Fecha: 09/12/2026 · Código de verificación: `LEARN-CAP-1DDC923F`
> Estado: borrador para aprobar

Este documento propone el sistema entero en dos fases:

- **Fase 1 (esta entrega):** Facturas y Pagos, secciones 1 a 8.
- **Fase 2 (siguiente etapa, se negocia con la cliente):** Inicio, Vencimientos, Reportes, Adjuntos, mantenimiento de Proveedores, Usuarios y roles, anulaciones y tipo de cambio, sección 9. La tabla 9.10 muestra dónde queda cada módulo del README.

> **Actualización 10/12/2026:** la cliente respondió las consultas (decisiones 6 a 11 en `docs/requisitos.md`) y la autora decidió implementarlas. **La sección 10 manda sobre las anteriores** donde se contradicen: montos de la factura, CAI por proveedor, saldo, proveedores, anulaciones y el orden de trabajo.

## 1. Para qué (Fase 1)

Cerrar el ciclo completo de una cuenta por pagar: **proveedor → factura → pago → saldo**. Con eso:

- el profesor puede hacer el recorrido de la sección 15 con 4 URLs reales (`/`, `/admin`, `/facturas`, `/pagos`);
- la presentación (sección 14) tiene capturas y un manual de lo que de verdad funciona.

## 2. Metas, no-metas y lo que sería un fracaso

**Metas**
- Ver las facturas de la empresa con su saldo y estado (Pendiente, Parcial, Vencida, Pagada).
- Registrar una factura: el vencimiento, el ISV y el total los calcula el sistema.
- Registrar un pago (cheque o transferencia) que cubra una o varias facturas del mismo proveedor.
- Que quede constancia de quién registró cada pago.

**No-metas de la Fase 1 (están diseñadas en la Fase 2, sección 9)**
- Subir, ver y descargar adjuntos.
- Anular facturas y pagos.
- Tipo de cambio del BCH (en la Fase 1 se ingresa a mano).
- Inicio, Vencimientos y Reportes (siguen como "Pronto").
- Crear y editar proveedores desde la pantalla (la API ya lo permite).

**Sería un fracaso aunque "funcione"**
- Un pago guardado a medias (el pago sí, sus aplicaciones no).
- El mismo cheque registrado dos veces por un doble clic o un reintento.
- Una factura con saldo negativo porque se le aplicó más de lo que debía.
- Datos reales de la cliente en el repo, en capturas o en la demo.

## 3. Restricciones que ya existen

- Frontend en HTML + JS sin build (ADR-006). La CSP solo permite scripts propios, así que en las páginas nuevas **no hay `<script>` en línea**, salvo la línea que registra `sw.js`, copiada exacta de `admin.html` (la CSP la permite por su hash; si cambia un carácter, el navegador la bloquea).
- API en rutas + servicios (ADR-002). El backend usa la llave de servicio, que ignora RLS: **el control de acceso es `sinAccesoAEmpresa`** en cada ruta.
- El CAI vive en el proveedor y la factura guarda una copia (ADR-003).
- `main` protegida: todo entra por PR con CI y Sonar en verde. La cobertura no debe bajar del nivel actual (96.92 %).
- Lectura sin conexión (ADR-007): las páginas nuevas se agregan a `sw.js` y se sube la versión del caché a `cxp-v3`.

## 4. Enfoques considerados

**Reparto de pantallas**
- **A. Lo común en `js/portal.js` y una página por pantalla** ← elegido. Cada pantalla tiene su URL, no se repite el arranque y aplica responsabilidad única.
- B. Copiar el arranque de `admin.js` en cada página. Descartado: es código duplicado (Sonar) y quedan tres copias que mantener.

**Pago que cubre varias facturas**
- **A. Función `registrar_pago` en la base de datos, llamada con `supabase.rpc`** ← elegido. Todo o nada: si algo falla, no queda nada guardado.
- B. El backend inserta el pago y después las aplicaciones, y si falla borra a mano. Descartado: si el servidor se cae entre los dos pasos, el saldo queda mal.
- C. Un pago para una sola factura. Descartado: no cumple lo que confirmó la cliente.

## 5. El diseño

### 5.1 Base común del portal (`frontend/js/portal.js`)

Se saca de `admin.js` todo lo que no es de Proveedores:

- verificar la sesión y mandar al login si no hay;
- la función `api(ruta, opciones)`, que ahora también acepta `POST` con cuerpo JSON y devuelve el mensaje de error de la API para mostrarlo;
- cargar las empresas y el selector (con la empresa guardada en `localStorage`);
- correo, avatar, botón Salir y aviso sin conexión.

Se expone como `window.Portal.iniciar({ alCambiarEmpresa })`, que devuelve `{ api, empresaActual }`. Cada pantalla le pasa su función para recargar los datos al cambiar de empresa.

En el menú lateral, Proveedores, Facturas y Pagos pasan a ser enlaces reales (`/admin`, `/facturas`, `/pagos`) y cada página marca la suya como activa. El resto sigue con "Pronto".

### 5.2 Facturas

**API**
- `GET /api/facturas?empresa_id=…[&proveedor_id=…][&con_saldo=true]`
  Devuelve las facturas con el nombre del proveedor, `pagado`, `saldo` y `estado`. El servicio hace dos consultas, `facturas` (con el proveedor) y la vista `facturas_saldo`, y las une por `id` en JS. Así no hace falta tocar la vista.
  `con_saldo=true` deja solo las que tienen saldo mayor a 0 (lo usa la pantalla de Pagos).
- `POST /api/facturas`
  Recibe: `empresa_id`, `proveedor_id`, `numero_factura`, `fecha_factura`, `dias_credito`, `moneda`, `tipo_cambio`, `subtotal`, `isv_porcentaje` (15 si no viene) y `concepto` (opcional).
  El servidor calcula, sin confiar en lo que mande la página:
  - `fecha_vencimiento = fecha_factura + dias_credito`
  - `isv = redondeo(subtotal × isv_porcentaje / 100, 2)`
  - `total = subtotal + isv`
  - `cai` y `rango_cai` se copian del proveedor, que además debe pertenecer a la empresa (si no, 400).
  - Si la moneda es HNL, `tipo_cambio = 1`.
  Respuestas: 201 creada · 400 validación · 403 sin acceso · 409 número de factura repetido para ese proveedor (código `23505` de Postgres).

**Pantalla `/facturas`**
- Indicadores: facturas con saldo, vencidas, saldo total en L y saldo total en $ (las monedas no se suman entre sí).
- Tabla: proveedor, número, fecha, vence, total, saldo y estado (etiqueta de color, igual que el CAI en Proveedores).
- Búsqueda por proveedor o número, y filtro por estado.
- Botón **Registrar factura**: abre un `<dialog>` con el formulario. Mientras se escribe se muestran el vencimiento, el ISV y el total calculados. Si el CAI del proveedor está vencido o no tiene, se muestra un aviso pero no se bloquea (decisión mía, pendiente de confirmar con la cliente).

### 5.3 Pagos

**Base de datos: `database/05_registrar_pago.sql`**

1. **Contra el doble registro (idempotencia):**
   `unique (empresa_id, banco, numero_cuenta, referencia)` en `pagos`. Un mismo cheque o transferencia de la misma cuenta no se puede guardar dos veces: el segundo intento falla con `23505` y la API responde 409.
2. **Todo o nada (atomicidad):** función `registrar_pago(...)` que recibe los datos del pago, el id de la usuaria y las aplicaciones como `jsonb` (`[{ factura_id, monto }]`). Dentro de una sola transacción:
   - bloquea las facturas involucradas (`for update`) para que dos pagos al mismo tiempo no se pasen del saldo;
   - valida que cada factura sea de esa empresa y ese proveedor, que esté en la misma moneda que el pago y que el monto no supere su saldo;
   - calcula `monto` del pago como la suma de las aplicaciones;
   - inserta el pago (con `created_by`), sus aplicaciones y una fila en `auditoria`;
   - devuelve el id del pago.
   Si cualquier validación falla, lanza un error con un mensaje claro y no queda nada guardado.
3. `revoke execute ... from public, anon, authenticated` y `grant execute ... to service_role`: solo la API puede llamar la función, no el navegador directo.

**API**
- `POST /api/pagos`: valida la forma básica (campos obligatorios, banco y forma de pago de la lista, al menos una aplicación, montos > 0) y revisa el acceso a la empresa. Después llama `supabase.rpc('registrar_pago', …)` con `req.usuario.id`.
  Respuestas: 201 · 400 validación o regla de negocio (mensaje de la función) · 403 · 409 cheque o referencia ya registrada.
- `GET /api/pagos?empresa_id=…`: pagos con el proveedor, las facturas a las que se aplicaron y el nombre de quien lo registró.

**Pantalla `/pagos`**
- Tabla: fecha, proveedor, forma de pago y banco, referencia, monto y quién lo registró.
- Botón **Registrar pago** (`<dialog>`):
  1. Elegir proveedor → se cargan sus facturas con saldo, **las vencidas primero** (regla de la cliente: el cheque paga según si están vencidas).
  2. Marcar las facturas a pagar. El monto de cada una se llena con su saldo y se puede bajar para un abono parcial.
  3. Fecha, forma de pago, banco, número de cuenta, número de cheque o referencia, y nota opcional. Si es en dólares, el tipo de cambio.
  4. El total del pago se ve en vivo. El botón se desactiva mientras se envía (segunda defensa contra el doble clic, además del `unique`).

### 5.4 Datos demo

`database/seed/03_facturas_y_pagos_demo.sql`: facturas ficticias para los dos proveedores demo, con una de cada estado (pendiente, parcial, vencida y pagada) y un pago de ejemplo, para que el profesor vea todos los casos sin crear nada.

### 5.5 Pruebas

`backend/tests/facturas.test.js` y `backend/tests/pagos.test.js`, con el mismo estilo de simulación de Supabase que `proveedores.test.js`: validaciones, 403 por empresa ajena, cálculo de vencimiento, ISV y total, 409 por repetido, y la traducción de los errores de la función a 400 o 409.

## 6. Orden de entrega (un PR por paso)

1. `portal.js` + menú con enlaces (Proveedores sigue igual por fuera).
2. Facturas: servicio, rutas, pruebas, pantalla y `sw.js`.
3. Migración 05 + Pagos: servicio, rutas, pruebas y pantalla.
4. Datos demo y recorrido de la sección 15.

## 7. Lo que queda a criterio de quien construye

- Nombres internos de funciones y clases CSS, siguiendo los de `admin.js` y `estilos.css`.
- El texto exacto de los mensajes de error (en español, sin tecnicismos).
- Cómo se ve el `<dialog>` en el teléfono, siempre que no haya scroll horizontal.

## 8. Riesgo a decidir antes de que la cliente cargue datos reales

ADR-005 dice que Vercel es solo para la clase y que la producción real va al dominio de la empresa (ADR-004). Antes de que la cliente use el sistema con sus datos hay que decidir dónde corre y con qué base de datos. No bloquea este trabajo.

## 9. Fase 2: el resto del sistema

Todo se apoya en lo de la Fase 1: `portal.js`, el servicio de facturas (saldo y estado) y la función `registrar_pago`. Cada módulo es su propio PR, con sus pruebas. Lo marcado **(por confirmar con la cliente)** no se da por decidido.

### 9.1 Proveedores: crear y editar

- En `/admin`, botones **Nuevo proveedor** y **Editar** que abren un `<dialog>` con los datos y el CAI (número, rango desde–hasta y fecha límite). Usa el `POST` y el `PUT` que ya existen.
- **Desactivar** en vez de borrar (`activo = false`): un proveedor con facturas no se puede borrar (la base lo impide) y su historial tiene que seguir visible.
- Nueva ruta `PATCH /api/proveedores/:id/estado` para activar o desactivar.

### 9.2 Vencimientos (`/vencimientos`)

- `GET /api/vencimientos?empresa_id` (16/12/2026): el servidor toma las facturas con saldo y las clasifica con la fecha de hoy en Honduras. Se hizo en el backend y no en el navegador para probar la regla con Jest y para que Inicio (9.5) use la misma clasificación.
- Agrupa las facturas en **Vencidas**, **Vencen en 7 días** y **Vencen en 30 días**, cada una con el total por moneda.
- Cada fila tiene **Registrar pago**, que abre `/pagos` con el proveedor y la factura ya marcados (`/pagos?proveedor=…&factura=…`).
- Los plazos de 7 y 30 días quedan como constantes, igual que `DIAS_AVISO_CAI` **(por confirmar con la cliente)**.

### 9.3 Reportes (`/reportes`)

Tres reportes. El estado de cuenta tiene botón **Exportar a Excel**, que es lo que pide requisitos.md; balance y pendientes se ven en pantalla (16/12/2026). Tramos y reglas definitivos en requisitos.md (16/12/2026).

1. **Estado de cuenta por proveedor** (`GET /api/reportes/estado-cuenta?empresa_id&proveedor_id&fecha_corte`)
   - Movimientos en orden de fecha: las facturas como cargos y los pagos aplicados como abonos, con fecha, tipo, número, referencia, vencimiento, días vencidos, monto del documento, monto pendiente y saldo acumulado.
   - Días vencidos = fecha de corte − fecha de vencimiento (regla de requisitos.md).
   - Distribución de la mora: no vencido, 1-30, 31-60, 61-90 y más de 91 días **(tramos por confirmar con la cliente)**.
   - Solo cuenta lo que existía a la fecha de corte, para poder sacar un estado de cuenta de un mes anterior.
2. **Balance por proveedor** (`GET /api/reportes/balances?empresa_id`): total facturado, pagado y saldo de cada proveedor, por moneda.
3. **Facturas pendientes** (`GET /api/reportes/pendientes?empresa_id`): todas las facturas con saldo, con su mora.

**Excel:** la ruta del estado de cuenta acepta `&formato=xlsx` y el backend arma el archivo con la librería `exceljs` (decisión mía). Se descartó armarlo en el navegador porque la CSP no permite scripts de terceros sin copiarlos a `vendor/`, y en el backend el cálculo queda probado con las mismas pruebas que el JSON. Los cálculos de mora van en un servicio aparte (`reportes.servicio.js`) con funciones puras, fáciles de probar.

### 9.4 Adjuntos

- Un *bucket* **privado** de Supabase Storage llamado `adjuntos`, con la ruta `empresa_id/factura_id/<uuid>.<ext>`.
- **El archivo no pasa por la API:** las funciones de Vercel aceptan cuerpos de hasta unos 4.5 MB, y el límite pedido es 10 MB. Por eso:
  1. `POST /api/facturas/:id/adjuntos/subida` revisa el acceso, que la factura no esté anulada, el tipo (PDF, JPG o PNG) y el tamaño declarado, y devuelve un permiso de subida firmado.
  2. El navegador sube el archivo directo a Supabase (la CSP ya permite `*.supabase.co`). El depósito también rechaza lo que no sea PDF, JPG o PNG o pase de 10 MB.
  3. `POST /api/facturas/:id/adjuntos` confirma: verifica que la ruta es de esa factura, que el archivo existe y que su tamaño y tipo reales cumplen (si no, lo quita), y recién ahí guarda la fila en `adjuntos` con quién lo subió (la columna `url` guarda la ruta interna, no un enlace público).
- **Ver:** `GET /api/facturas/:id/adjuntos/:adjuntoId/enlace` devuelve un enlace firmado que vence en 60 segundos; el navegador lo abre en otra pestaña, donde también se puede descargar.
- **Anular:** `POST /api/facturas/:id/adjuntos/:adjuntoId/anular`, con motivo. El archivo no se borra ni del depósito ni de la tabla (migración 11).
- Una factura tiene un solo archivo vigente: la API responde 409 si ya tiene uno, y la base lo asegura con un índice único parcial (migración 12). En una anulada no se suben (decisión de la autora, 16/12/2026).
- En `/facturas`, el detalle de la factura tiene la sección "Archivo de la factura" para subir, ver y anular. "Adjuntar archivo" solo aparece si no hay uno vigente; los anulados quedan plegados bajo "Ver N anulados", con su motivo. En la lista de facturas, un clip junto al número indica que la factura tiene su archivo vigente (`GET /api/facturas` devuelve `tiene_archivo`).

### 9.5 Inicio (`/inicio`)

- `GET /api/resumen?empresa_id` reutiliza el servicio de facturas, la clasificación de Vencimientos (9.2) y la lista de pagos, y devuelve: saldo total por moneda, monto vencido, lo que vence en los próximos 7 días y los últimos 5 pagos sin anular.
- La cantidad de proveedores con el CAI por vencer la cuenta la pantalla con `cai-proveedor.js`, el mismo que usa la lista de proveedores, para que los avisos de 15 y 7 días sigan en un solo lugar (16/12/2026).
- Es la pantalla de llegada después del login. Proveedores sigue en `/admin`, para no romper el recorrido de la sección 15.

### 9.6 Anular pagos y facturas

- Migración `06_anulaciones.sql`: columnas `anulado_at`, `anulado_por` y `motivo_anulacion` en `pagos` y `facturas`. La vista `facturas_saldo` deja de contar las aplicaciones de pagos anulados y no muestra facturas anuladas.
- Función `anular_pago(pago_id, usuario_id, motivo)`, todo o nada como `registrar_pago`, con su fila en `auditoria`. La factura vuelve a tener saldo sola, porque el saldo se calcula.
- Una factura solo se puede anular si no tiene pagos activos aplicados.
- **Nunca se borra nada:** la anulación deja el registro visible y tachado.
- Quién puede anular: **(por confirmar con la cliente)**. Mientras tanto, los dos perfiles pueden hacerlo y queda registrado quién fue.

### 9.7 Tipo de cambio

- Tabla `tipos_cambio (fecha, tasa, registrado_por)`. Al registrar una factura o un pago en dólares, el formulario sugiere la tasa del día y se puede cambiar.
- Cada documento guarda su propia tasa (ya es así), así que cargar una tasa nueva no cambia nada anterior, como pidió la cliente.
- La tasa se ingresa a mano una vez al día. Traerla sola del BCH queda sujeto a revisar si el BCH ofrece un servicio que se pueda consultar de forma estable; no se promete sin probarlo.

### 9.8 Usuarios y roles (`/usuarios`)

Es el módulo "Usuarios y roles" del README: administrar permisos según el perfil.

- **Rol en la sesión:** `verificarSesion` agrega a `req.usuario` el rol de cada empresa (`{ empresa_id, rol }`, de `empresa_usuarios.rol`). Un middleware `exigirRol('GERENTE')` protege las rutas que solo puede usar la Gerente.
- **Pantalla solo para la Gerente** (el menú no la muestra a la Analista, y la API responde 403 aunque alguien escriba la URL):
  - lista de las usuarias de la empresa con su rol y si están activas;
  - **Invitar usuaria:** `POST /api/usuarios` con correo, nombre y rol. El backend usa `supabase.auth.admin.inviteUserByEmail` (llave de servicio): Supabase le manda un correo para que ella ponga su propia contraseña. El sistema nunca ve ni guarda contraseñas (ADR-004). Después crea la fila en `usuarios` y la membresía en `empresa_usuarios`.
  - **Cambiar rol** y **desactivar / activar** (`PATCH /api/usuarios/:id`): cambia `empresa_usuarios.rol` y `activo`. Desactivar corta el acceso a esa empresa al instante, porque `verificarSesion` solo cuenta membresías activas.
  - Una Gerente no puede quitarse su propio rol ni desactivarse, para que la empresa nunca quede sin nadie que administre.
- Cada cambio queda en `auditoria`.
- **Qué puede hacer cada perfil** **(por confirmar con la cliente)**. Propuesta: las dos registran proveedores, facturas y pagos (ya confirmado para pagos); solo la Gerente administra usuarias, anula movimientos y desactiva proveedores.

### 9.9 Orden propuesto para la Fase 2

Del más útil y chico al más grande, para negociarlo con la cliente:

1. Proveedores: crear y editar.
2. Vencimientos.
3. Reportes y Excel (estado de cuenta primero).
4. Adjuntos.
5. Inicio.
6. Usuarios y roles.
7. Anulaciones.
8. Tipo de cambio.

### 9.10 Dónde queda cada módulo del README

Para que ningún módulo prometido en el README se pierda:

Estado al 16/12/2026:

| Módulo del README | Dónde se cumple | Estado |
|---|---|---|
| Autenticación | Login con Supabase Auth (ADR-004), `verificarSesion` | Hecho |
| Usuarios y roles | 9.8 | Pendiente: los permisos de cada perfil están por confirmar con la cliente |
| Proveedores | Lista con estado del CAI · crear, editar, desactivar y tabla de CAI en 9.1 | Hecho (el aviso del CAI por correo, en pausa hasta tener el dominio de la empresa) |
| Facturas (con adjunto) | Registro y seguimiento en 5.2 · adjunto en 9.4 | Hecho |
| Cuentas por pagar | Saldo y estado por factura en 5.2 · Vencimientos en 9.2 · Inicio en 9.5 | Hecho |
| Pagos | 5.3 · anulación en 9.6 | Hecho |
| Reportes | 9.3 | Hecho |
| Tipo de cambio | 9.7 | Parcial: cada documento guarda su tasa; falta sugerir la tasa del día |

### 9.11 Preguntas para la cliente (originales; ver sección 10 para las respondidas)

1. ¿Los tramos de mora (1-30, 31-60, 61-90, +91) son los que usa hoy?
2. ¿Los avisos de vencimiento a 7 y 30 días le sirven, o prefiere otros plazos? (También sigue pendiente confirmar los 30 días de aviso del CAI.)
3. ¿Quién puede anular un pago o una factura?
4. ¿Una factura con el CAI vencido se debe bloquear o solo avisar?
5. ¿El estado de cuenta en Excel tiene que verse igual que el que usa hoy?

## 10. Lo que cambió con la respuesta de la cliente (10/12/2026)

### 10.1 Factura con gravado y exento

- Columnas nuevas en `facturas`: `subtotal_gravado` y `subtotal_exento`. `subtotal` se mantiene como la suma de los dos, para no romper lo que ya lo lee.
- `isv = redondeo(gravado × isv_porcentaje / 100)` y `total = gravado + exento + isv` (el "valor bruto total"). La base lo exige con restricciones `check`.
- La tasa sigue siendo 15 % por defecto y modificable (decisión 1); lo que se "calcula automáticamente" (decisión 9) es el monto del impuesto.
- Facturas ya guardadas: todo su subtotal pasa a gravado, que es como se calculó su ISV.
- Migración `05_facturas_gravado_exento.sql`.

### 10.2 Proveedor completo y CAI por rango

- Columnas nuevas en `proveedores`: `codigo` (único por empresa), `direccion`, `limite_credito`, `plazo_credito_dias`, `codigo_pais`, `descuento_porcentaje`, `pbx`, `tipo` (`LOCAL` / `EXTRANJERO`), `categoria`, `centro_costo`, y del contacto responsable: `contacto_nombre`, `contacto_email`, `contacto_telefono`.
- `rtn` pasa a ser el identificador fiscal: **14 dígitos si es local** (RTN); si es extranjero, texto libre (NIT u otro).
- **Tabla `proveedor_cai`** (`proveedor_id`, `cai`, `rango_desde`, `rango_hasta`, `fecha_limite`, `activo`). Las columnas `cai*` de `proveedores` se copian ahí y después se eliminan.
- Al registrar una factura, el servidor busca el CAI del proveedor **cuyo rango contiene el número de la factura** y copia ese CAI en la factura (ADR-003 se actualiza). Si ninguno lo contiene, avisa (no bloquea: falta confirmar si se bloquea, pregunta 4 de 9.11).
- El `plazo_credito_dias` del proveedor llena solo los días de crédito al registrar la factura (se pueden cambiar).
- Pantalla de Proveedores con crear y editar (antes 9.1), con pestaña o sección para su tabla de CAI.

**Cómo quedó, parte A: base y API (15/12/2026).** Las reglas que decidió la autora están en `docs/requisitos.md`.
- Migración `10_proveedor_completo.sql`: columnas de la ficha (código obligatorio y único por empresa, `tipo_proveedor`, `codigo_pais`, límite con su moneda, plazo, descuento, PBX, categoría, centro de costo y contacto), con sus `check`. Tabla `proveedor_cai` con el rango en formato SAR (`000-001-01-00000001`); el desde y el hasta comparten el punto de emisión. Funciones `registrar_cai` (bloquea el proveedor y rechaza rangos que se cruzan) y `cambiar_estado_cai` (`OK`, `NO_EXISTE`, `SE_CRUZA`). Los CAI que estaban en `proveedores` se copian y las columnas viejas se quitan.
- API: `GET /api/proveedores` trae `cais` y `cai_actual` (el activo que vence más tarde); `incluir_inactivos=true` para la pantalla de Proveedores. `PATCH /api/proveedores/:id/estado`, `POST /api/proveedores/:id/cai` y `PATCH /api/proveedores/:id/cai/:caiId/estado`. 409 si se repite el código o el RTN.
- La factura copia el CAI activo cuyo rango contiene su número (`cai.servicio.js`); si ninguno lo cubre se guarda sin CAI. A un proveedor desactivado no se le registran facturas. El formulario de la factura avisa con el mismo criterio y toma los días de crédito del plazo del proveedor.
- Parte B pendiente: pantallas para crear y editar proveedores, su tabla de CAI y desactivar.

### 10.3 Alertas de CAI a 15 y 7 días

- En el sistema: estados "Vence en ≤ 15 días" (naranja) y "Vence en ≤ 7 días" (rojo), con constantes `DIAS_AVISO_CAI = [15, 7]` en un solo lugar.
- Por correo: una ruta `POST /api/tareas/avisos-cai`, protegida con un secreto, que una **tarea programada de Vercel** (*cron*) llama una vez al día. Revisa los CAI que vencen exactamente en 15 o en 7 días y manda un correo a las usuarias de la empresa. El envío usa un servicio de correo (por ejemplo Resend), **que requiere crear una cuenta y una llave: eso lo hace la autora**.

### 10.4 Recargos e intereses

- Tabla `recargos` (`factura_id`, `fecha`, `tipo` `INTERES` / `RECARGO`, `concepto`, `monto`, `created_by`, anulación).
- Suben el saldo de la factura sin tocar su total original.

### 10.5 Notas de crédito

- Tabla `notas_credito` (`factura_id`, `numero`, `fecha`, `motivo`, `monto`, `created_by`, anulación). El número no se repite por proveedor.
- Una nota de crédito nunca supera el saldo de la factura (misma regla que los pagos, con el mismo bloqueo `for update`).

### 10.5.1 Cómo quedó (PR 4, 13/12/2026)

- Migración `08_notas_y_recargos.sql`: `registrar_recargo`, `registrar_nota_credito` y `anular_movimiento` (un solo código para recargos y notas; la tabla sale del tipo, nunca del navegador). Todas bloquean la factura con `for update` mediante `bloquear_factura_activa` y dejan la fila en `auditoria`.
- Decisiones de la autora (13/12/2026): un recargo no se anula si el saldo quedaría negativo (`DEJA_SALDO_NEGATIVO`: primero se anula el pago); una nota anulada libera su número (índice único parcial `uq_notas_credito_numero_activa`); en una factura anulada no se registran notas ni recargos.
- API anidada en Facturas (la sesión se revisa una vez): `GET /api/facturas/:id/movimientos`, `POST /api/facturas/:id/recargos`, `POST /api/facturas/:id/notas-credito` y `POST /api/facturas/:id/(recargos|notas-credito)/:movimiento/anular`.
- Pantalla: botón "Detalle" en cada factura, con el desglose del saldo, la lista de recargos y notas, y sus formularios. El diálogo de anular es uno solo (`js/anular.js`) para facturas, recargos y notas.
- Anular pagos (16/12/2026): migración `09_anular_pago.sql` con `anular_pago` (todo o nada, bloquea las facturas del pago, deja la fila en `auditoria`; códigos `OK`, `SIN_MOTIVO`, `NO_EXISTE`, `YA_ANULADO`), ruta `POST /api/pagos/:id/anular` y botón en `/pagos`. Las cuatro rutas de anular (factura, pago, recargo y nota) comparten `rutas/anulacion.js`, y el diálogo lo crea `js/anular.js`.

### 10.6 Saldo y anulaciones

- La vista `facturas_saldo` pasa a calcular `saldo = total + recargos − pagos − notas de crédito`, sin contar lo anulado. **Es el único lugar** donde se calcula el saldo: `registrar_pago` y las notas de crédito lo leen de ahí.
- Anulación (antes 9.6) para facturas, pagos, notas de crédito y recargos: `anulado_at`, `anulado_por`, `motivo_anulacion`. Nada se borra. La base exige que toda anulación diga quién la hizo.
- Una factura anulada queda con estado `ANULADA` y saldo 0 (consecuencia de "sin contar lo anulado").
- Migración `06_saldo_y_anulaciones.sql`, con su prueba en `database/pruebas/06_saldo_y_anulaciones.sql` (corre en Supabase y termina en `rollback`).
- Cómo se anula (decisión de la autora, 10/12/2026): la Gerente y la Analista pueden; el motivo es obligatorio (también en la base); una factura con pagos, notas o recargos activos no se anula hasta anular esos; la anulada sigue visible en gris con su motivo.
- Función `anular_factura(factura, empresa, usuaria, motivo)`: todo o nada, bloquea la factura con `for update`, deja la fila en `auditoria` y devuelve un código (`OK`, `SIN_MOTIVO`, `NO_EXISTE`, `YA_ANULADA`, `TIENE_MOVIMIENTOS`) que la API traduce. Ruta `POST /api/facturas/:id/anular`; quién anula sale de la sesión.

### 10.7 Orden de trabajo nuevo

Cada paso es un PR, que la autora revisa, sube y mergea:

1. **Facturas con gravado y exento** + alertas de CAI a 15 y 7 días en el sistema (en el PR de Facturas que ya está abierto).
2. **Saldo de un solo lugar y anulaciones** (migración con `recargos`, `notas_credito`, columnas de anulación y la vista nueva).
3. **Pagos** (`registrar_pago` y pantalla, antes Tareas 3 y 4).
4. **Notas de crédito y recargos** (API y pantalla dentro del detalle de la factura).
5. **Proveedor completo y tabla de CAI** (migración, API, pantalla con crear y editar).
6. **Alertas de CAI por correo** (necesita la cuenta del servicio de correo).
7. Datos demo y recorrido de la sección 15.
8. Lo demás de la sección 9 (Vencimientos, Reportes, Adjuntos, Inicio, Usuarios y roles, tipo de cambio).
