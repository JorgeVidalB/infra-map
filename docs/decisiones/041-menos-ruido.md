# ADR-041: Menos ruido en la lente de seguridad

- **Estado:** Aceptada
- **Fecha:** 2026-12-18

## Contexto

Tarea 6A.5 del [ADR-036](036-cobertura-multilenguaje.md). En la prueba con un repo privado real,
la lente de seguridad ([ADR-029](029-lente-seguridad.md)) daba 8 "posible secreto" y 2 avisos de
`.env` que no eran riesgos: URLs con `postgres:postgres` en ejemplos y en el compose local, el
workflow de tests y un `.env` que git ignora. Ese ruido tapa los avisos reales y hace inútil el
futuro reporte en semáforo (6B). El contrato solo tenía `ok`, `warn` y `error`.

## Opciones consideradas

1. **Severidad nueva `info` en el contrato** (✅): el hallazgo se sigue viendo, en gris, sin
   contar como alerta. Contrato 0.6.0 y ejemplos regenerados.
2. **Usar `ok` o no emitir el hallazgo:** sin tocar el contrato, pero `ok` dice "positivo" (engaña)
   y no emitir esconde información.

## Decisión

Diseño R1–R6, aprobado por Jorge el 2026-12-18:

- **R1.** `info` en `SEVERITIES` (contrato 0.6.0). Orden: `info` < `ok` < `warn` < `error`. El
  visor la pinta en gris y no la cuenta en las alertas.
- **R2.** Un secreto **genérico** (las formas `warn` de `SECRET_SHAPES`: URL con usuario y
  contraseña, clave de prueba de Stripe) baja a `info` en plantillas (`*.example*`, `.sample`,
  `.template`, `.dist`, `.defaults`), en cualquier compose y en `.github/workflows/`. Una forma de
  proveedor (`error`: AWS, GitHub, Stripe live…) no baja nunca. Las carpetas de tests y fixtures
  ya no se leían.
- **R3.** Una URL cuyas contraseñas son todas de relleno (`postgres`, `changeme`, `secret`, igual
  al usuario, o tomada de una variable como `${DB_PASSWORD}`) baja a `info` en cualquier archivo.
- **R4.** En el código, un secreto genérico sigue en `warn` (suele ser un valor por defecto que
  también se despliega); el mensaje dice "en el código".
- **R5.** Un `.env` local que git ignora **no se abre**: queda un hallazgo `info`
  (`security/env-file-ignored`). El analizador no ejecuta `git`: lee los `.gitignore` de la raíz a
  la carpeta del archivo con `RepoReader` y entiende un subconjunto (`*`, `?`, `**` inicial y
  final, anclaje, carpetas y `!`). Una regla que no entiende se descarta, así que en la duda el
  archivo cuenta como no ignorado y se sigue avisando.
- **R6.** Este ADR, fixtures sintéticos y la comparación con el repo privado en local.

Código: `apps/analyzer/src/core/lens/security/noise.ts` y `gitignore.ts`.

## Consecuencias

- En los repos reales de las fixtures, 10 hallazgos `warn` pasan a `info`.
- Un consumidor con un validador 0.5 avisa de una versión más nueva y rechaza `info`: el visor y
  la API se actualizan en el mismo PR.
- Un `.env` ignorado puede seguir teniendo secretos en el disco del usuario; el analizador solo
  dice que existe y que git lo ignora.
- La lista de valores de relleno es propia y corta; se amplía con datos de las pruebas.

> **Nota (2026-12-24):** el [ADR-048](048-falsos-positivos-secretos.md) propone cambiar R2: una forma de
> proveedor baja a `info` solo si su propio texto descarta que sea una clave.
