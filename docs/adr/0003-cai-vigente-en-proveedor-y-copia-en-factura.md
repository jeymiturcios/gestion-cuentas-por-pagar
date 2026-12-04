# ADR-003: Guardar el CAI vigente en el proveedor y una copia en cada factura

- **Estado:** Aceptada
- **Fecha:** 20/11/2026

## Contexto

Cada factura que emite un proveedor lleva un CAI (Código de Autorización de
Impresión) autorizado por el SAR. El CAI tiene un rango de números de factura
autorizado y una fecha límite de emisión. Cuando vence, el proveedor obtiene
uno nuevo.

En el esquema inicial (migración 01), el CAI y su rango se escribían en cada
factura. Eso obligaba a digitar el mismo dato una y otra vez, con riesgo de
errores, y no permitía avisar cuando un CAI estaba por vencer.

La cliente confirmó el 19/11/2026 que el CAI se configura una sola vez por
proveedor, con su rango y su fecha de vencimiento, y que el sistema debe
alertar cuando esté próximo a vencer.

## Decisión

Guardar el CAI vigente en la tabla `proveedores` (migración 02), con cuatro
columnas: `cai`, `cai_rango_desde`, `cai_rango_hasta` y `cai_fecha_limite`.

Conservar `facturas.cai` como copia del CAI con que se emitió cada factura,
para que el histórico no cambie cuando el proveedor renueve su CAI.

Agregar el índice `(empresa_id, cai_fecha_limite)` para consultar rápido los
CAI próximos a vencer.

La API exige que, si un proveedor tiene CAI, también tenga el rango completo
y la fecha límite (`validarProveedor`).

Alternativas consideradas:

| Opción | Por qué no |
|---|---|
| Dejar el CAI solo en cada factura | Se digita muchas veces y no permite la alerta de vencimiento |
| Tabla aparte con el historial de CAI de cada proveedor | Es más completa, pero hoy nadie necesita consultar CAI viejos; la copia en cada factura alcanza (YAGNI) |

## Consecuencias

**Lo que se gana:**

- El CAI se escribe una vez por proveedor y no en cada factura.
- La alerta de vencimiento es una consulta simple sobre `proveedores`.
- Las facturas viejas conservan el CAI con que se emitieron.

**Lo que se sacrifica:**

- Cuando un proveedor renueva su CAI, el anterior se reemplaza en
  `proveedores`; solo queda registrado en las facturas que lo usaron.
- Copiar el CAI a la factura al registrarla es responsabilidad de la API, y
  todavía no está implementado.

**Pendiente:**

- Validar que el número de cada factura esté dentro del rango autorizado.
- Decidir si `facturas.rango_cai` (de la migración 01) se mantiene como copia
  o se elimina.
- Definir con la cliente los días de anticipación de la alerta.