# Decisiones de arquitectura (ADRs)

Cada decisión técnica importante se registra en un archivo corto para saber **qué se decidió, por qué y qué se descartó**.

- Nombre del archivo: `NNN-titulo-corto.md` (ej. `001-estructura-repositorios.md`).
- Copiar [plantilla.md](plantilla.md).
- Una decisión no se borra: si cambia, se escribe un ADR nuevo y el anterior pasa a estado **Reemplazada por ADR-NNN**.

## Índice

| ADR                                           | Decisión                                                                                                                                                  | Estado    |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| [001](001-estructura-repositorios.md)         | Estructura de repositorios: monorepo pnpm                                                                                                                 | Aceptada  |
| [002](002-frontend.md)                        | Frontend: React + Vite + React Flow + ELK (worker)                                                                                                        | Aceptada  |
| [003](003-analizador.md)                      | Analizador: Node + TS, core + CLI, stack-analyser tras adaptador                                                                                          | Aceptada  |
| [004](004-backend-api.md)                     | Backend / API: Fastify + TS                                                                                                                               | Aceptada  |
| [005](005-base-de-datos.md)                   | Base de datos: PostgreSQL + Drizzle                                                                                                                       | Aceptada  |
| [006](006-nube-hosting.md)                    | Nube: Cloudflare Pages, API en Docker, Neon                                                                                                               | Aceptada  |
| [007](007-contrato-graph-json.md)             | Contrato `graph.json`: TypeBox (JSON Schema)                                                                                                              | Aceptada  |
| [008](008-herramientas-comunes.md)            | Herramientas: pnpm + Turborepo, oxlint/oxfmt, Vitest, Playwright                                                                                          | Aceptada  |
| [009](009-linea-base-seguridad.md)            | Línea base de seguridad                                                                                                                                   | Aceptada  |
| [010](010-visibilidad-licencia.md)            | Repo público con licencia FSL-1.1-MIT                                                                                                                     | Aceptada  |
| [011](011-diseno-contrato-graph.md)           | Diseño del contrato `graph.json`: lista plana, aristas implícitas, estado derivado                                                                        | Aceptada  |
| [012](012-pipeline-analizador.md)             | Pipeline del analizador: `RepoReader` con límites, detectores, ensamblador                                                                                | Aceptada  |
| [013](013-integracion-stack-analyser.md)      | `stack-analyser`: solo su catálogo, tras un adaptador, con overrides                                                                                      | Aceptada  |
| [014](014-detector-package-json.md)           | Detector `package.json`: raíz de workspace al sistema, tipo por heurística propia, solo versiones simples                                                 | Aceptada  |
| [015](015-detector-monorepo.md)               | Detector de monorepo: YAML seguro, comparador de globs propio, aristas internas                                                                           | Aceptada  |
| [016](016-detector-docker-compose.md)         | Detector `docker-compose`; contrato 0.2.0 con aristas `depends`                                                                                           | Aceptada  |
| [017](017-detector-python.md)                 | Detector Python: `smol-toml`, requirements estricto, `settings.py` por literales, `module` débil                                                          | Aceptada  |
| [018](018-fixtures-repos-reales.md)           | Fixtures de repos reales: archivos reducidos en un JSON, snapshot del grafo y comprobación de fidelidad                                                   | Aceptada  |
| [019](019-override-infra-map-yaml.md)         | Override del usuario con `.infra-map.yaml`: formato estricto por entrada, filtro de secretos, `hide`                                                      | Aceptada  |
| [020](020-entornos-despliegue.md)             | Entornos: preview por PR, `dev` desde `main` y producción por tag con aprobación                                                                          | Aceptada  |
| [021](021-visor-carga-ejemplos.md)            | Visor: carga por archivo y ejemplos (sin URL), resumen provisional, dependencias por tarea                                                                | Aceptada  |
| [022](022-visor-lienzo-worker.md)             | Visor: lienzo con React Flow y ELK, grafo en un Web Worker, vistas niveles 1–2, CSP sin cambios                                                           | Aceptada  |
| [023](023-visor-zoom-niveles.md)              | Visor: zoom por niveles, breadcrumb, Esc, URL con History API (router en la fase 6), Web Animations                                                       | Aceptada  |
| [024](024-visor-panel-detalle.md)             | Visor: panel de detalle con la ficha del worker, selección como el mock, nodo en la URL                                                                   | Aceptada  |
| [025](025-visor-barra-lateral.md)             | Visor: barra lateral con proyecto, repos y stack calculados en el worker                                                                                  | Aceptada  |
| [026](026-deploy-visor.md)                    | Deploy del visor en Cloudflare Workers desde la CI: preview por PR, `dev` desde `main`, producción por tag                                                | Aceptada  |
| [027](027-analisis-de-codigo.md)              | Análisis de código: AST con tree-sitter en WASM, reglas como consultas, JS/TS/Python, sin LLM                                                             | Aceptada  |
| [028](028-lente-comunicacion.md)              | Lente de comunicación: etapa de lentes, endpoints y URLs base como hallazgos, externos en el nivel 1, arista `http`                                       | Aceptada  |
| [029](029-lente-seguridad.md)                 | Lente de seguridad: secretos por forma (nunca el valor), tokens con AST, librerías de auth; vulnerables a la fase 7                                       | Aceptada  |
| [030](030-selector-lentes.md)                 | Selector de lentes: resumen por lente en el worker, nodos sin datos atenuados, aristas por tipo, `?lente=`                                                | Aceptada  |
| [031](031-lentes-datos-despliegue.md)         | Lentes de datos y despliegue: Dockerfiles, GitHub Actions, destinos `cloud` con `deploy`, IaC; migraciones y tablas                                       | Aceptada  |
| [032](032-api-base-modelo-datos.md)           | API base y modelo de datos: Fastify con `/health`, Postgres con Drizzle, FKs compuestas por workspace, sin RLS aún                                        | Aceptada  |
| [033](033-api-endpoints-tokens.md)            | Endpoints de la API y tokens por workspace: `/v1/workspaces/:id`, subida validada, cuotas, límite por IP, OpenAPI                                         | Aceptada  |
| [034](034-web-lee-api.md)                     | La web lee de la API: el worker pide los grafos, token `read` en memoria, origen exacto en la CSP, TanStack Router                                        | Aceptada  |
| [035](035-deploy-api.md)                      | Deploy de la API: Cloud Run en la UE con OIDC sin secretos, imagen distroless, Neon con roles separados, migraciones en un job                            | Aceptada  |
| [036](036-cobertura-multilenguaje.md)         | Cobertura y análisis multilenguaje: bloque `coverage`, tree-sitter para más lenguajes, catálogo de huellas, menos ruido                                   | Aceptada  |
| [037](037-generacion-edicion-codigo.md)       | Generación y edición de código: plantillas más IA, todo por PR, blueprints en el monorepo, aislamiento por cliente                                        | Propuesta |
| [038](038-cobertura-honesta.md)               | Cobertura honesta: `coverage` en el contrato 0.5.0, lenguajes por tabla, huecos por contenedor o carpeta, aviso en el visor                               | Aceptada  |
| [039](039-soporte-go.md)                      | Soporte de Go: detector de `go.mod`, catálogo con `go-extra.ts`, `tree-sitter-go` y reglas de comunicación y seguridad                                    | Aceptada  |
| [040](040-catalogo-huellas.md)                | Catálogo de huellas: variables de entorno, hosts y Terraform; cada servicio remoto es un nodo del nivel 1                                                 | Aceptada  |
| [041](041-menos-ruido.md)                     | Menos ruido: severidad `info` (contrato 0.6.0), secretos de ejemplo o de relleno a `info`, `.env` ignorado sin abrir                                      | Aceptada  |
| [042](042-migraciones-sql.md)                 | Migraciones `.sql` en la lente de datos: lector propio por sentencias, tablas, relaciones y RLS de la parte Up                                            | Aceptada  |
| [043](043-rama-develop.md)                    | Rama `develop` con entorno de pruebas: `develop` → `dev`, `main` solo al cerrar fase, tag `v*` → producción                                               | Aceptada  |
| [044](044-manifiestos-php-ruby-rust.md)       | Manifiestos de PHP, Ruby y Rust con un detector genérico: lector por lenguaje, catálogo y tablas de lentes por ecosistema                                 | Aceptada  |
| [045](045-manifiestos-java-csharp.md)         | Manifiestos de Java, Kotlin y C#: lector XML propio sin DTD, Gradle sin ejecutar y tablas propias de Maven y NuGet                                        | Aceptada  |
| [046](046-gramaticas-por-lenguaje.md)         | Gramáticas por lenguaje con un registro único: un PR por lenguaje, `.wasm` sin scripts y consultas `Record<Family, …>`                                    | Aceptada  |
| [047](047-informe-semaforo.md)                | Informe en lenguaje simple: semáforo calculado en el worker, catálogo fijo de fichas por regla, pestañas "Informe" y "Mapa"                               | Aceptada  |
| [048](048-falsos-positivos-secretos.md)       | Menos falsos positivos de "posible secreto": relleno, hosts locales y claves de proveedor que no pueden ser reales a `info`                               | Aceptada  |
| [049](049-autenticacion.md)                   | Autenticación de personas: WorkOS AuthKit (sustituido por ADR-054), sesión propia en Postgres con cookie `HttpOnly`, roles por workspace y RLS            | Aceptada  |
| [050](050-cola-worker.md)                     | Cola en una tabla de Postgres y un Cloud Run Job por análisis, sin acceso a la base ni a la clave de GitHub                                               | Aceptada  |
| [051](051-github-app.md)                      | GitHub App de solo lectura, tokens por análisis y repo, webhooks firmados; app de escritura aparte en la fase 11                                          | Aceptada  |
| [052](052-nube-definitiva.md)                 | Nube definitiva: Cloud Run, Neon y Cloudflare; dominio propio y mismo origen antes del login; sin gasto hasta tener clientes                              | Aceptada  |
| [053](053-login-sesiones-roles.md)            | Login, sesiones y roles: registro con invitación, dueño como rol, RLS en todas las tablas con ámbito por transacción                                      | Aceptada  |
| [054](054-llaves-de-acceso.md)                | Login propio con llaves de acceso, sin contraseñas ni terceros; recuperación con otra llave, códigos o `admin recover`                                    | Aceptada  |
| [055](055-conectar-github.md)                 | Conectar repositorios de GitHub: consulta única sin guardar permisos, solo dueños, un repositorio por proyecto; avisos en la 7.5                          | Aceptada  |
| [056](056-analisis-automatico.md)             | Análisis automático en un proceso aparte por repositorio, descarga sin `git`; borrar proyectos es definitivo y solo de dueños                             | Aceptada  |
| [057](057-actualizar-solo.md)                 | El mapa se actualiza solo: avisos de GitHub y un repaso periódico, descanso de 5 minutos y sustitución del mapa más antiguo al llegar a 200               | Aceptada  |
| [058](058-publicar-en-la-nube.md)             | Publicar como Mapavivo: un Worker como única entrada a la API, análisis en Cloud Run Jobs, Cloud Tasks y Scheduler, borrar cuenta y workspace             | Aceptada  |
| [059](059-estado-en-vivo.md)                  | Estado en vivo: comprobaciones de GitHub Actions aparte del mapa y con su propio permiso; vigilar webs caídas, después de publicar                        | Aceptada  |
| [060](060-editar-desde-el-mapa.md)            | Editar desde el mapa: correcciones en `.infra-map.yaml`, siempre por PR y con una segunda GitHub App de escritura                                         | Aceptada  |
| [061](061-arreglar-avisos.md)                 | Arreglar avisos del informe por PR: solo cambiar un valor ya escrito, calculado en el proceso aislado; sin permiso para workflows                         | Aceptada  |
| [062](062-anadir-piezas.md)                   | Añadir piezas desde el mapa con plantillas propias: carpeta nueva por PR, sin tocar archivos existentes ni pedir permisos                                 | Aceptada  |
| [063](063-crear-desde-cero.md)                | Crear un proyecto desde cero: la persona crea el repositorio vacío y se llena con las plantillas; única escritura directa en una rama principal           | Aceptada  |
| [064](064-tareas.md)                          | Tareas: pedidos del cliente y problemas del informe, en nuestra base y ligadas al mapa; sin IA ni Issues de GitHub, y las cierra una persona              | Aceptada  |
| [065](065-entregar-a-clientes.md)             | Entregar a clientes: un workspace por cliente, informe de entrega congelado que se imprime a PDF y traspaso guiado, sin permisos nuevos de GitHub         | Aceptada  |
| [066](066-historial.md)                       | Historial y comparación de mapas: pestaña «Cambios», cuentas guardadas con cada mapa y huella del analizador; compara el navegador                        | Aceptada  |
| [067](067-falso-verde.md)                     | Un informe sin avisos no dice «sin problemas»: dice qué busca y qué no, y es gris si falta código por analizar; las entregas guardan sus textos           | Aceptada  |
| [068](068-informe-revision.md)                | Informe de revisión: avisos del mapa y hallazgos manuales, con riesgo, evidencia, esfuerzo y prioridad; borrador que se guarda y versiones que no cambian | Aceptada  |
| [069](069-pantalla-resumen.md)                | Pantalla Resumen: primera pestaña de cada proyecto, solo lectura, con los datos que ya da la API; cada bloque carga aparte                                | Aceptada  |
| [070](070-reglas-y-revision-en-la-entrega.md) | El mapa guarda qué reglas se aplicaron, se analiza de nuevo si cambian, y la entrega cuenta los hallazgos de la última revisión cerrada                   | Aceptada  |
| [071](071-pagina-de-inicio.md)                | Página de inicio: con sesión, lo urgente de todos los clientes; sin ella, una bienvenida. En los textos, un workspace es un cliente                       | Aceptada  |
| [072](072-dashboard-y-formato-comun.md)       | Dashboard con lo importante de todos los clientes, y el mismo formato en todas las pantallas: título, márgenes y ancho                                    | Aceptada  |
| [073](073-letra-de-la-web.md)                 | Public Sans alojada en la web, con los tamaños de la referencia de Jorge; los informes no cambian de tamaño                                               | Aceptada  |
| [074](074-marco-de-las-pantallas.md)          | Marco de todas las pantallas: barra arriba, menú en una tarjeta con los accesos rápidos y el contenido en otra                                            | Aceptada  |
