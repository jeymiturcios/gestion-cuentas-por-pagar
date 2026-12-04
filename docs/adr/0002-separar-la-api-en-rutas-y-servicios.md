# ADR-002: Separar la API en rutas y servicios

- **Estado:** Aceptada
- **Fecha:** 26/11/2026

## Contexto

Con el módulo de proveedores, `app.js` concentraba todo: creaba la
aplicación, definía las rutas, validaba los datos y hacía las consultas a
Supabase. Eran unas 120 líneas con un solo módulo.

Faltan facturas, pagos y reportes. Si todo seguía en `app.js`, el archivo
iba a crecer con cada módulo y cualquier cambio obligaba a leerlo completo.
Además, las rutas POST y PUT repetían las mismas validaciones (corregido
antes en el commit `40a691c` con `validarProveedor`).

## Decisión

Organizar la API en capas, cada una con una sola responsabilidad:

| Archivo | Responsabilidad |
|---|---|
| `app.js` | Configura la aplicación (JSON, CORS, `/api/health`, 404) y monta las rutas |
| `rutas/<modulo>.rutas.js` | Traduce HTTP: lee la petición y elige el código de estado (201, 400, 404, 500) |
| `servicios/<modulo>.servicio.js` | Reglas del negocio y consultas a la base |
| `supabase.js` | Cliente único de Supabase, configurado con variables de entorno |

Las dependencias van en una sola dirección:
rutas → servicio → cliente de Supabase. Un servicio no conoce `req` ni `res`.

Cada módulo nuevo sigue la misma convención: `facturas.rutas.js` y
`facturas.servicio.js`, montados con una línea en `app.js`.

Alternativas consideradas:

| Opción | Por qué no |
|---|---|
| Dejar todo en `app.js` | Crece con cada módulo y mezcla HTTP con reglas de negocio |
| Arquitectura hexagonal con patrón Repository e inyección de dependencias | Más flexible, pero agrega capas que hoy nadie necesita: una base, una desarrolladora y dos usuarias (KISS, YAGNI) |
| MVC completo con controladores aparte de las rutas | Una capa más sin beneficio con el tamaño actual |

## Consecuencias

**Lo que se gana:**

- Cada archivo tiene una sola razón para cambiar: si cambia un código de
  estado se toca la ruta; si cambia una regla, el servicio.
- Agregar un módulo es crear dos archivos y una línea en `app.js`, sin
  tocar los módulos que ya funcionan.
- Las pruebas recorren la API completa con Supertest y reemplazan solo el
  cliente de Supabase (`jest.mock('../src/supabase')`).

**Lo que se sacrifica:**

- El servicio llama a Supabase directamente; no hay inversión de
  dependencias. Para probarlo sin base hay que reemplazar el módulo
  completo con `jest.mock`, y cambiar de base obligaría a reescribir los
  servicios.
- Validaciones y consultas conviven en el mismo servicio.

**Cuándo revisar esta decisión:**

- Si un servicio pasa de unas 150 líneas, separar las validaciones en su
  propio archivo.
- Si aparece una segunda fuente de datos (por ejemplo, el tipo de cambio
  del BCH), introducir el patrón Repository para ese caso.