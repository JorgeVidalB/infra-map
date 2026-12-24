# ADR-053: Login, sesiones, roles y RLS

- **Estado:** Aceptada e implementada. WorkOS y el
  correo verificado, sustituidos por llaves de acceso en el [ADR-054](054-llaves-de-acceso.md)
- **Fecha:** 2026-12-24

## Contexto

El [ADR-049](049-autenticacion.md) eligió WorkOS AuthKit con sesión propia. Falta concretar cómo
entra una persona, qué puede hacer y cómo se separan los datos de cada workspace. Todo se programa
y prueba en local, sin coste.

## Opciones consideradas

| Tema           | Opción                                  | A favor                                                 | En contra                                               |
| -------------- | --------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------- |
| Registro       | **Solo con invitación** (elegida)       | Encaja con la consultora; sin abusos de desconocidos    | Cada cliente necesita un enlace                         |
| Registro       | Abierto                                 | Cualquiera prueba el producto                           | Coste y abuso; exige cuotas por persona                 |
| Invitaciones   | **Enlace que envía el dueño** (elegida) | Sin servicio de correo                                  | Hay que copiarlo y enviarlo                             |
| Invitaciones   | Correo automático                       | Más cómodo                                              | Otro proveedor con datos personales                     |
| WorkOS         | **Llamar a su API** (elegida)           | Una sola petición; sin dependencia                      | La mantenemos nosotros                                  |
| WorkOS         | SDK oficial                             | Mantenido por ellos                                     | Mucho código que no se usa                              |
| Dueño          | **Rol en `membership`** (elegida)       | Una sola fuente de verdad; varios dueños                | "Al menos un dueño" lo garantiza la API, no la base     |
| Dueño          | `owner_id` y rol                        | La clave foránea obliga a que haya uno                  | Dos datos que pueden contradecirse                      |
| RLS y el dueño | **Rol de la API distinto del dueño**    | Migraciones y claves foráneas funcionan sin excepciones | Hay que comprobar el rol al arrancar                    |
| RLS y el dueño | `FORCE ROW LEVEL SECURITY`              | También limita al dueño                                 | Las migraciones de datos y las cascadas no verían filas |

## Decisión

Diseño L1–L10 aprobado por Jorge el 2026-12-24, con registro **solo con invitación**.

- **L1 Login:** la API redirige a WorkOS y cambia el código con `state`, PKCE y clave secreta a la vez.
- **L2 Sesión:** 7 días sin uso y 30 como máximo. Los tokens de WorkOS no se guardan. Salir cierra
  también la sesión de WorkOS; existe "cerrar todas mis sesiones".
- **L3 Protección:** la cookie del ADR-049. Un cambio hecho con cookie exige el `Origin` exacto. Los
  tokens `im_…` siguen igual para la CLI y la CI.
- **L4 Roles** (`owner`, `editor`, `viewer`):

  |                                  | Lector | Editor | Dueño |
  | -------------------------------- | ------ | ------ | ----- |
  | Ver proyectos e informes         | Sí     | Sí     | Sí    |
  | Crear proyectos y subir análisis | No     | Sí     | Sí    |
  | Miembros, invitaciones y tokens  | No     | No     | Sí    |

- **L5 Dueños:** pueden ser varios y siempre queda al menos uno. `workspace.owner_id` desaparece.
- **L6 Invitaciones:** enlace de un solo uso, 7 días, ligado a un correo verificado. El primer dueño
  lo invita el comando `admin`.
- **L7 RLS** en todas las tablas:
  - `withScope` (`src/db/scope.ts`) abre una transacción y fija su ámbito: workspace, persona, hash
    de un secreto o cuenta del proveedor. Dura lo que la transacción, así que no pasa a otra petición.
  - Con un workspace se ven sus filas y sus miembros; con una persona, su cuenta, sus sesiones y sus
    workspaces, sin poder cambiar su rol; con un secreto, solo la fila que lo tiene. Sin ámbito, nada.
  - Los repositorios siguen filtrando por `workspaceId`: RLS es la segunda barrera.
  - La API no arranca si su rol es dueño de las tablas, superusuario o `BYPASSRLS`, o si a alguna
    tabla le falta RLS.
