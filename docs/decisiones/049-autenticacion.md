# ADR-049: Autenticación de personas con WorkOS AuthKit y sesión propia

- **Estado:** Aceptada; la parte de WorkOS (U1, U2 y U4), sustituida por el
  [ADR-054](054-llaves-de-acceso.md)
- **Fecha:** 2026-12-24

## Contexto

La API solo conoce tokens por workspace ([ADR-033](033-api-endpoints-tokens.md)), pensados para la
CLI y la CI. El SaaS necesita que entren personas, también clientes que no programan, con la máxima
seguridad y sin coste hasta tener clientes. Hay una sola persona manteniendo el proyecto.

## Opciones consideradas

Precios del 2026-12-24.

| Opción                     | A favor                                                                                   | En contra                                                                                                            |
| -------------------------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| **WorkOS AuthKit**         | Gratis hasta 1 M de usuarios activos; correo, Google, passkeys y segundo factor incluidos | Pide tarjeta para producción; datos de usuarios transferibles a EE. UU.; SSO de empresa, 125 USD al mes por conexión |
| Clerk                      | Gratis hasta 50.000 usuarios; integración rápida en React                                 | Segundo factor y passkeys solo en el plan de 25 USD al mes; más código de terceros en la web                         |
| Better Auth en nuestra API | Sin coste ni proveedor; datos en nuestra base, en la UE                                   | Su seguridad pasa a ser nuestra: 14 avisos en junio y 12 en noviembre de 2026                                        |
| Solo GitHub                | Lo más simple                                                                             | Deja fuera a quien no tiene cuenta de GitHub                                                                         |

## Decisión

Aprobada por Jorge el 2026-12-24:

- **U1 Proveedor:** WorkOS AuthKit, con su página de login alojada. La web no maneja contraseñas ni
  carga código del proveedor.
- **U2 Flujo:** la API hace el intercambio OAuth (código de autorización con `state` y PKCE).
- **U3 Sesión propia en Postgres:** identificador aleatorio del que la base solo guarda el SHA-256,
  con caducidad y revocación. El navegador recibe una cookie `HttpOnly`, `Secure` y `SameSite=Lax`
  con prefijo `__Host-`; nunca un token. Las peticiones que cambian datos comprueban el `Origin`.
- **U4 Identidades:** una tabla une la cuenta del proveedor con `app_user`. No se unen cuentas solo
  porque coincida el correo.
- **U5 Permisos en nuestra base:** miembros por workspace con los roles dueño, editor y lector.
- **U6 RLS** en las tablas con `workspace_id`, como segunda barrera (pendiente desde el
  [ADR-032](032-api-base-modelo-datos.md), A9).
- **U7** Los tokens `im_…` no cambian. La web deja de pedirlos cuando exista el login.

## Consecuencias

- WorkOS pasa a ser subencargado del tratamiento: recibe nombre y correo. Los grafos no salen de
  nuestra base. No se encontró una garantía de alojamiento en la UE.
- Si un cliente exige que los datos de sus usuarios no salgan de la UE, la alternativa es Better
  Auth. Cambiar de proveedor obliga a migrar identidades, no permisos ni datos.
- La cookie exige que la web y la API compartan dominio ([ADR-052](052-nube-definitiva.md)).
- Se desarrolla con el entorno de pruebas de WorkOS. Pasar a producción pide permiso aparte.
