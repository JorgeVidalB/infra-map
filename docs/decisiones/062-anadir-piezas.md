# ADR-062: Añadir piezas con plantillas

- **Estado:** Aceptada
- **Fecha:** 2026-12-26

## Contexto

La 11.1 corrige el mapa ([ADR-060](060-editar-desde-el-mapa.md)) y la 11.2 cambia valores ya escritos
([ADR-061](061-arreglar-avisos.md)). La 11.3 añade al proyecto una pieza nueva desde el mapa, sin IA. Las
plantillas se eligieron con los cinco repos reales de las fixtures y un repo privado, y añadiendo piezas de
ejemplo a copias de los cinco.

## Opciones consideradas

| Tema             | Opción                                              | A favor                              | En contra                                              |
| ---------------- | --------------------------------------------------- | ------------------------------------ | ------------------------------------------------------ |
| Qué se añade     | **Una pieza entera en una carpeta nueva** (elegida) | No toca lo que ya funciona           | No amplía una pieza que ya existe                      |
| Qué se añade     | Pantallas, rutas o tablas                           | Más cerca del trabajo diario         | Cada proyecto las organiza a su manera                 |
| Qué se añade     | Bases de datos en `docker-compose.yml`              | Está en varios proyectos             | Una contraseña sin definir puede parar todo el entorno |
| Workspaces de JS | **No ofrecer ahí la plantilla web** (elegida)       | Nunca propone algo roto o invisible  | Esos proyectos solo pueden añadir API                  |
| Workspaces de JS | Añadir la pieza al grupo                            | Sirve en más proyectos               | Hay que recalcular el lockfile de todo el proyecto     |
| Dónde se guardan | **Proyectos reales en este repo** (elegida)         | Se prueban como los usará el cliente | Hay que regenerar un JSON al cambiarlos                |
| Dónde se guardan | Textos dentro del código                            | Un paso menos                        | No se pueden construir ni actualizar solos             |

## Decisión

Diseño P1–P9 aprobado por Jorge el 2026-12-26.

- **P1 Qué se añade:** una pieza entera en una carpeta nueva. No se cambia ningún archivo que ya exista.
- **P2 Plantillas:** web con React y Vite, API en Go con Gin y API en Python con FastAPI. Sin Gin, el mapa
  muestra una API en Go como módulo.
- **P3 Qué traen:** una pantalla o `/health`, un test, un README y versiones fijadas; las API, además, un
  Dockerfile sin usuario administrador. Sin claves, base de datos ni login.
- **P4 Qué elige la persona:** plantilla, nombre y carpeta. Si la carpeta ya existe, no sigue.
- **P5 Workspaces de JavaScript:** no se ofrece la plantilla web y se explica por qué.
- **P6 Cómo llega:** rama nueva y PR, uno abierto a la vez por proyecto. Proponen dueños y editores.
- **P7 Publicarla** no se incluye: exigiría el permiso «Workflows». Se dice en el PR y en la web.
- **P8 Seguridad:** del usuario solo entran el nombre y la carpeta, con un formato estricto. La API solo crea
  archivos del catálogo, nunca en una carpeta que empiece por punto, y comprueba que no existe otra igual ni con
  otras mayúsculas. No se ejecuta código del cliente.
- **P9 Mantenimiento:** la CI crea, prueba y construye una pieza de cada una, y Dependabot propone versiones.

### Detalles

- **El nombre:** cada plantilla se llama `nombre-pieza`, válido en npm, Go y Python, así que se construye tal cual.
  Crear una pieza es cambiar ese texto.
- **Nombres que no sirven:** las carpetas que se salta el analizador (`dist`, `vendor`…), los paquetes de las
  plantillas (npm no instala un `react` dentro de otro) y los reservados de Go y Windows.
- **`.gitignore` y `.dockerignore`** van dentro de la carpeta de la pieza: sin ellos se subirían las dependencias
  instaladas. Son los únicos archivos que empiezan por punto.
- **Imágenes** fijadas por versión y digest. La CI las arranca sin permisos y con el disco en solo lectura.

## Consecuencias

- Una versión nueva en una plantilla no llega a las piezas ya creadas: las mantiene cada proyecto.
- Un PR de Dependabot en una plantilla falla hasta ejecutar `pnpm --filter @infra-map/templates generate`.
- **Licencia** (Jorge, 2026-12-26): las plantillas llevan [MIT-0](../../packages/templates/LICENSE.md), libre y sin citar
  a nadie, porque las piezas pasan a ser código del cliente. El resto del repo sigue bajo la FSL. Se descartaron la MIT,
  que obliga a conservar el aviso de autor, y la FSL, que limitaría lo que hace el cliente con su código. El PR de la
  pieza lo dice.
