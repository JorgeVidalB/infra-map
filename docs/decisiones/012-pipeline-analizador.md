# ADR-012: Pipeline del analizador

- **Estado:** Aceptada
- **Fecha:** 2026-12-04

## Contexto

La tarea 3.1 define cómo se conectan los detectores ([ADR-003](003-analizador.md)) para producir un `graph.json` válido ([ADR-011](011-diseno-contrato-graph.md)). Restricciones:

- El repo analizado es entrada no confiable ([ADR-009](009-linea-base-seguridad.md)).
- El resultado debe ser determinista: mismo commit, mismo grafo.
- El mismo core se usará en el worker de la fase 7.

## Opciones consideradas

| Tema                   | Opción                                             | A favor                                                                 | En contra                                                      |
| ---------------------- | -------------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------- |
| Acceso al repo         | Cada detector lee el disco                         | Libertad por detector                                                   | Límites y reglas repetidos en cada detector; varios recorridos |
| Acceso al repo         | **Índice único + `RepoReader`**                    | Reglas de seguridad en un solo lugar; un recorrido; fácil de testear    | Índice en memoria (acotado por `maxFiles`)                     |
| Symlinks               | Seguir los que quedan dentro de la raíz            | Detecta algún caso raro                                                 | Bucles, carreras entre comprobar y abrir, más código           |
| Symlinks               | **No seguir ninguno**                              | Simple y seguro                                                         | Se pierde contenido enlazado dentro del repo                   |
| Nivel C4               | Lo pone cada detector                              | Explícito                                                               | Los detectores no conocen la jerarquía completa                |
| Nivel C4               | **Lo calcula el ensamblador desde `parentId`**     | Un detector solo dice "dentro de qué"                                   | —                                                              |
| Ids                    | Aleatorios                                         | Sin colisiones                                                          | Rompen el determinismo y los diffs (fase 8)                    |
| Ids                    | **Deterministas: tipo + ruta (`app:apps/web`)**    | Estables entre análisis                                                 | Hay que recortar con hash si son largos                        |
| Mismo id, 2 detectores | Error                                              | Explícito                                                               | Impide que varios detectores enriquezcan el mismo nodo         |
| Mismo id, 2 detectores | **Fusionar con prioridad**                         | Unión de tecnologías; `.infra-map.yaml` (3.6) gana por prioridad        | Hay que definir prioridades                                    |
| Límite superado        | Fallar                                             | Nunca hay resultados incompletos                                        | Un repo grande no produce nada                                 |
| Límite superado        | **Resultado parcial + advertencias + `truncated`** | Siempre hay grafo; se sabe que está incompleto                          | El consumidor debe mirar `truncated`                           |
| Tiempo total           | **Plazo cooperativo (`AbortSignal`)**              | Sin hilos ni procesos; cada paso está acotado por los límites de tamaño | No interrumpe un cálculo síncrono en curso                     |
| Tiempo total           | `worker_thread` con `terminate()`                  | Corte forzoso                                                           | Más complejidad (bundle del worker, paso de mensajes)          |

## Decisión

- **Pipeline:** `RepoReader.open` (índice) → detectores en serie, ordenados por `id` → `assemble` → `assertGraph`.
- **Interfaz:** `Detector { id, priority, detect(ctx) → { nodes?, edges?, findings? } }`. `ctx` trae `repo` (`RepoReader`), `source` y `signal`. Los nodos se emiten sin `level`; sin `parentId` cuelgan del nodo sistema (`system`).
- **`RepoReader`:** es el único acceso al disco.
  - Indexa en anchura con entradas ordenadas y salta carpetas de dependencias, builds y cachés.
  - No sigue ningún symlink: usa `Dirent` sin seguirlo y abre con `O_NOFOLLOW`. Antes de leer comprueba que la carpeta real sigue dentro de la raíz.
  - Solo lee archivos regulares e indexados: nada de FIFOs, dispositivos ni rutas con `..`.
- **Límites por defecto** (configurables en la CLI):

  | Límite                | Valor       |
  | --------------------- | ----------- |
  | Tamaño por archivo    | 1 MiB       |
  | Archivos indexados    | 20 000      |
  | Profundidad           | 25 carpetas |
  | Bytes leídos en total | 64 MiB      |
  | Tiempo total          | 60 s        |

