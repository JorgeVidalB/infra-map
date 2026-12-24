# ADR-054: Login propio con llaves de acceso, sin contraseñas ni terceros

- **Estado:** Aceptada (hecha la API; la web, en el último PR de la 7.2)
- **Fecha:** 2026-12-24
- **Sustituye:** la parte de WorkOS del [ADR-049](049-autenticacion.md) (U1, U2 y U4) y L1 y L2 del
  [ADR-053](053-login-sesiones-roles.md) en lo que toca al proveedor. Sesiones, roles y RLS siguen.

## Contexto

Jorge quiere desarrollar el proyecto sin depender de terceros, salvo lo imprescindible como la nube,
y pidió un plan que cubra entrar, cambiar y recuperar el acceso. No hay servicio de correo, así que
no se puede verificar una dirección ni enviar un enlace de recuperación.

## Opciones consideradas

| Opción                                  | A favor                                                     | En contra                                                     |
| --------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------- |
| **Llaves de acceso** (elegida)          | Nada que robar ni olvidar; la llave no funciona en otra web | Hay quien no las conoce; quedan ligadas al dominio            |
| Contraseñas propias, con segundo factor | Todo el mundo las conoce                                    | Phishing y reutilización; recuperarlas exige correo o soporte |
| Las dos                                 | Nadie se queda fuera                                        | Doble de código; la seguridad es la de la contraseña          |
| WorkOS (ADR-049)                        | Lo mantienen ellos                                          | Tercero con datos personales; descartado por Jorge            |

## Decisión

Aprobado por Jorge el 2026-12-24.

- **P1 Alta:** el enlace de invitación crea la cuenta, su llave y el acceso en una transacción, y abre
  la sesión.
- **P2 Entrada:** un botón y la huella, la cara o el PIN. No se escribe el correo. En un equipo sin
  llave, el navegador ofrece usar la del móvil con un QR.
- **P3 Correo:** es una etiqueta que escribe quien invita, sin verificar. La prueba es tener el
  enlace: una persona con cuenta acepta una invitación aunque lleve otro correo.
- **P4 Cambio y recuperación:** en este orden:
  1. otra llave (hasta 10; la única no se puede borrar);
  2. uno de los 10 códigos de un solo uso que se muestran al darse de alta;
  3. `admin recover`, que da un código de 24 horas. Un dueño de workspace no puede hacerlo: abriría
     también los demás workspaces de esa persona.
- **P5 Dependencia:** `@simplewebauthn/server` (MIT), solo en `src/auth/webauthn.ts`. En el navegador
  basta la API nativa.
- **P6 Datos:** la migración `0004` cambia `user_identity` por `passkey` (solo la clave pública),
  `passkey_challenge` y `recovery_code`, los tres con RLS.
- **P7 Configuración:** solo `WEB_ORIGIN`. Sin ella no hay login.

### Detalles de seguridad

- El reto es de un solo uso, dura 5 minutos y va en una cookie `HttpOnly`: una respuesta copiada no
  sirve otra vez ni en otro navegador.
- Se exige siempre desbloquear la llave (huella, cara o PIN), el dominio exacto y que el contador no
  retroceda.
- Se rechazan las llaves que traen certificado, que no pedimos: la librería descargaría la lista de
  revocación de la dirección que diga ese certificado, elegida por quien llama (SSRF).
- Añadir o borrar llaves y cambiar los códigos exige haber entrado hace menos de 10 minutos: una
  sesión robada no basta para quedarse la cuenta.
- Usar un código cierra todas las sesiones de la persona. Borrar una llave cierra las demás.
- Los códigos tienen 80 bits al azar y se guardan como SHA-256.
- Todo fallo al entrar responde el mismo 401.

## Consecuencias

- **El dominio hay que elegirlo antes de registrar clientes:** si cambia, las llaves dejan de valer y
  cada persona tiene que recuperar el acceso.
- Quien reciba un enlace de invitación reenviado puede usarlo antes que su destinatario. El dueño lo
  ve en la lista de miembros y lo puede quitar.
- El mantenimiento del login es nuestro; la parte criptográfica la lleva la librería.
- Ya no hacen falta una cuenta de WorkOS ni sus claves.
- Fuera de esta tarea: SSO de empresa, correo y registro de auditoría.
