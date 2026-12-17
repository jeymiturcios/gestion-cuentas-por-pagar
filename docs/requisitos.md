# Requisitos del sistema

> Código de verificación: `LEARN-CAP-1DDC923F`

Fuente: reunión con la cliente del sábado 07/11/2026, correo de seguimiento y documentos de ejemplo. Este documento solo contiene campos y reglas; no incluye datos reales de proveedores ni de la empresa.

## 1. Ingreso de facturas

Campos requeridos:

- Fecha de la factura
- Fecha de vencimiento
- Días de crédito
- Proveedor
- Rango de CAI
- Número de factura
- Subtotal (en lempiras o dólares)
- ISV
- Total

Reglas:

- El vencimiento se calcula a partir de la fecha de la factura y los días de crédito.
- Cada factura se registra en una sola moneda (lempiras o dólares).
- Cada factura puede tener un documento adjunto (PDF, JPG o PNG, máximo 10 MB) vinculado a ella.

## 2. Procesar pagos o abonos

Campos requeridos:

- Fecha
- Monto (en lempiras o dólares)
- Forma de pago: cheque o transferencia
- Banco: BAC, Occidente, Atlántida, Ficohsa, Banpaís o Promerica
- Número de cuenta bancaria
- Número de cheque o referencia de la transferencia
- Proveedor (selección)
- Factura a pagar (selección)

Reglas:

- Los abonos se aplican por factura individual.
- Un cheque puede pagar dos o más facturas, según si están vencidas.
- El saldo de cada factura se recalcula automáticamente.

## 3. Reportería

- Estado de cuenta por proveedor, exportable a Excel.
- Balances por proveedor.
- Facturas pendientes de pago.

El estado de cuenta de ejemplo incluye: fecha, tipo, número, referencia, fecha de vencimiento, días vencidos, monto del documento, monto pendiente, saldo acumulado, saldo total y distribución de la mora (no vencido, 1-30, 31-60, 61-90 y más de 91 días).

Regla: los días vencidos son la diferencia entre la fecha de corte del reporte y la fecha de vencimiento.

## 4. Proveedores

El sistema debe permitir crear y mantener perfiles de proveedores con, al menos: nombre o razón social, nombre comercial y número de teléfono. Se cargará un listado inicial y se agregarán más proveedores con el tiempo.

## 5. Usuarios y confidencialidad

- Dos perfiles: Gerente administrativa y Analista contable.
- Toda la información debe manejarse de forma confidencial: acceso solo con sesión, archivos privados y datos ficticios en repositorio, demostraciones y capturas.

## Decisiones confirmadas por la cliente

Confirmadas por correo de la Gerente administrativa (07/11/2026 y 19/11/2026):

1. **ISV:** se aplica 15% de forma predeterminada, con la opción de modificarlo
   en cada factura.
2. **Tipo de cambio:** se toma el del Banco Central de Honduras, sin alterar el
   histórico. Cada factura y cada pago conservan la tasa vigente al momento de
   registrarse; una tasa publicada después no modifica documentos anteriores.
3. **CAI:** se configura una sola vez por proveedor, incluyendo el rango
   autorizado y la fecha de vencimiento. El sistema debe alertar cuando un CAI
   esté próximo a vencer.
4. **Registro de pagos:** tanto la Gerente administrativa como la Analista
   contable pueden registrar pagos, dejando siempre constancia de quién realizó
   cada movimiento.
5. **Aplicación de pagos:** los abonos se aplican por factura individual, y un
   mismo cheque puede pagar dos o más facturas según si están vencidas.

Confirmadas por correo de la Gerente administrativa en respuesta a las consultas
del 04/12/2026 (recibido el 10/12/2026):

6. **Corrección de registros:** los registros no se eliminan definitivamente; se
   anulan y se conserva el historial.
7. **Vencimiento del CAI:** alertas con 15 y 7 días de anticipación, en el
   sistema y por correo electrónico, para pedir a tiempo la documentación
   actualizada.
8. **Información del proveedor:** código del proveedor, nombre o razón social,
   RTN/NIT, dirección, correo electrónico, límite de crédito, plazo de crédito,
   teléfono, código de país, porcentaje de descuento, número PBX, tipo
   (local o extranjero), categoría, centro de costo y la tabla de CAI del
   proveedor por rango numérico. Datos adicionales del contacto responsable o
   vendedor: nombre, correo electrónico y teléfono.
9. **Facturas con monto exento:** se ingresan por separado el subtotal gravado y
   el subtotal exento; el impuesto de 15 % se calcula automáticamente y el valor
   bruto total de la factura se muestra en otro campo.
10. **Recargos por pago atrasado:** los intereses o recargos se registran como
    valores adicionales, separados del valor original de la factura.
