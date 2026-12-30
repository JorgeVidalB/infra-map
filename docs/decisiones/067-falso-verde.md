# ADR-067: Qué significa un informe sin avisos

- **Estado:** Aceptada
- **Fecha:** 2026-12-29

## Contexto

El informe dio verde a `golang-gin-realworld-example-app`, que lleva en una constante la clave que firma los inicios de
sesión. Go no tenía regla para esa clave y, en los demás lenguajes, solo se veía escrita dentro de la propia llamada. Además,
el título decía «No encontramos problemas» aunque quedaran partes sin analizar.

Jorge aprobó el diseño el 2026-12-29, en tres PR: (a) el mensaje; (b) claves en Go, en constantes del mismo archivo, de
reserva y de sesión; (c) claves importadas de otro archivo. Este ADR cubre el (a) y el (b); el (c) lo amplía.

## Opciones consideradas

| Tema                 | Opción                                               | A favor                             | En contra                                    |
| -------------------- | ---------------------------------------------------- | ----------------------------------- | -------------------------------------------- |
| Scripts `.sh`        | **Verde, y el título dice cuántos faltan** (elegida) | Casi todo repositorio tiene alguno  | Un problema dentro de un script no se ve     |
| Scripts `.sh`        | Gris                                                 | La regla más estricta               | El gris dejaría de distinguir                |
| Textos de la entrega | **La API los guarda con cada entrega** (elegida)     | No cambian aunque cambie el informe | Las fichas pasan al paquete compartido       |
| Textos de la entrega | La web los pone al abrirla                           | Nada que guardar                    | Una entrega ya enviada cambiaría de palabras |

## Decisión

- **Título:** sin avisos dice «Sin avisos con las reglas actuales», nunca que no hay problemas. Con mejoras, «Sin avisos
  importantes…».
- **Qué busca y qué no:** dos listas fijas, en `graph-schema/src/review.ts`, con cualquier luz: ninguna lo revisa todo.
- **Gris (cambia F5 del [ADR-047](047-informe-semaforo.md)):** si el análisis se cortó, si el mapa no trae cobertura o si
  falta código de la aplicación: cualquier hueco de la cobertura o un lenguaje sin soporte. Ante la duda, gris: también si
  solo hay scripts, porque pueden ser la aplicación, y con PowerShell.
- **Un hueco en una carpeta con nombre de secreto** ya no se pierde: sale como `./`. Antes desaparecía y daba verde.
- **Entregas (amplía C7 del [ADR-065](065-entregar-a-clientes.md)):** guardan la frase, las dos listas, el código sin
  analizar y el título y el motivo de cada problema. Las anteriores conservan su luz y toman los textos de ahora.

## Claves escritas en el código (b, 2026-12-30)

- **Qué se busca:** la clave que firma los inicios de sesión (JWT) en Go y en los demás lenguajes, y la clave de sesión de
  Django, Flask, `express-session` y `cookie-session`. Se sigue el nombre hasta su valor solo dentro del mismo archivo
  (`apps/analyzer/src/core/lens/security/keys.ts`), con un máximo de pasos.
- **Gravedad:** clave de JWT fija, urgente. Clave de reserva (`process.env.X || "…"`) y clave de sesión, importantes. En una
  configuración de desarrollo (`settings/dev.py`, `DevelopmentConfig`), solo un dato que no cuenta como aviso.
- **Dónde:** un aviso por clave, en la línea donde está escrita. Su valor nunca sale: ni en el grafo, ni en los mensajes, ni en
  las fixtures de repos reales, que vacían esa línea.
- **No avisa:** variables de entorno, archivos y carpetas de ejemplo, pruebas automáticas, ni un nombre que cambia en otro
  punto o cuyo valor no está claro. `com/example` y `realworld-example-app` sí son código de la aplicación.

| Repositorio                      | Avisos antes | Ahora | Nuevos                                                                     |
| -------------------------------- | -----------: | ----: | -------------------------------------------------------------------------- |
| golang-gin-realworld-example-app |            1 |     2 | Clave de JWT en `common/utils.go:43`: real, y el informe pasa a rojo       |
| bakerydemo                       |            6 |     7 | `SECRET_KEY` en `settings/base.py:26`: falso, `production.py` la reemplaza |
| create-t3-turbo                  |            1 |     1 |                                                                            |
| example-voting-app               |            4 |     4 |                                                                            |
| full-stack-fastapi-template      |           21 |    21 |                                                                            |
| saleor                           |            3 |     3 |                                                                            |

El aviso falso necesita leer dos archivos a la vez, así que se mira en el (c).

## Consecuencias

- Los proyectos guardados conservan su luz en la lista hasta que se analicen otra vez. La lista no dice cuántos scripts
  faltan: la API guarda la luz, no ese número.
- El informe seguirá en verde si un problema no tiene regla. Las listas lo dicen, y hay que ajustarlas al añadir reglas.
- Los títulos de los apartados de una entrega son de la página, no se guardan.
- No cambia el contrato del grafo ni la base de datos: los textos van en el contenido de la entrega.
