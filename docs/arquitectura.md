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
    Container(web, "Aplicación web", "React, PWA en Vercel", "Pantallas de proveedores, facturas, pagos y reportes")
    Container(api, "API", "Node.js + Express", "Aplica las reglas de negocio y expone /api/...")
    ContainerDb(db, "Base de datos", "PostgreSQL en Supabase", "Empresas, proveedores, facturas, pagos y auditoría, con RLS")
    Container(storage, "Archivos", "Supabase Storage", "Adjuntos privados de facturas: PDF, JPG o PNG hasta 10 MB")
  }

  System_Ext(bch, "Banco Central de Honduras", "Tipo de cambio oficial HNL/USD")

  Rel(gerente, web, "Usa", "HTTPS")
  Rel(analista, web, "Usa", "HTTPS")
  Rel(web, api, "Llama", "JSON/HTTPS")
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
    Component(app, "app.js", "Express", "Arma la app: JSON, CORS, /api/health y 404")
    Component(rutas, "proveedores.rutas.js", "Express Router", "Traduce HTTP: lee la petición y responde 201/400/404/500")
    Component(servicio, "proveedores.servicio.js", "Módulo JS", "Reglas del negocio: validarProveedor y consultas")
    Component(cliente, "supabase.js", "supabase-js", "Cliente único configurado con variables de entorno")
  }

  ContainerDb(db, "Base de datos", "PostgreSQL en Supabase")

  Rel(app, rutas, "Monta en /api/proveedores")
  Rel(rutas, servicio, "Llama")
  Rel(servicio, cliente, "Usa")
  Rel(cliente, db, "Consulta", "HTTPS")
```

## Estado actual

| Contenedor | Estado |
|---|---|
| API | En desarrollo: módulo de proveedores terminado |
| Base de datos | Esquema creado (migraciones 01 y 02) |
| Aplicación web | Planificada |
| Archivos | Planificado (tabla `adjuntos` lista) |
| Tipo de cambio del BCH | Planificado: autocompletado y editable |