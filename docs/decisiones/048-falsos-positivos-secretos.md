# ADR-048: Menos falsos positivos de "posible secreto"

- **Estado:** Propuesta (pendiente del visto bueno de Jorge; pasa a "Aceptada" al fusionar)
- **Fecha:** 2026-12-24

## Contexto

El informe en semáforo ([ADR-047](047-informe-semaforo.md)) hereda los avisos de la lente de
seguridad y los lee un cliente. Tras el [ADR-041](041-menos-ruido.md) quedaban 5 avisos `warn` de
"posible secreto" entre este repo y los 5 repos reales, todos falsos: tres comentarios con ejemplos
(`usuario:clave@host`), una base en `localhost` y una contraseña tomada de una variable en un `.env`.

Las claves de proveedor eran peores, porque dan `error` y ponen el informe en rojo: una clase CSS
(`sk-loading-indicator-container`), el código que solo menciona la cabecera de una clave privada, el
ejemplo de la documentación de AWS o `ghp_xxxx…`.

## Opciones consideradas

1. **Bajar a `info` solo lo que su propio texto descarta** (✅): el hallazgo se sigue viendo en gris
   y, en la duda, se avisa.
2. **No tocar las claves de proveedor:** no puede ocultar nada, pero deja rojos falsos.
3. **Ignorar los comentarios:** quita más ruido, pero una clave comentada también está filtrada.

## Decisión

- **S1.** Más contraseñas de relleno: `clave`, `contraseña`, `token`, `your-…`, `xxxx`, `****`, `…` y
  variables (`{password}`, `%(password)s`).
- **S2.** Una URL con contraseña hacia `localhost`, `127.x.x.x`, `[::1]` o `example.com|net|org` baja
  a `info`. Un host como `db` no: puede ser el de producción. Con varios hosts u otra `@` se avisa.
- **S3.** S1, S2 y S4 valen también en un `.env`. El aviso de que el archivo está en el repo sigue.
- **S4.** **Cambia R2 del ADR-041** ("una forma de proveedor no baja nunca"): baja a `info` si es un
  hueco por rellenar (`xxxx`, `your-…`), un id de AWS terminado en `EXAMPLE`, un `sk-` hecho solo de
  palabras en minúscula o una cabecera PEM sin contenido en esa línea ni en las 10 siguientes. El
  sitio donde está (plantilla, compose, workflow) sigue sin bastar.
- **S5.** Los comentarios se tratan como el resto del archivo.
- **S6.** `SECRET_SHAPES` y `looksLikeSecret`, que impiden que un secreto llegue al grafo (ADR-009),
  no cambian. Sin cambio de contrato ni dependencias.

Código: `apps/analyzer/src/core/lens/security/noise.ts`.

## Consecuencias

- Los 5 avisos falsos medidos pasan a `info`, y también los rojos falsos de los ejemplos sintéticos.
- Una clave real escrita solo con palabras (`sk-` más palabras en minúscula, elegida a mano en un
  proxy propio) quedaría en `info`. Las que genera un proveedor son aleatorias y siguen en `error`.
- Una contraseña real reutilizada en una URL de `localhost` queda en `info`.
- Un PEM cuyo contenido está a más de 10 líneas de su cabecera quedaría en `info`.
