# ADR-021: Visor web: carga del grafo, ejemplos y dependencias por tarea

- **Estado:** Aceptada
- **Fecha:** 2026-12-11

## Contexto

La tarea 4.1 es la primera pantalla útil del visor: cargar un `graph.json` y validarlo con el contrato. Restricciones:

- El grafo es **entrada no confiable** ([ADR-009](009-linea-base-seguridad.md)): todo su texto puede intentar inyectar HTML o URLs peligrosas.
- La CSP de producción (`apps/web/public/_headers`) es estricta: `connect-src 'self'`, `script-src 'self'` y `font-src 'self'`.
- [ADR-002](002-frontend.md) fija el stack completo del visor: React Flow, ELK en un Worker, Zustand, TanStack Router, Motion y shadcn/ui.
- Medida en Node (en un navegador será parecida): validar 1 000 nodos (0,5 MB) tarda 40 ms; 10 000 nodos (4,6 MB), 274 ms; 50 000 nodos (23 MB), 1,3 s.

## Opciones consideradas

| Tema                     | Opción                                                        | A favor                                                   | En contra                                              |
| ------------------------ | ------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------ |
| W1 qué se ve en la 4.1   | Solo la pantalla de carga                                     | Mínimo                                                    | Al cargar no se ve nada del grafo                      |
| W1 qué se ve en la 4.1   | **Carga + resumen provisional (recuentos y nodos por nivel)** | Primera pantalla útil; errores visibles por ruta          | El resumen se sustituye en la 4.2                      |
| W2 origen del grafo      | **Archivo (arrastrar o elegir) + ejemplos incluidos**         | El archivo no sale del navegador; la CSP no cambia        | Sin carga por URL                                      |
| W2 origen del grafo      | Además, cualquier URL                                         | Cómodo                                                    | Abre `connect-src` a cualquier origen; permite rastreo |
| W3 ejemplos              | **Nova Store + el grafo de este repo**                        | Datos propios; demuestra la CLI                           | Hay que regenerar el segundo                           |
| W3 ejemplos              | Además, los 5 repos reales                                    | Variedad                                                  | Datos derivados de terceros publicados en la web       |
| W4 dependencias          | Todas las de ADR-002 ahora                                    | Una sola vez                                              | Dependencias sin uso; más superficie                   |
| W4 dependencias          | **Cada una en la tarea que la usa**                           | Superficie mínima; cada PR de dependencias se revisa solo | Varios PRs de dependencias                             |
| W5 hilo de la validación | **Hilo principal, con estado "Validando…"; medir**            | Simple                                                    | Un archivo grande congela la pantalla un momento       |
| W5 hilo de la validación | Web Worker desde ya                                           | Nunca bloquea                                             | Más código antes de saber si hace falta                |

## Decisión

Se eligen las opciones en negrita.

- **Pantalla** (`apps/web/src/App.tsx`): carga → "Validando…" → resumen o errores. Una carga nueva descarta la anterior si aún no ha terminado.
  - `GraphLoader`: zona de arrastre, selector de archivo (solo se lee el primero) y botones de ejemplo.
  - `ValidationErrors`: ruta (JSON Pointer) y mensaje de cada problema, como mucho 100. Nunca cita el contenido del archivo.
  - `GraphSummary` (provisional): proyecto, generador, fecha, recuentos, tipos presentes y nodos por nivel con ubicación, URL y tecnologías.
- **Ejemplos** (`src/graph/examples.ts`): se cargan bajo demanda con `import()` (sin peso en la carga inicial) y pasan por la misma validación.
  - **Nova Store:** el ejemplo del contrato.
  - **Infra Map:** el grafo de este repo, generado con `pnpm --filter @infra-map/analyzer web-example`. Usa el `.infra-map.yaml` de la raíz ([ADR-019](019-override-infra-map-yaml.md)). Un test del analizador falla si su estructura (ids, tipos, nombres y aristas) queda desfasada; las tecnologías y versiones no se comparan, para que las actualizaciones de Dependabot no lo rompan.
- **Seguridad:**
  - Todo el texto del grafo se pinta como texto de React. Nunca se usa `dangerouslySetInnerHTML`: oxlint lo prohíbe y un test lo comprueba con nombres que llevan HTML.
  - Los enlaces pasan por `safeUrl` (solo `http:` y `https:`) aunque el contrato ya lo exija, y se abren con `rel="noopener noreferrer"`.
  - Si el archivo no es JSON, `parseGraphJson` solo da la línea y la columna: el mensaje de V8 citaba un trozo del texto. Se corrigió en el contrato.
- **Dependencias:** la 4.1 no añade ninguna. React Flow y ELK entran en la 4.2; TanStack Router en la 4.3; shadcn/ui y Motion en la 4.4–4.5.
  - _Nota 2026-12-14:_ la 4.4 y la 4.5 no los necesitaron; siguen previstos para cuando haya pestañas, diálogos o animaciones que los justifiquen ([ADR-025](025-visor-barra-lateral.md), B7).
- **Validación:** en el hilo principal. Con las medidas de arriba, en la 4.2 la validación pasa a un Web Worker junto con ELK.
- **Roadmap:** la 4.1 deja de incluir "o URL". La carga remota llega en la fase 6, desde la API y en el mismo origen.

## Consecuencias

- Ya se puede abrir cualquier `graph.json` en la web (`pnpm --filter @infra-map/web dev`) y ver si es válido y qué contiene.
- La CSP de producción no cambia.
- Al cambiar los paquetes, el `.infra-map.yaml` o los detectores, hay que regenerar el ejemplo de este repo: el test lo indica.
- La 4.2 sustituye `GraphSummary` por el lienzo. `summarize` y los nombres de los tipos (`KIND_LABELS`) se reutilizan en la barra lateral (4.5).

> **Nota (2026-12-11, tarea 4.2):** la validación pasó a un Web Worker junto con las vistas y el layout ELK, como se previó en W5. `GraphSummary` desapareció y `summarize` se quedó solo con los recuentos. Los ejemplos los carga el worker por su id. Detalle en [ADR-022](022-visor-lienzo-worker.md).

> **Nota (2026-12-11, tarea 4.3):** TanStack Router no entra en la 4.3 sino en la fase 6, cuando la web lea proyectos de la API y tenga varias pantallas. La vista va en la URL (`?ejemplo=…&vista=…`) con la History API, sin dependencias; solo los ejemplos son enlazables. Detalle en [ADR-023](023-visor-zoom-niveles.md).
