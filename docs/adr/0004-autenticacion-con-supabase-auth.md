# ADR-004: Autenticar con Supabase Auth usando correo y contraseña

- **Estado:** Aceptada
- **Fecha:** 04/12/2026

## Contexto

El sistema maneja información financiera confidencial: los requisitos piden
acceso solo con sesión. Lo usan dos personas del área de finanzas, la
Gerente administrativa y la Analista contable, y ambas trabajan con las dos
empresas. No hay registro abierto: nadie de afuera debe poder crearse una
cuenta.

La tabla `usuarios` del esquema inicial tenía una columna `password_hash`,
pensando en guardar las contraseñas nosotros. Eso obliga a cifrarlas bien,
a programar la recuperación de contraseña y a manejar la expiración de las
sesiones: código delicado donde un error expone a la cliente.

Además, las políticas RLS de la migración 03 usan `auth.uid()`, el id del
usuario de Supabase Auth, y hoy ese id no coincide con ningún registro de
`usuarios`.

## Decisión

Usar Supabase Auth con correo y contraseña:

- El registro público queda desactivado. Las cuentas las crea la
  desarrolladora a cargo del mantenimiento, desde el panel de Supabase.
- `usuarios.id` pasa a ser el mismo id de Supabase Auth y se elimina
  `password_hash` (migración 04). Así `auth.uid()` coincide con las
  membresías de `empresa_usuarios` y las políticas RLS se aplican.
- El frontend inicia sesión con la clave pública y recibe un token (JWT).
- Cada petición a la API lleva el token en `Authorization: Bearer <token>`.
  Un middleware lo valida con Supabase y carga las empresas de la usuaria.
- Sin token o con token inválido, la API responde 401. Si se pide una
  empresa a la que la usuaria no pertenece, responde 403.

Alternativas consideradas:

| Opción | Por qué no |
|---|---|
| Contraseñas propias con bcrypt y JWT propio | Mucho código de seguridad que mantener (cifrado, recuperación, expiración) para dos usuarias (KISS) |
| Iniciar sesión con la cuenta corporativa (SSO) desde ya | Es el destino en producción, pero requiere configurar una aplicación en el directorio de la empresa con apoyo de IT, y la demo del curso necesita cuentas ficticias que no existen en ese directorio |
| Enlace mágico por correo, sin contraseña | Depende de recibir un correo cada vez que se entra; se puede agregar después si la cliente lo pide |

## Consecuencias

**Lo que se gana:**

- El sistema nunca guarda ni ve contraseñas.
- La recuperación de contraseña y la expiración de las sesiones ya están
  resueltas por Supabase.
- Las políticas RLS de la migración 03 empiezan a funcionar: la base
  protege los datos aunque la API tenga un error.

**Lo que se sacrifica:**

- Más dependencia de Supabase (lock-in, ADR-001): mudar la autenticación
  sería lo más costoso de migrar.
- La API consulta a Supabase en cada petición para validar el token; eso
  agrega una llamada de red. Si molesta, el token se puede validar
  localmente con la clave del proyecto.
- Dar de alta a una usuaria es manual. Con dos usuarias es razonable; si
  crecen, haría falta una pantalla de administración.

**Pendiente de confirmar con la cliente:**

- Quién decide las altas y bajas de acceso.

**Cuándo revisar esta decisión:**

- Al mudar el sistema al dominio de la empresa, reemplazar correo y
  contraseña por el inicio de sesión con la cuenta corporativa (SSO), que
  Supabase Auth soporta. Así, cuando IT desactive la cuenta corporativa de
  alguien que deja la empresa, pierde también el acceso al sistema, sin que
  nadie tenga que acordarse de quitarlo.
- El entorno del curso (Vercel y Supabase de desarrollo) conserva correo y
  contraseña con cuentas ficticias para la demo.