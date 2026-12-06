# ADR-006: Construir el frontend con HTML, CSS y JavaScript sin paso de build

**Estado:** Aceptada
**Fecha:** 06/12/2026
**Reemplaza en parte:** el contenedor "Aplicación web (React, PWA)" del C4 original

> **Actualización (06/12/2026):** se quitó la página de presentación. El login
> ahora vive en `/` (`index.html`) y `/login` redirige ahí con un 308. La
> decisión de este ADR no cambia; solo las rutas que se mencionan abajo.

## Contexto

El C4 planificó la aplicación web con React. Al construir la sección 8 del curso
aparecieron tres hechos:

1. El verificador del curso lee el HTML tal como llega del servidor, sin ejecutar
   JavaScript. Una aplicación React de una sola página (SPA) entrega en `/login`
   un `<div id="root"></div>` vacío, y el verificador no vería el formulario.
2. Una SPA responde 200 en cualquier ruta, así que no hay un 404 real sin
   configuración adicional.
3. En el primer deploy, Vercel ignoró el `installCommand` y hubo que depurar
   tres veces la instalación (ver PR #11). Un paso de build más (Vite) suma otro
   punto de falla en la misma plataforma.

Por ahora el portal solo tiene el módulo de proveedores: una lista con búsqueda.

## Decisión

Cada pantalla es un archivo HTML real (`index.html`, `login.html`, `admin.html`,
`404.html`, `offline.html`) con su CSS compartido y un archivo JavaScript propio,
sin bundler ni paso de build. Vercel los sirve como archivos estáticos con
`cleanUrls` (`/login` sirve `login.html`).

- La librería `supabase-js` se copia en `frontend/vendor/` con la misma versión
  que usa el backend, en lugar de cargarla desde un CDN.
- La URL y la llave pública de Supabase llegan desde `GET /api/config`; ninguna
  llave queda escrita en el repositorio.
- Los datos se muestran creando elementos con `textContent`, nunca con
  `innerHTML`, para no ejecutar texto que venga de la base de datos.

## Alternativas consideradas

| Alternativa | Por qué no, por ahora |
|---|---|
| React SPA con Vite | HTML vacío para el verificador, 404 falso y un build más que puede fallar en Vercel |
| React con renderizado en servidor (Next.js) | Cambia la API a otro framework y la plataforma de despliegue; demasiado para el alcance actual (YAGNI) |
| Cargar `supabase-js` desde un CDN | Depende de un tercero en cada visita y obliga a abrir la CSP a ese dominio |

## Consecuencias

- **Ganamos:** el HTML de cada página es real (SEO, verificador, 404 con código
  404), no hay build que pueda romper el deploy, y la Content-Security-Policy
  puede ser estricta (`script-src 'self'`).
- **Sacrificamos:** sin componentes reutilizables, la barra y el menú se repiten
  en cada HTML (DRY). Cuando lleguen facturas, pagos y reportes, el código de
  pantalla va a crecer y será más difícil de mantener que con React.
- **Riesgo:** la sesión de Supabase se guarda en `localStorage`. Un script
  inyectado podría leerla; la CSP estricta es la defensa principal.

## Cuándo revisar

Cuando el portal tenga tres o más módulos con formularios y estados compartidos
(facturas y pagos). En ese momento evaluar React con build, manteniendo las
páginas públicas (`/`, `/login`) como HTML real.