- **Ensamblador:**
  - Fusiona nodos por id: unión de tecnologías; en el resto de campos gana la mayor prioridad. Automáticos 0–99, override del usuario 1000.
  - Calcula niveles. Un padre inexistente se sustituye por el sistema; más de 4 niveles o un ciclo descartan el nodo.
  - Recorta textos a los límites del contrato y descarta URLs que no son http(s).
  - Elimina aristas y hallazgos repetidos o con referencias rotas.
  - Ordena con comparación por código (sin depender del idioma del sistema).
- **Errores:**
  - Un detector que falla se aísla, y la advertencia guarda solo el tipo de error: su mensaje puede citar el contenido del repo.
  - Al vencer el tiempo se entrega el resultado parcial. La cancelación externa se propaga.
  - Un grafo inválido a la salida es un bug y hace fallar la ejecución.
- **Git:** el analizador nunca ejecuta `git` sobre el repo, porque `core.fsmonitor` o los hooks pueden ejecutar comandos. Los metadatos (commit, ref) se leerán de `.git/` como texto.
- **CLI:** `infra-map analyze <ruta> [-o archivo] [--name] [--timeout] [--max-files] [--max-file-size]`.
  - El grafo va a stdout o al archivo, y las advertencias a stderr.
  - Códigos de salida: 0 bien (aunque sea parcial), 1 error de análisis o argumentos, 2 ruta ilegible o archivo de salida no escribible.

## Consecuencias

- Los detectores (3.2–3.6) solo implementan `detect`: no repiten reglas de seguridad ni cálculo de niveles.
- La lectura secuencial hace que, aunque se agote el presupuesto, el resultado siga siendo el mismo para el mismo repo.
- El corte forzoso por tiempo queda para la fase 7: contenedor efímero ([ADR-009](009-linea-base-seguridad.md)) o `worker_thread`.
- Queda un riesgo residual: si se cambia una carpeta intermedia por un symlink entre la comprobación y la apertura del archivo, la lectura podría escapar. Solo es posible si alguien modifica el repo mientras se analiza, y en la fase 7 lo cubre el aislamiento del contenedor.
- El contrato exporta `ID_PATTERN` e `ID_MAX_LENGTH` para que el productor valide ids sin duplicar la expresión.
- `analyze` aún no tiene detectores (`DEFAULT_DETECTORS` vacío): el grafo solo lleva el nodo sistema hasta la 3.2. El test de regresión de secretos y symlinks ya corre sobre esa lista y crece con ella.

> **Nota (2026-12-10, tarea 3.5):** al fusionar nodos, el tipo `module` que viene de un detector automático (prioridad ≤ 99) ya no pisa un tipo más concreto: se trata como un campo vacío. El override del usuario sí puede poner `module`. Motivo y alternativas en [ADR-017](017-detector-python.md) (G6).

> **Nota (2026-12-11, tarea 3.6):** el ensamblador acepta del override del usuario (prioridad ≥ 100) correcciones parciales de nodos (`patches`) y nodos ocultos (`hide`). Un nodo oculto se quita con sus descendientes, sus aristas y sus hallazgos. Si un detector automático los manda, se ignoran con un aviso. Del nodo sistema solo se toman `tech` y `description`, venga de quien venga. Los detectores pueden devolver avisos (`warnings`), que pasan a la salida con el código `detector-warning`. Detalle en [ADR-019](019-override-infra-map-yaml.md).

> **Nota (2026-12-11, revisión de la 3.8):** leer commit y ref de `.git/` como texto se pospone a la tarea 7.7. En el SaaS, el worker los recibirá de la API de GitHub, así que hoy solo los usaría la CLI local, y no compensa añadir ahora una lectura de disco nueva. El diseño ya está aprobado: `.git/HEAD` y la ref suelta o `packed-refs`, con las garantías de `RepoReader`, formatos estrictos y sin seguir `gitdir:`. Mientras tanto, `analysis.sources` no lleva `commit` ni `ref`.

> **Nota (2026-12-15, tarea 5.2):** tras los detectores hay una etapa de lentes. `analyze` ensambla primero lo de los detectores, pasa esos nodos a las lentes y vuelve a ensamblar con lo que devuelven. Los detectores pueden publicar `hostAliases` (host → nodo), que no van al grafo. Además, un `external` o un `actor` sin `parentId` ya no cuelga del sistema: queda en el nivel 1, junto a él (C4). Detalle en [ADR-028](028-lente-comunicacion.md).

> **Nota (2026-12-15, tarea 5.5):** un nodo `cloud` sin `parentId` también queda en el nivel 1, junto al sistema, como `external` y `actor`: el destino de un despliegue (Cloudflare, AWS…) no es parte del sistema. Detalle en [ADR-031](031-lentes-datos-despliegue.md).
