# ADR-063: Crear un proyecto desde cero

- **Estado:** Aceptada
- **Fecha:** 2026-12-26

## Contexto

Hasta ahora hacía falta un repositorio con código. La fase 10 permite empezar sin nada: se elige un nombre y las
piezas, y el proyecto nace con su mapa. Se apoya en las plantillas del [ADR-062](062-anadir-piezas.md).

## Opciones consideradas

| Tema                      | Opción                                                    | A favor                                  | En contra                                           |
| ------------------------- | --------------------------------------------------------- | ---------------------------------------- | --------------------------------------------------- |
| Quién crea el repositorio | **La persona, con un enlace ya rellenado** (elegida)      | Ningún permiso nuevo                     | Hasta tres visitas a GitHub                         |
| Quién crea el repositorio | La app de cambios, con permiso para crear repositorios    | Una visita menos                         | Lo tendría que dar también quien solo quiere editar |
| Quién crea el repositorio | Una tercera app                                           | Permisos separados                       | Tres apps que instalar                              |
| Primeros archivos         | **Directos, solo si el repositorio está vacío** (elegida) | Nace con su mapa; no hay nada que romper | Es una excepción a «siempre por PR»                 |
| Primeros archivos         | Un README directo y el resto por PR                       | Más cerca de la regla                    | Un paso más, y sin mapa útil hasta aceptarlo        |

GitHub tiene desde octubre de 2026 un permiso solo para crear repositorios (`repository_creation`), más estrecho que
el de administración. Queda como mejora si los clientes se atascan en ese paso.

## Decisión

Diseño N1–N9 aprobado por Jorge el 2026-12-26.

- **N1 Quién lo crea:** la persona, en `github.com/new` con el nombre ya puesto.
- **N2 Piezas:** una web, una API (Go o Python) o las dos, en `web/` y `api/`, y un README general.
- **N3 Primeros archivos:** directos a la rama principal, solo si el repositorio está vacío. Después, siempre por PR.
- **N4 Si no está vacío:** no se escribe nada; se ofrece «Añadir pieza», que va por PR.
- **N5 Quién:** solo un dueño del workspace, en un repositorio donde GitHub dice que puede escribir.
- **N6 Privado** por defecto en el enlace.
- **N7 No incluye** conectar la web con la API, base de datos, login, publicación ni comprobaciones en GitHub.
- **N8 Seguridad:** solo entran las piezas elegidas; los archivos salen de las plantillas. Nunca se fuerza, y el
  permiso es de un repositorio y se anula al terminar.
- **N9 Entrega:** la API, la web y una prueba con GitHub real.

### Detalles

- **Dos commits:** GitHub rechaza crear árboles y commits en un repositorio vacío (409). El primer archivo va por
  `PUT /contents` y los demás en un segundo commit.
- **Reintentar:** el primer archivo tiene un texto fijo. Si algo falla antes del segundo commit, se reconoce y se
  sigue. Cualquier otra cosa en el repositorio cuenta como «no está vacío».
- **Si alguien sube código a la vez,** la rama ya no avanza en línea recta y GitHub rechaza el cambio. Lo único
  nuestro que puede quedar es ese primer README.
- **Sin tablas nuevas:** un repositorio vacío ya deja su análisis en `empty`, y al llenarlo se pide otro.

## Consecuencias

- `src/github/starter.ts` es el único sitio que escribe en una rama principal.
- La licencia MIT-0 de las plantillas cubre también el README general, y el README lo dice.
- **Probado con GitHub real** (2026-12-26), con una web y una API en Go: las dos apps dejan elegir un repositorio
  vacío y la de cambios escribe en él. 20 archivos en dos commits en unos 5 segundos, y el mapa unos 4 después. Con
  un repositorio que ya tenía archivos no se escribió nada. Sin probar así: la API en Python, ni arrancar las piezas.
