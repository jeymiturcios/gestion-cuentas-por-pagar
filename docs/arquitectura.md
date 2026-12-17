# Arquitectura del Sistema de Cuentas por Pagar

Este documento describe la arquitectura con el modelo C4, del nivel más general
al más detallado. Las decisiones importantes están en [docs/adr/](adr/).

## Nivel 1 · Contexto

Quién usa el sistema y con qué se relaciona por fuera.

```mermaid
C4Context
  title Nivel 1 · Contexto del Sistema de Cuentas por Pagar

  Person(gerente, "Gerente administrativa", "Revisa saldos, balances y reportes; supervisa lo registrado")
  Person(analista, "Analista contable", "Registra proveedores, facturas, pagos y abonos")

  System(cxp, "Sistema de Cuentas por Pagar", "Controla facturas, pagos, saldos y vencimientos por proveedor de dos empresas")
  System_Ext(bch, "Banco Central de Honduras", "Publica el tipo de cambio oficial HNL/USD")

  Rel(gerente, cxp, "Revisa reportes", "HTTPS")
  Rel(analista, cxp, "Registra facturas y pagos", "HTTPS")
  Rel(cxp, bch, "Obtiene el tipo de cambio del día")
```

## Nivel 2 · Contenedores

Las piezas que se despliegan por separado y cómo se comunican.

```mermaid
C4Container
  title Nivel 2 · Contenedores

  Person(gerente, "Gerente administrativa")
  Person(analista, "Analista contable")

  System_Boundary(cxp, "Sistema de Cuentas por Pagar") {
    Container(web, "Aplicación web", "HTML, CSS y JS sin build; PWA en Vercel", "Login en la raíz y portal privado (ADR-006)")
    Container(api, "API", "Node.js + Express en Vercel", "Aplica las reglas de negocio y expone /api/...")
    Container(auth, "Autenticación", "Supabase Auth", "Correo y contraseña; emite el token de sesión (ADR-004)")
    ContainerDb(db, "Base de datos", "PostgreSQL en Supabase", "Empresas, proveedores, facturas, pagos y auditoría, con RLS")
    Container(storage, "Archivos", "Supabase Storage", "Adjuntos privados de facturas: PDF, JPG o PNG hasta 10 MB")
  }

  System_Ext(bch, "Banco Central de Honduras", "Tipo de cambio oficial HNL/USD")

  Rel(gerente, web, "Usa", "HTTPS")
  Rel(analista, web, "Usa", "HTTPS")
  Rel(web, auth, "Inicia y cierra sesión", "supabase-js/HTTPS")
  Rel(web, api, "Llama con el token", "JSON/HTTPS")
  Rel(api, auth, "Valida el token", "supabase-js")
  Rel(api, db, "Lee y escribe", "supabase-js")
  Rel(api, storage, "Sube adjuntos y genera enlaces temporales", "supabase-js")
  Rel(api, bch, "Obtiene el tipo de cambio del día", "HTTPS")
```

## Nivel 3 · Componentes de la API

Cómo está organizada la API por dentro.

```mermaid
C4Component
  title Nivel 3 · Componentes de la API

  Container_Boundary(api, "API (Node.js + Express)") {
    Component(app, "app.js", "Express", "Arma la app: JSON, /api/health, /api/config, 404 y manejador de errores")
    Component(sesion, "verificarSesion.js", "Middleware", "Exige el token y carga las empresas de la usuaria (401)")
    Component(rutas, "proveedores.rutas.js", "Express Router", "Traduce HTTP: valida, revisa acceso a la empresa y responde 201/400/403/404/500")
    Component(servicio, "proveedores.servicio.js", "Módulo JS", "Reglas del negocio: validarProveedor y consultas")
    Component(rutasEmp, "empresas.rutas.js", "Express Router", "Lista las empresas de la usuaria")
    Component(servicioEmp, "empresas.servicio.js", "Módulo JS", "Consulta solo las empresas de la membresía")
    Component(cliente, "supabase.js", "supabase-js", "Cliente único configurado con variables de entorno")
  }

  ContainerDb(db, "Base de datos", "PostgreSQL en Supabase")

  Rel(app, sesion, "Antes de /api/proveedores y /api/empresas")
  Rel(sesion, rutas, "Pasa la petición con req.usuario")
  Rel(sesion, rutasEmp, "Pasa la petición con req.usuario")
  Rel(rutas, servicio, "Llama")
  Rel(rutasEmp, servicioEmp, "Llama")
  Rel(servicio, cliente, "Usa")
  Rel(servicioEmp, cliente, "Usa")
  Rel(sesion, cliente, "Valida el token y lee membresías")
  Rel(cliente, db, "Consulta", "HTTPS")
```

## Estado actual

| Contenedor | Estado |
|---|---|
| API | Publicada en Vercel: proveedores y su tabla de CAI, facturas (con recargos, notas de crédito y adjuntos), pagos, anulaciones, vencimientos, resumen de inicio, reportes (estado de cuenta en Excel, balances y pendientes), empresas, sesión, config y healthcheck |
| Base de datos | Esquema, CAI por proveedor, RLS, usuarios de Supabase Auth, gravado y exento, saldo calculado, pagos, notas y recargos, anulaciones, ficha completa del proveedor y adjuntos (migraciones 01 a 12) |
| Autenticación | Supabase Auth con correo y contraseña (ADR-004) |
| Aplicación web | Publicada en Vercel: login en `/` (`/login` redirige ahí), Inicio, Proveedores, Facturas, Pagos, Vencimientos y Reportes; PWA y 404 (ADR-006) |
| Archivos | Depósito privado `adjuntos` en Supabase Storage (migraciones 11 y 12): un archivo vigente por factura; subir, ver con enlace de 60 s y anular desde el detalle de la factura |
| Tipo de cambio del BCH | Se escribe en cada factura o pago en dólares y queda guardado en el documento. Planificado: sugerir la tasa del día |
| Aviso de CAI por correo | En pausa hasta tener el dominio de la empresa (la alerta en el sistema ya funciona) |
| Usuarios y roles | Planificado: los permisos de cada perfil están por confirmar con la cliente; hoy las usuarias se crean desde Supabase |