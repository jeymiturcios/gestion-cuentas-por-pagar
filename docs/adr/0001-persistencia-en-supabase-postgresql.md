# ADR-001: Guardar los datos en PostgreSQL administrado por Supabase

- **Estado:** Aceptada
- **Fecha:** 04/12/2026

## Contexto

Hoy la empresa controla sus cuentas por pagar en hojas de Excel. El saldo de
cada proveedor se calcula y se digita a mano, lo que produce errores.

Los datos tienen relaciones fuertes: una empresa tiene proveedores, un
proveedor tiene facturas, y un mismo cheque puede pagar varias facturas.
Se manejan dos empresas y la información de una no debe mezclarse con la de
la otra.

El sistema lo usan dos personas, el presupuesto es bajo y no hay nadie en la
empresa que administre servidores. Además, cada factura puede tener un
documento adjunto privado (PDF, JPG o PNG).

## Decisión

Usar PostgreSQL administrado por Supabase para los datos, y Supabase Storage
para los adjuntos.

Las reglas que protegen el dinero viven en la base de datos, no solo en la API:

- Llaves foráneas compuestas `(id, empresa_id)`: una factura no puede apuntar
  al proveedor de otra empresa.
- `check (total = subtotal + isv)` en cada factura.
- El saldo se calcula en la vista `facturas_saldo` a partir de facturas y
  pagos; nunca se guarda ni se digita.
- Seguridad por fila (RLS) activada en todas las tablas.

Alternativas consideradas:

| Opción | Por qué no |
|---|---|
| Seguir con Excel o Google Sheets | Es el problema que se quiere resolver: sin integridad ni control de quién cambió qué |
| Base de datos de documentos (MongoDB, Firebase) | Los datos son relacionales; las reglas de integridad tendrían que vivir solo en el código |
| PostgreSQL en un servidor propio | Alguien tendría que instalarlo, respaldarlo y parcharlo |

## Consecuencias

**Lo que se gana:**

- La base misma rechaza datos inconsistentes, aunque la API tenga un error.
- No hay servidor que administrar; la base, los archivos y la autenticación
  vienen en el mismo servicio.
- El costo es bajo para dos usuarias.

**Lo que se sacrifica:**

- Dependencia del proveedor: mudarse de Supabase después costaría trabajo,
  sobre todo Storage y la autenticación.
- El plan gratuito tiene límites de uso y de respaldos; antes de producción
  hay que revisar si alcanza.
- La API usa la clave de servicio, que ignora RLS. Las políticas protegen el
  acceso con la clave pública, pero la API debe filtrar por empresa en cada
  consulta.