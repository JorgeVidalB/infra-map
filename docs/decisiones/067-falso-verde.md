# ADR-067: Qué significa un informe sin avisos

- **Estado:** Aceptada
- **Fecha:** 2026-12-29

## Contexto

El informe dio verde a `golang-gin-realworld-example-app`, que lleva en una constante la clave que firma los inicios de
sesión. Go no tenía regla para esa clave y, en los demás lenguajes, solo se veía escrita dentro de la propia llamada. Además,
el título decía «No encontramos problemas» aunque quedaran partes sin analizar.

Jorge aprobó el diseño el 2026-12-29, en tres PR: (a) el mensaje; (b) claves en Go, en constantes del mismo archivo, de
reserva y de sesión; (c) claves importadas de otro archivo. Este ADR cubre los tres.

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

El aviso falso necesita leer dos archivos a la vez: lo corrige el (c).

## Claves de otro archivo y de Spring (c, 2026-12-30)

- **Otro archivo:** en JavaScript, TypeScript, Python y Go, la clave se sigue por los `import` hasta donde está escrita, también
  dentro de un objeto (`config.jwt.secret`), de un JSON o de otro archivo del mismo paquete de Go. Corre después del
  recorrido y solo vuelve a abrir los archivos a los que apunta una clave (`imported-keys.ts` y `modules.ts`), con límites de
  saltos y de lecturas. El aviso sale en el archivo donde está escrita.
- **Rutas:** relativas, `@/…`, `~/…` y `src/…`; no se leen los alias propios de `tsconfig.json`. Lo que no está en el repo no se
  sigue.
- **pydantic:** un campo de `BaseSettings` con valor es una clave de reserva, porque el entorno manda.
- **Django:** si toda configuración que carga el archivo con `import *` cambia siempre `SECRET_KEY`, la de la base pasa a ser un
  dato y no un aviso. Si alguna no la cambia, o solo a veces, avisa.
- **Java:** `signWith(SignatureAlgorithm.HS256, clave)` y `setSigningKey(clave)` de jjwt.
- **Spring (`spring.ts`):** en `application.properties` y `application.yml` avisan los nombres que son la clave de un JWT.
  `${VARIABLE}` no avisa y `${VARIABLE:valor}` es de reserva. Un perfil de desarrollo es un dato, y también la clave que el
  perfil de producción toma de fuera.

En los seis repositorios no hay avisos nuevos y desaparece el falso: bakerydemo vuelve a 6. Ninguno es de Java, así que esa parte
solo está probada con casos escritos a mano.

**Queda fuera** (en el roadmap y, lo principal, en «Qué no se revisó»): claves de otro archivo en los demás lenguajes, las que
devuelve una función, las que lee `node-config`, los alias de `tsconfig.json`, `@Value("${clave:valor}")` y otras contraseñas de Spring.

## Consecuencias

- Los proyectos guardados conservan su luz en la lista hasta que se analicen otra vez. La lista no dice cuántos scripts
  faltan: la API guarda la luz, no ese número.
- El informe seguirá en verde si un problema no tiene regla. Las listas lo dicen, y hay que ajustarlas al añadir reglas.
- Los títulos de los apartados de una entrega son de la página, no se guardan.
- No cambia el contrato del grafo ni la base de datos: los textos van en el contenido de la entrega.
- **Nota (2026-12-31):** qué se buscó sale ahora de las reglas guardadas en el mapa ([ADR-070](070-reglas-y-revision-en-la-entrega.md)).
