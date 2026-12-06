# ADR-005: Publicar el sistema en Vercel durante el curso

**Estado:** Aceptada
**Fecha:** 05/12/2026

## Contexto

El curso pide el producto publicado en un dominio real con HTTPS. La empresa
cliente tiene su propio dominio y cuentas corporativas, pero migrar allí
requiere coordinación con su area de TI que no cabe en el calendario del curso.

## Decisión

Publicar frontend y API en un solo proyecto de Vercel (plataforma serverless):
la API como función que exporta la misma app de Express y el frontend como
archivos estáticos. La base sigue en Supabase (ADR-001).

## Alternativas consideradas

| Alternativa | Por qué no |
|---|---|
| Servidor propio (VPS, IaaS) | Hay que mantener sistema operativo, certificados y actualizaciones; no aplica KISS para un equipo de una persona |
| Render / Railway | Similares; Vercel ofrece frontend y API en el mismo dominio sin CORS |
| Dominio de la empresa | Es el destino final, pero depende de su TI (ver ADR-004) |

## Consecuencias

- Ganamos: HTTPS y deploy automático en cada merge a main, sin servidor que mantener.
- Sacrificamos: arranques en frío, tiempo límite por petición, sin procesos de
  fondo (las alertas de CAI y el tipo de cambio necesitarán un cron), y
  dependencia de vercel.json. El plan gratuito es solo para uso no comercial.
- La llave de servicio de Supabase queda en el panel de Vercel, nunca en el repo.

## Cuándo revisar

Al mudar el sistema al dominio de la empresa con inicio de sesión corporativo.