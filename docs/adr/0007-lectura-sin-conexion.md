# ADR-007: Lectura sin conexión, escritura solo con conexión

**Estado:** Aceptada
**Fecha:** 06/12/2026

## Contexto

La aplicación es una PWA (ADR-006): se instala y su service worker (`frontend/sw.js`)
guarda las páginas, el CSS, el JavaScript y los iconos para que abran sin internet.

Faltaba decidir qué pasa con los **datos**. En una oficina la conexión puede caerse
un rato, y quien consulta proveedores necesita ver al menos lo último que tenía.
Pero son datos financieros: una copia vieja puede inducir a error, y registrar
facturas o pagos sin conexión abre conflictos difíciles de resolver al sincronizar
(¿qué pasa si dos personas pagan la misma factura mientras están desconectadas?).

## Decisión

Trazar la frontera así: **leer sin conexión sí, escribir sin conexión nunca.**

1. **Qué se guarda.** Solo las respuestas `GET` de `/api/config`, `/api/empresas`
   y `/api/proveedores`, en una caché aparte (`cxp-datos-v1`). Las páginas y
   archivos estáticos van en `cxp-v2`.
2. **Cómo se lee.** Primero la red. Si responde bien, se usa esa respuesta y se
   guarda una copia con la cabecera `X-Guardado-En` (fecha y hora). Solo si la red
   falla se responde con la copia; si no hay copia, un `503` en JSON.
3. **Se avisa.** Cuando un dato viene de la copia, el portal muestra:
   "Sin conexión: mostrando datos guardados el [fecha y hora]. Solo lectura."
   Al volver la conexión pide los datos de nuevo y el aviso desaparece.
4. **No se escribe.** `POST`, `PUT`, `PATCH` y `DELETE` no pasan por la caché ni se
   encolan: van directo al servidor y, sin red, fallan a la vista de la usuaria.
5. **Se borra.** La caché de datos se elimina al cerrar sesión, cuando la API
   responde `401` y al iniciar una sesión nueva, para que una cuenta nunca vea la
   copia de otra en el mismo equipo.

## Alternativas consideradas

- **Nada de datos sin conexión** (lo que había antes): lo más seguro, pero el
  portal queda en blanco ante cualquier corte, aunque sea de segundos.
- **Lectura y escritura sin conexión** (cola de envíos con sincronización): da la
  mejor experiencia, pero exige resolver conflictos y validar de nuevo en el
  servidor. Es demasiado riesgo para pagos y fuera del alcance del curso.
- **Primero la caché** (cache-first) para los datos: más rápido, pero mostraría
  saldos viejos aun con internet. Se descartó: con conexión siempre manda la red.

## Consecuencias

- Con conexión nada cambia: los datos siempre vienen del servidor.
- Sin conexión, quien ya había abierto el portal ve proveedores y empresas con la
  fecha de la copia y sabe que no puede registrar nada.
- La copia vive en el navegador del equipo hasta cerrar sesión. Un equipo
  compartido en el que nadie cierra sesión la conserva: por eso la sesión y la
  copia se borran juntas, y la ayuda del portal debe pedir que se cierre sesión.
- Si la sesión de Supabase vence estando sin conexión, no se puede renovar y el
  portal vuelve al login: sin conexión no se puede iniciar sesión.
- Cada cambio en `sw.js` que toque la caché de páginas debe subir la versión
  (`cxp-v2` → `cxp-v3`) para que los equipos instalados se actualicen.

## Cuándo revisarla

Si la cliente pide registrar facturas en lugares sin señal, habría que diseñar la
cola de envíos con validación en el servidor y un nuevo ADR.
