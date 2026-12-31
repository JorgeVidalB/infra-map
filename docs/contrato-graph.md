# Contrato `graph.json`

Formato único que produce el analizador y consumen la web y la API. Versión actual: **0.7.0**.

- Fuente de verdad: [`packages/graph-schema/src/schema.ts`](../packages/graph-schema/src/schema.ts) (TypeBox, [ADR-007](decisiones/007-contrato-graph-json.md)).
- JSON Schema generado: [`packages/graph-schema/graph.schema.json`](../packages/graph-schema/graph.schema.json).
- Ejemplo completo: [`packages/graph-schema/examples/nova-store.graph.json`](../packages/graph-schema/examples/nova-store.graph.json) (proyecto ficticio del mock).
- Decisiones de diseño: [ADR-011](decisiones/011-diseno-contrato-graph.md).

## Ejemplo mínimo

```json
{
  "schemaVersion": "0.7.0",
  "analysis": {
    "generatedAt": "2026-12-04T12:00:00Z",
    "generator": { "name": "infra-map", "version": "0.1.0" },
    "sources": [{ "name": "mi-app", "ref": "main", "commit": "a1c9f3e" }]
  },
  "project": { "id": "mi-app", "name": "Mi app" },
  "nodes": [
    { "id": "sistema", "level": 1, "kind": "system", "name": "Mi app" },
    {
      "id": "web",
      "parentId": "sistema",
      "level": 2,
      "kind": "frontend",
      "name": "Web",
      "location": { "repo": "mi-app", "path": "apps/web/" }
    },
    { "id": "db", "parentId": "sistema", "level": 2, "kind": "database", "name": "PostgreSQL" }
  ],
  "edges": [{ "from": "web", "to": "db", "kind": "sql" }],
  "findings": [
    { "nodeId": "db", "lens": "security", "severity": "ok", "message": "Sin acceso público" }
  ]
}
```

## Raíz