- **L8 Web:** usa `/api` en su mismo origen; se quitan el formulario del token, CORS y
  `VITE_API_ORIGIN`. El visor público sigue sin login.
- **L9 Dependencias:** entra `@fastify/cookie` y sale `@fastify/cors`.
- **L10 Cuatro PR a `develop`:** tablas y RLS; login y sesiones; miembros, invitaciones y tokens; web.

### Cambios al implementar (2026-12-24)

- **L1:** `state`, el verificador de PKCE y la pantalla de vuelta van en una cookie `HttpOnly` de 10
  minutos, no en la base: no hay que limpiar intentos abandonados. Solo se puede volver a rutas de la
  web de una lista cerrada. Un correo sin verificar no entra.
- **L1:** el proveedor va tras la interfaz `LoginProvider`; los tests usan uno simulado.
- **L2:** entrar no da acceso a ningún workspace, y crea la persona (correo y nombre) aunque nadie la
  haya invitado. Entrar de nuevo cierra la sesión anterior de ese navegador.
- **L3:** con cabecera `Authorization` la cookie no cuenta. El registro ya no guarda la query de las
  URLs, porque la vuelta del login lleva el código.
- **L4:** gestionar miembros, invitaciones y tokens exige la sesión de un dueño. Ningún token `im_…`
  puede hacerlo, así que un token filtrado no puede crear otros ni invitar.
- **L6:** el secreto del enlace va tras `#`, que el navegador no manda a ningún servidor. La web lo
  pasa una vez a la API, que lo guarda una hora en una cookie `HttpOnly` mientras la persona entra.
  Invitar otra vez al mismo correo anula el enlace anterior. Quien ya es miembro conserva su rol.
- **L8:** la web pregunta por `/api/v1/auth/session` al abrirse. Si no contesta la API, como en el
  visor publicado hoy, no ofrece entrar: el mismo build sirve con y sin API.
- **L8:** desaparecen el worker de la API y su puerto, que solo existían para guardar el token. El
  worker del grafo descarga el grafo con la cookie, así que sigue sin pasar por el hilo principal. Se
  pierde la caché con ETag: el grafo se descarga cada vez, para no dejarlo en el disco del navegador.
- **L8:** lo que exige sesión pide entrar en la misma dirección, sin redirecciones que validar.
- **Cuotas:** 50 invitaciones pendientes y 50 tokens activos por workspace.
- Sin `WEB_ORIGIN`, `WORKOS_CLIENT_ID` y `WORKOS_API_KEY`, las rutas `/v1/auth` no existen y la API
  solo acepta tokens.

## Consecuencias

- RLS protege de una consulta que olvide su filtro, no de quien controle el proceso de la API: es la
  API quien fija el ámbito.
- Cada operación usa una transacción, con dos viajes más a la base (`BEGIN` con el ámbito y `COMMIT`).
- La API necesita la base para arrancar (cambia E9 del [ADR-035](035-deploy-api.md)); `/health` sigue
  sin consultarla.
- La migración `0003` borra los usuarios que creó `admin bootstrap`: eran filas vacías con las que
  nadie podía entrar. Los workspaces se conservan, sin miembros hasta que se invite a su dueño.
- Los tokens son del workspace, no de quien los crea: al quitar a un dueño hay que revocar los que
  conozca.
- Bloquear a alguien en WorkOS no cierra su sesión aquí: dura hasta 30 días o hasta que se borre. Se
  revisa antes de publicar el login.
- Fuera de la 7.2: publicar el login, dominio, SSO de empresa y registro de auditoría.
