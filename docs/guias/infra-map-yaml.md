# Corregir el mapa con `.infra-map.yaml`

El analizador deduce el mapa a partir de los manifiestos (`package.json`, `pyproject.toml`, `docker-compose.yml`…). Cuando se equivoca o le falta algo, puedes corregirlo con un archivo `.infra-map.yaml` en la **raíz** del repo. Lo que escribas ahí gana siempre a lo detectado.

Decisión y detalles de seguridad: [ADR-019](../decisiones/019-override-infra-map-yaml.md).

## Ejemplo

```yaml
version: 1

nodes:
  # Corregir un nodo detectado: solo los campos que cambian.
  - id: app:apps/api
    name: API de pedidos
    kind: backend
    tech:
      - name: TypeBox
        version: ^1.0.0

  # Añadir algo que el analizador no ve: requiere name y kind.
  - id: ext:stripe
    name: Stripe
    kind: external
    url: https://stripe.com
    description: Pagos con tarjeta.

  # El sistema (nivel 1) solo admite description y tech.
  - id: system
    description: Tienda online de ejemplo.

edges:
  - from: app:apps/api
    to: ext:stripe
    kind: https
    label: pagos

hide:
  - app:tooling/github
```

## Campos

| Sección | Campo         | Qué es                                                                                                                                |
| ------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| —       | `version`     | Obligatorio. Siempre `1`.                                                                                                             |
| `nodes` | `id`          | Id del nodo. Los detectados se ven en `graph.json` (`app:<carpeta>`, `svc:<carpeta>/<servicio>`, `system`).                           |
| `nodes` | `name`        | Nombre visible, una línea, hasta 200 caracteres.                                                                                      |
| `nodes` | `kind`        | `frontend`, `backend`, `database`, `external`, `cloud`, `module`… (los tipos de nodo del contrato).                                   |
| `nodes` | `description` | Hasta 2 000 caracteres; admite varias líneas.                                                                                         |
| `nodes` | `parentId`    | Id del nodo que lo contiene. Sin él, el nodo va dentro del sistema, salvo `external` y `actor`, que van al nivel 1, junto al sistema. |
| `nodes` | `url`         | Solo `http://` o `https://`, sin usuario ni contraseña.                                                                               |
| `nodes` | `tech`        | Lista de `{ name, version? }`. Se **suma** a las tecnologías detectadas; con `version` corrige la versión.                            |
| `edges` | `from`, `to`  | Ids de los nodos que une.                                                                                                             |
| `edges` | `kind`        | `https`, `grpc`, `websocket`, `oauth`, `sql`, `queue`, `webhook`, `import`, `fk`, `deploy` o `depends`.                               |
| `edges` | `label`       | Texto corto opcional.                                                                                                                 |
| `hide`  | —             | Ids de nodos que no deben salir en el mapa. También se ocultan sus nodos hijos y sus relaciones.                                      |

## Reglas

- Solo se lee `.infra-map.yaml` en la raíz. `.infra-map.yml` o los archivos de subcarpetas no se leen.
- Si el archivo no es YAML válido, no tiene `version: 1` o tiene claves desconocidas arriba, se ignora entero.
- Si una entrada tiene un campo desconocido o un valor fuera de formato, se ignora **solo esa entrada**. La CLI muestra un aviso con su posición (por ejemplo, `nodes[2] no cumple el formato; se ignora`).
- Se ignora cualquier entrada que contenga algo con forma de secreto (tokens, claves privadas, URLs con contraseña). No pongas secretos en este archivo: el mapa se comparte.
- Corregir un nodo que no existe sin dar `name` y `kind` no hace nada (aviso en la CLI).
- Todavía no se pueden quitar tecnologías ni relaciones detectadas, solo ocultar nodos enteros.

## Probarlo

```sh
pnpm --filter @infra-map/analyzer dev analyze <ruta> -o graph.json
```

Los avisos salen por la salida de errores; el grafo, en `graph.json`.
