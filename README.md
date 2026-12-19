# Sistema de Gestión de Cuentas por Pagar

Aplicación web orientada al área administrativa y financiera de una empresa de
telecomunicaciones. Su propósito es facilitar el registro, seguimiento y control de las
obligaciones económicas adquiridas con proveedores.

El sistema centraliza la información de facturas, fechas de vencimiento, pagos y saldos
pendientes, y ofrece reportes para mejorar el control financiero y la toma de decisiones.
Reemplaza el control que hoy se lleva en hojas de Excel.


---

## Objetivo general

Desarrollar un sistema web que permita administrar y controlar las cuentas por pagar de una
empresa de telecomunicaciones, facilitando el seguimiento de las obligaciones con
proveedores y la generación de reportes financieros.

## Objetivos específicos

- Gestionar la información de los proveedores.
- Registrar y consultar facturas pendientes de pago.
- Controlar las fechas de emisión y vencimiento de las facturas.
- Registrar los pagos y abonos realizados a proveedores.
- Consultar los saldos pendientes y las obligaciones financieras.
- Generar estados de cuenta y reportes de balances y facturas pendientes por proveedor.
- Administrar el acceso al sistema mediante roles de usuario.

## Usuarios del sistema

| Rol | Responsabilidades |
|---|---|
| Gerente administrativa | Consultar el estado general de las cuentas por pagar, balances, obligaciones pendientes y reportes; supervisar la información registrada. |
| Analista contable | Registrar y actualizar proveedores, ingresar facturas, registrar pagos y abonos, y dar seguimiento a vencimientos y saldos. |

## Módulos principales

| Módulo | Descripción |
|---|---|
| Autenticación | Inicio de sesión y control de acceso. |
| Usuarios y roles | Administración de permisos según el perfil. |
| Proveedores | Registro y gestión de perfiles de proveedores. |
| Facturas | Registro y seguimiento de facturas, con su documento adjunto. |
| Cuentas por pagar | Control de obligaciones y saldos pendientes. |
| Pagos | Registro y consulta de pagos y abonos. |
| Reportes | Estado de cuenta por proveedor, balances y facturas pendientes. |

## Regla clave del producto

El saldo pendiente y la antigüedad de saldos se calculan automáticamente a partir de las
facturas y los pagos registrados. Nunca se digitan a mano, para evitar los errores del
control manual.

## Tecnologías

- **Frontend:** HTML, CSS y JavaScript sin build; PWA con lectura sin conexión.
- **Backend:** Node.js y Express, separado en rutas y servicios.
- **Base de datos, sesión y archivos:** Supabase (PostgreSQL con RLS, Auth y Storage).
- **Despliegue:** Vercel (páginas estáticas y la API como función serverless).
- **Control de versiones:** Git y GitHub, con `main` protegida y cambios por PR.
- **Pruebas:** Jest y Supertest para la API; pruebas SQL para las funciones de la base.
- **Integración continua:** GitHub Actions.
- **Calidad de código:** SonarCloud.

Las decisiones y sus alternativas están en [docs/adr/](docs/adr/).

## Documentación

- [Requisitos del sistema](docs/requisitos.md)
- [Cliente real y feature construida](docs/cliente-y-feature.md)
- [Arquitectura (modelo C4)](docs/arquitectura.md)
- [Bitácora de uso de IA](docs/bitacora-ia.md)
- [Deuda técnica](docs/deuda-tecnica.md)


## Estructura del repositorio

```text
api/                 Entrada de la API en Vercel (exporta la app de Express)
backend/             API (Node.js y Express)
  src/rutas/         Traducen HTTP: validan la petición y responden
  src/servicios/     Reglas del negocio y consultas a Supabase
  src/middlewares/   Sesión y manejo de errores
  tests/             Pruebas con Jest y Supertest
frontend/            Páginas HTML, CSS y JavaScript sin build; PWA (sw.js)
database/            Migraciones SQL (01 a 12)
  pruebas/           Pruebas de las funciones SQL
  seed/              Datos ficticios de demostración
docs/                Requisitos, arquitectura C4, ADR, bitácora de IA y deuda técnica
coverage/            Resumen de cobertura versionado
.github/workflows/   Integración continua (GitHub Actions)
vercel.json          Rutas, encabezados de seguridad y CSP
```

## Puesta en marcha

```powershell
# 1. Clonar el repositorio
git clone https://github.com/jeymiturcios/gestion-cuentas-por-pagar.git
cd gestion-cuentas-por-pagar

# 2. Instalar las dependencias de la API
cd backend; npm install; cd ..

# 3. Variables de entorno: crear .env en la raíz con los valores de backend/.env.example

# 4. Páginas y API como en producción, en http://localhost:3000
vercel dev
```

## Variables de entorno

La plantilla sin secretos es `backend/.env.example`. `vercel dev` lee un `.env` en la raíz
del repo. El archivo `.env` nunca se versiona.

## Pruebas e integración continua

```powershell
cd backend; npm test                 # pruebas
cd backend; npm run test:coverage    # pruebas + cobertura
```

- **Pruebas de la API:** Jest y Supertest, con casos de acceso a empresa ajena (403), datos
  inválidos (400), repetidos (409) y fallas de la base (500). Cobertura de líneas: 99.86 %.
- **Pruebas de la base:** los scripts de `database/pruebas/` se corren en Supabase y deben
  terminar con `PRUEBA OK`.
- **CI:** GitHub Actions corre las pruebas del backend en cada push y PR a `main`.
- **Calidad:** SonarCloud analiza cada PR. `main` solo acepta PR con las dos verificaciones en verde.

## Estado del proyecto

**Publicado** en Vercel para el curso, con datos ficticios. Funciona: inicio de sesión,
selector de empresa, proveedores con su tabla de CAI, facturas (gravado, exento, ISV,
recargos, notas de crédito y archivo adjunto), pagos que cubren una o varias facturas,
anulaciones con motivo, vencimientos, inicio y reportes (estado de cuenta en Excel,
balance por proveedor y facturas pendientes).

Lo pendiente y por qué está en [docs/deuda-tecnica.md](docs/deuda-tecnica.md).

## Confidencialidad

El sistema maneja información financiera de proveedores. Este repositorio es público y no
contiene credenciales ni secretos; los datos usados en desarrollo y pruebas son ficticios.
La información real de la empresa reside únicamente en la base de datos de producción, con
acceso mediante sesión autenticada y roles.

## Código de verificación

`LEARN-CAP-1DDC923F`

Este código identifica el proyecto para su proceso de verificación académica.

## Sitio publicado

https://gestion-cuentas-por-pagar.vercel.app/

## Autora

**Jeymi Turcios**

Proyecto académico de Ingeniería en Informática, CEUTEC.