| Campo           | Tipo                    | Obligatorio | Descripción                                                    |
| --------------- | ----------------------- | ----------- | -------------------------------------------------------------- |
| `$schema`       | string                  | no          | Ruta o URL al JSON Schema, para autocompletado en editores.    |
| `schemaVersion` | semver                  | sí          | Versión del contrato con la que se generó el archivo.          |
| `analysis`      | [Análisis](#análisis)   | sí          | Cuándo, con qué y sobre qué repos se generó.                   |
| `project`       | objeto                  | sí          | `id`, `name`, `description?` del proyecto.                     |
| `nodes`         | [Nodo](#nodo)[]         | sí          | Todos los nodos de todos los niveles, en una lista plana.      |
| `edges`         | [Arista](#arista)[]     | sí          | Relaciones entre nodos de cualquier nivel.                     |
| `findings`      | [Hallazgo](#hallazgo)[] | sí          | Observaciones de las lentes sobre los nodos.                   |
| `layout`        | [Layout](#layout)       | no          | Posiciones manuales; sin ellas la web calcula el layout (ELK). |
| `coverage`      | [Cobertura](#cobertura) | no          | Qué se entendió del repo y qué no (desde 0.5.0).               |

No se aceptan campos desconocidos en ningún objeto (`additionalProperties: false`).

## Análisis

| Campo         | Descripción                                                                                                                |
| ------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `generatedAt` | Fecha ISO 8601 (`date-time`).                                                                                              |
| `generator`   | `{ name, version }` de la herramienta que lo generó.                                                                       |
| `sources`     | Repos analizados (1–100): `name` (clave única que usan las ubicaciones), `url?` (http/https), `ref?`, `commit?` (SHA hex). |
| `rules`       | Opcional: reglas de aviso que se aplicaron (máx. 500). Sin él, no consta qué se buscó (desde 0.7.0).                       |

## Nodo

| Campo         | Tipo                                | Descripción                                                                                                       |
| ------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `id`          | string                              | Único en el grafo. Letras, números y `. _ : / @ -`; máx. 200. `root` está reservado (desde 0.3.0).                |
| `parentId`    | string                              | Nodo que lo contiene. Ausente = nivel 1.                                                                          |
| `level`       | 1–4                                 | Nivel C4: 1 sistema, 2 contenedores, 3 componentes, 4 detalle. Debe ser el del padre + 1.                         |
| `kind`        | enum                                | `actor`, `system`, `frontend`, `backend`, `database`, `cloud`, `external`, `module`, `file`, `endpoint`, `table`. |
| `name`        | string                              | Nombre visible (máx. 200).                                                                                        |
| `description` | string                              | Máx. 2000.                                                                                                        |
| `tech`        | `{ name, version? }[]`              | Tecnologías detectadas.                                                                                           |
| `location`    | `{ repo, path, line? }`             | Dónde está en el código. `repo` debe existir en `analysis.sources`.                                               |
| `url`         | string                              | Solo `http://` o `https://` (ej. un endpoint externo).                                                            |
| `activity`    | `{ windowDays, changes, commits? }` | Cambios en los últimos `windowDays` días y últimos commits (`sha`, `message`, `date`, `repo?`; máx. 50).          |

## Arista

| Campo   | Descripción                                                                                                                                                                                                                      |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `from`  | Id del nodo origen.                                                                                                                                                                                                              |
| `to`    | Id del nodo destino (distinto de `from`).                                                                                                                                                                                        |
| `kind`  | `https`, `grpc`, `websocket`, `oauth`, `sql`, `queue`, `webhook`, `import`, `fk`, `deploy`, `depends` (dependencia sin protocolo conocido, ej. `depends_on` de docker-compose; desde 0.2.0), `http` (HTTP sin TLS; desde 0.4.0). |
| `label` | Texto corto opcional (ej. `OAuth 2.0`, `customer_id`).                                                                                                                                                                           |

Una arista puede unir nodos de **niveles distintos** (ej. un módulo con una base de datos). Ver [cómo se dibuja](#cómo-lo-interpreta-la-web).

## Hallazgo

| Campo      | Descripción                                                                                    |
| ---------- | ---------------------------------------------------------------------------------------------- |
| `nodeId`   | Nodo al que se refiere.                                                                        |
| `lens`     | `security`, `communication`, `data`, `deployment`.                                             |
| `severity` | `info` (sin riesgo, no cuenta como aviso; desde 0.6.0), `ok` (positivo), `warn`, `error`.      |
| `message`  | Texto (máx. 2000). **Nunca incluye el valor de un secreto**, solo dónde está y de qué tipo es. |
| `ruleId`   | Regla del analizador que lo generó (ej. `security/token-in-web-storage`).                      |
| `location` | `{ repo, path, line? }`.                                                                       |

## Cobertura

Opcional (desde 0.5.0, [ADR-038](decisiones/038-cobertura-honesta.md)). Dice qué partes del repo no se entendieron, para que ninguna quede vacía sin aviso.

| Campo       | Descripción                                                                                                                          |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `complete`  | `false` si el análisis se cortó por un límite o por tiempo.                                                                          |
| `languages` | Máx. 100: `name` (de la tabla del analizador, nunca del repo), `files` y `status`: `analyzed`, `manifest-only` o `unsupported`.      |
| `gaps`      | Máx. 500 huecos: `repo`, `path` (carpeta con `/` final o archivo), `reason`, `language?`, `files` y `nodeId?` (contenedor afectado). |

Motivos (`reason`): `unsupported-language` (código en un lenguaje sin soporte), `unsupported-manifest` (manifiesto conocido que no se lee, como `pom.xml`), `no-owner` (código con soporte fuera de todo contenedor), `limit` (no se leyó por un límite) y `skipped` (no se pudo leer o analizar). Los tests y las carpetas ignoradas no cuentan.

## Layout

Opcional. `{ [vista]: { [nodeId]: { x, y } } }`, con `x`, `y` en porcentaje del lienzo (0–100).

- `vista` es el id del nodo que se está viendo por dentro, o `root` para el nivel 1. Por eso ningún nodo puede tener el id `root`.
- Puede incluir posiciones de nodos externos a la vista (nodos "ref").
- Si falta una vista o un nodo, la web lo posiciona con ELK.

## Reglas que valida `validateGraph`

Además del JSON Schema:

- Ids de nodo y nombres de repo únicos. Ningún nodo usa el id reservado `root` (desde 0.3.0).
- `parentId` existe, no hay ciclos, y `level` = nivel del padre + 1 (nodos sin padre: nivel 1).
- `from`, `to` y `nodeId` apuntan a nodos existentes; ninguna arista une un nodo consigo mismo.
- Todo `location.repo` está declarado en `analysis.sources`.
- Las vistas y nodos de `layout` existen.
- En `coverage`, los lenguajes no se repiten, cada `repo` está en `analysis.sources` y cada `nodeId` existe (desde 0.5.0).
- `schemaVersion`: versión mayor distinta → error; versión menor más nueva → advertencia.

## Cómo lo interpreta la web

Reglas de presentación ([ADR-011](decisiones/011-diseno-contrato-graph.md)); no se guardan en el archivo:

- **Vista de un nodo** = sus hijos directos.
- **Aristas implícitas**: una arista entre nodos profundos se muestra en cada nivel uniendo los ancestros visibles. Ej.: `http → gateway` (nivel 3) aparece en el nivel 2 como `web → gateway`. Si ya existe una arista explícita entre esos dos nodos, no se duplica.
- **Nodos "ref"**: si una arista sale de la vista hacia un nodo de otra rama, ese nodo se dibuja punteado como referencia.
- **Estado** (ok / atención / falla) de un nodo = peor severidad de sus hallazgos **y los de sus descendientes** (`info` < `ok` < `warn` < `error`; `info` no cuenta como aviso). No hay campo `status`.
- **Resúmenes** (número de repos, contenedores, tecnologías, cambios) se calculan agregando descendientes.
- **Lentes** ([ADR-030](decisiones/030-selector-lentes.md)): con una lente elegida, el estado de un nodo es la peor severidad de los hallazgos de esa lente, suyos y de sus descendientes. Un nodo sin esos hallazgos se atenúa, salvo que toque una arista que la lente resalta: seguridad, `oauth` y `http`; comunicación, `http`, `https`, `websocket`, `grpc`, `queue` y `webhook`; datos, `sql`, `fk` y `queue`; despliegue, `deploy`.
- Todo texto del grafo se muestra como texto, nunca como HTML ([ADR-009](decisiones/009-linea-base-seguridad.md)).

## Versionado

`schemaVersion` sigue semver:

| Cambio                                                                     | Versión |
| -------------------------------------------------------------------------- | ------- |
| Corrección de documentación o límites más permisivos                       | patch   |
| Campo opcional nuevo, valor nuevo en un enum                               | minor   |
| Campo eliminado o renombrado, campo nuevo obligatorio, límite más estricto | major   |

- En `0.x` el contrato aún puede cambiar con minors incompatibles; se estabiliza en `1.0.0` al cerrar la fase 4.
- Un cambio mayor llega con una función de migración para leer archivos viejos (la API guarda análisis históricos).
- Como productor y consumidores están en el mismo monorepo, se actualizan juntos en el mismo PR.

Historial:

| Versión | Fecha      | Cambio                                                                                                                                                |
| ------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0.1.0   | 2026-12-04 | Versión inicial ([ADR-011](decisiones/011-diseno-contrato-graph.md)).                                                                                 |
| 0.2.0   | 2026-12-10 | Tipo de arista `depends` para dependencias sin protocolo conocido ([ADR-016](decisiones/016-detector-docker-compose.md)).                             |
| 0.3.0   | 2026-12-11 | El id `root` queda reservado para la vista raíz. Límite más estricto, en `0.x` como minor ([ADR-011](decisiones/011-diseno-contrato-graph.md), nota). |
| 0.4.0   | 2026-12-15 | Tipo de arista `http` para HTTP sin TLS ([ADR-028](decisiones/028-lente-comunicacion.md)).                                                            |
| 0.5.0   | 2026-12-17 | Campo opcional `coverage`: lenguajes y huecos de lo que no se entendió ([ADR-038](decisiones/038-cobertura-honesta.md)).                              |
| 0.6.0   | 2026-12-18 | Severidad `info` para hallazgos sin riesgo (ruido) ([ADR-041](decisiones/041-menos-ruido.md)).                                                        |
| 0.7.0   | 2026-12-31 | Campo opcional `analysis.rules`: las reglas de aviso que se aplicaron ([ADR-070](decisiones/070-reglas-y-revision-en-la-entrega.md)).                 |

## Herramientas

```sh
infra-map analyze ruta/al/repo -o graph.json       # genera el grafo (ADR-012); siempre pasa validateGraph
infra-map validate ruta/graph.json                 # valida un archivo (código 0 ok, 1 inválido, 2 no se pudo leer)
pnpm --filter @infra-map/graph-schema generate     # regenera graph.schema.json tras cambiar schema.ts
pnpm --filter @infra-map/graph-schema example      # regenera el ejemplo desde el mock
```

Un test falla si `graph.schema.json` no está al día con `schema.ts`.

En código:

```ts
import { parseGraphJson, validateGraph, type Graph } from "@infra-map/graph-schema";

const result = parseGraphJson(text); // JSON.parse + límite de tamaño (50 MB) + validación
if (result.ok) use(result.graph);
else console.error(result.errors); // [{ path: "/nodes/3/parentId", message: "..." }]
```
