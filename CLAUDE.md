# Cómo trabajamos en este proyecto

Proyecto final de ISW2: Sistema de Gestión de Cuentas por Pagar para una cliente real.
Código de verificación: `LEARN-CAP-1DDC923F`.

Josselyn es la autora y la responsable del proyecto. Lo sustenta ante el profesor y tiene que poder explicar cada línea. Claude escribe código, pero **nada llega a `main` sin que ella lo revise y lo apruebe**.


## Reglas del negocio: no se tocan

Las reglas del negocio **nunca se cambian, se relajan ni se "interpretan"** sin que Josselyn lo decida. Eso incluye no cambiarlas para que una prueba pase, para simplificar el código o porque parezca un error. Si Claude cree que una regla está mal o le falta algo, **lo pregunta y no toca el código** hasta tener la respuesta.

La fuente es `docs/requisitos.md`. Hoy son:

- **Vencimiento** = fecha de la factura + días de crédito.
- **Montos de la factura:** subtotal gravado y subtotal exento por separado. **ISV** = gravado × tasa (15 % por defecto, modificable en cada factura; 0 % es válido). El exento no paga ISV.
- **Total bruto** = gravado + exento + ISV. El servidor lo calcula; nunca se acepta el que manda el navegador.
- **Moneda:** cada factura y cada pago en una sola moneda (lempiras o dólares). Las monedas no se suman entre sí.
- **Tipo de cambio:** cada documento guarda la tasa del día en que se registró. Una tasa nueva no cambia documentos anteriores.
- **CAI:** cada proveedor tiene una tabla de CAI, cada uno con su rango numérico y su fecha límite; la factura guarda una copia del que usó. Alertas con **15 y 7 días** de anticipación, en el sistema y por correo.
- **Pagos:** se aplican por factura; un mismo cheque puede pagar varias facturas. Nunca se aplica más que el saldo.
- **Recargos e intereses:** valores adicionales ligados a la factura, separados de su valor original.
- **Notas de crédito:** ligadas a la factura original (número, fecha, motivo, importe); bajan su saldo. Nunca más que el saldo.
- **Saldo** = total bruto + recargos − pagos − notas de crédito, sin contar lo anulado (se calcula, no se guarda a mano).
- **Nada se borra:** facturas, pagos, notas de crédito y recargos se **anulan** y conservan su historial.
- **Anular:** la Gerente y la Analista pueden; el motivo es obligatorio y queda quién y cuándo. Una factura con pagos, notas de crédito o recargos activos no se anula hasta anular esos. La anulada sigue visible, con estado "Anulada" y saldo 0.
- **Quién registra:** la Gerente y la Analista pueden registrar pagos; siempre queda constancia de quién lo hizo.
- **Días vencidos** = fecha de corte del reporte − fecha de vencimiento.
- **Adjuntos:** PDF, JPG o PNG, máximo 10 MB.
- **Confidencialidad:** acceso solo con sesión, archivos privados y datos ficticios en el repo, las demos y las capturas.

Lo que en el diseño dice **"por confirmar con la cliente"** no es regla todavía: no se implementa como definitivo hasta que Josselyn lo confirme y quede anotado con fecha en `docs/requisitos.md`.

## Reglas para el código

- **Sin funciones dios.** Una función hace una cosa. Si una función valida, consulta y arma la respuesta, se divide.
- **Sin code smells:** nada duplicado (lo común va a un módulo compartido, como `rutas/acceso.js` o `js/portal.js`), sin números mágicos (constantes con nombre), sin código muerto ni comentado.
- **Separación de capas (ADR-002):** las rutas traducen HTTP (estado y mensaje); los servicios tienen la lógica y hablan con Supabase. Un servicio nunca devuelve códigos HTTP.
- El servidor **recalcula** todo lo que importa (vencimiento, ISV, total, monto de un pago). Nunca confía en un total que manda el navegador.
- Mensajes al usuario en español, sin tecnicismos.
- Frontend sin build (ADR-006). Sin `<script>` en línea, salvo la línea que registra `sw.js`, copiada exacta (la CSP la permite por su hash).
- Datos siempre ficticios en el repo, en las pruebas y en las capturas.

## Reglas para las pruebas

Una IA puede escribir pruebas que solo confirman su propio código. Para evitarlo:

1. **Primero en rojo.** Cada prueba se corre antes de que exista el código y tiene que fallar por la razón esperada.
2. **Los valores esperados salen de los requisitos**, no del código. Por ejemplo: L 10,000 con ISV de 15 % da L 11,500, que es la cuenta que haría la cliente a mano.
3. **Prueba de sabotaje.** Antes de dar algo por terminado, Claude rompe a propósito una regla en el código (por ejemplo, quita el control de acceso o cambia el redondeo) y muestra que alguna prueba falla. Si nada falla, falta una prueba.
4. Se prueban también los casos malos: empresa ajena (403), datos inválidos (400), repetidos (409) y fallas de la base (500).
5. Cobertura del backend: **no bajar de 96.92 %** de líneas.
6. Lo que Jest no puede probar (funciones SQL, pantallas) se verifica a mano con pasos escritos, y Claude dice qué no pudo verificar.

## Flujo de cada tarea

1. Claude escribe el código y las pruebas en una rama `feature/...`.
2. Claude corre las pruebas, la cobertura y la prueba de sabotaje, y muestra los resultados reales.
3. Claude explica qué cambió y por qué (lo que hay que entender para la sustentación).
4. Josselyn revisa el diff. Si pide cambios, se corrigen.
5. Claude le pasa los comandos del commit, del push y el texto del PR. Josselyn los ejecuta ella, en ese orden, cuando lo decida.

## Comandos

```powershell
cd backend; npm test                 # pruebas
cd backend; npm run test:coverage    # pruebas + cobertura (resumen en coverage/)
vercel dev                           # desde la RAÍZ: páginas + API como en producción, en http://localhost:3000
```

Para `vercel dev`: las claves van en un `.env` en la raíz (lee `.env`, no `.env.local` ni `backend/.env`), y el puerto 3000 tiene que estar libre (no correr `npm run dev` del backend al mismo tiempo). La base de datos es la misma de producción: solo datos ficticios.