11. **Notas de crédito:** se registran vinculadas a la factura original, con
    número, fecha, motivo e importe, y se aplican al saldo pendiente,
    actualizando automáticamente el monto por pagar. Hoy se llevan en una
    columna de Excel con el número de la factura.

Cómo se aplican en el sistema (decisión de la autora, 10/12/2026):

- El impuesto se calcula solo sobre el subtotal gravado:
  `ISV = gravado × 15 %` y `total bruto = gravado + exento + ISV`. La tasa sigue
  siendo 15 % por defecto y modificable en cada factura (decisión 1).
- El CAI deja de ser uno solo por proveedor (decisión 3): cada proveedor tiene
  una tabla de CAI, cada uno con su rango y su fecha límite.
- `saldo = total bruto + recargos − pagos − notas de crédito`, contando solo
  los movimientos que no están anulados.

Cómo se anula (decisión de la autora, 10/12/2026, sobre la decisión 6):

- La Gerente y la Analista pueden anular; siempre queda quién, cuándo y por qué.
- El motivo de la anulación es obligatorio.
- Una factura con pagos, notas de crédito o recargos activos no se puede anular:
  primero se anulan esos movimientos.
- Una factura anulada sigue visible en la lista, en gris y con estado
  "Anulada"; su saldo es 0 y no suma en los totales.

Notas de crédito y recargos (decisión de la autora, 13/12/2026, sobre las
decisiones 10 y 11):

- Un recargo no se puede anular si el saldo de la factura quedaría negativo:
  primero se anula el pago que lo cubrió y después el recargo.
- Una nota de crédito anulada libera su número: se puede registrar otra con el
  mismo número para el mismo proveedor (igual que un cheque anulado).
- No se registran notas de crédito ni recargos en una factura anulada.

Ficha del proveedor y tabla de CAI (decisión de la autora, 15/12/2026, sobre
las decisiones 3 y 8):

- Obligatorios: código, razón social, nombre comercial, RTN/NIT, tipo (local o
  extranjero) y teléfono. Lo demás es opcional.
- El código lo escribe la usuaria (para usar los códigos que ya tiene) y no se
  repite dentro de la empresa.
- Código de país = el país del proveedor (HN, US, GT…). El límite de crédito
  se guarda con su moneda (lempiras o dólares); por ahora no bloquea facturas.
- Cualquier proveedor, local o extranjero, puede tener CAI.
- Dentro de un mismo proveedor, los rangos de sus CAI activos no se pueden
  cruzar: cada número de factura cae en un solo CAI.
- Al registrar una factura se copia el CAI cuyo rango contiene su número. Si
  ninguno lo contiene, o el CAI ya estaba vencido en la fecha de la factura, se
  avisa pero se deja guardar.
- Un proveedor o un CAI no se borra: se desactiva (deja de usarse en facturas
  nuevas y alertas, su historial sigue visible) y se puede volver a activar.
  Lo pueden hacer la Gerente y la Analista.

Vencimientos de facturas (decisión de la autora, 16/12/2026, **por confirmar
con la cliente**):

- La pantalla de Vencimientos agrupa las facturas con saldo en: vencidas,
  vencen en los próximos 7 días (desde hoy) y vencen del día 8 al 30.
- La fecha de corte es la fecha de hoy en Honduras.

Reportes (decisión de la autora, 16/12/2026, sobre la sección 3):

- Los tramos de mora son los del estado de cuenta de ejemplo de la cliente:
  no vencido, 1 a 30, 31 a 60, 61 a 90 y más de 90 días (el ejemplo dice
  "más de 91"; se toma como "más de 90" para que el día 91 tenga tramo).
- Cada moneda es una cuenta aparte en el estado de cuenta: lempiras y dólares
  no se suman.
- El estado de cuenta se puede sacar a cualquier fecha de corte: solo cuenta
  las facturas y los movimientos con fecha hasta ese día, sin lo anulado.
- Se exporta a Excel el estado de cuenta (lo que pide la sección 3); el balance
  y las facturas pendientes se ven en pantalla.

Archivos adjuntos de las facturas (decisión de la autora, 16/12/2026, sobre la
sección 1 y la decisión 6):

- Una factura tiene un solo archivo vigente, como dice la sección 1 ("un
  documento adjunto"). Para cambiarlo se anula el actual y se sube otro.
- Solo PDF, JPG o PNG de hasta 10 MB. El servidor revisa el archivo que de
  verdad llegó, no lo que dice el navegador.
- Los archivos son privados: solo se abren desde el sistema, con un enlace que
  vence en 60 segundos.
- Un archivo equivocado no se borra: se anula con motivo, y queda quién y
  cuándo. Ya no se puede abrir, y para que la lista no se llene de archivos
  que ya no sirven, los anulados quedan plegados bajo "Ver N anulados".
- A una factura anulada no se le suben archivos; los que ya tenía se siguen
  viendo.
