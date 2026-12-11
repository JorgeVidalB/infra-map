# ADR-002: Frontend

- **Estado:** Aceptada
- **Fecha:** 2026-12-04

## Contexto

La web es el producto: un lienzo muy gráfico e interactivo con zoom por niveles C4, lentes, animaciones y panel de detalle (ver mock). Va detrás de login, no necesita SEO. Los grafos los genera el analizador, así que el layout debe ser automático, y deben aguantar proyectos grandes.

## Opciones consideradas

| Opción                           | A favor                                                                                                                          | En contra                                                     |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| **React Flow (`@xyflow/react`)** | Nodos son componentes React (badges, estados, íconos como en el mock); subflows/grupos; viewport, minimapa y controles incluidos | DOM/SVG: se vuelve lento con miles de nodos visibles a la vez |
| Cytoscape.js                     | Canvas, aguanta grafos grandes; muchos layouts                                                                                   | Nodos poco personalizables; integración con React manual      |
| Sigma.js (WebGL)                 | Decenas de miles de nodos                                                                                                        | Pensado para redes, no para diagramas con tarjetas ricas      |
| SPA Vite vs Next.js              | Vite: build estático, simple, ideal para app interactiva tras login                                                              | Next.js: aporta SSR/SEO que no se necesita en la app          |

## Decisión

SPA con **React + TypeScript + Vite + Tailwind**, y:

- **Lienzo:** React Flow. Layout con **ELK.js ejecutado en un Web Worker** para no bloquear la UI.
- **Estado del lienzo:** Zustand (lo usa React Flow internamente). **Datos del servidor:** TanStack Query.
- **Rutas:** TanStack Router, con nivel, nodo y lente en la URL (enlaces directos a "seguridad del front").
- **Animaciones:** Motion para transiciones de zoom y paneles.
- **Componentes:** shadcn/ui (Radix + Tailwind), accesibles y propios del repo.

## Consecuencias

- **Escalabilidad del dibujo:** el zoom C4 limita lo que se pinta a un nivel a la vez (decenas a cientos de nodos), rango cómodo para React Flow. Además: virtualización de nodos fuera de pantalla (`onlyRenderVisibleElements`), nodos memoizados y agrupación cuando un nivel supere ~500 nodos.
- El renderizado se aísla detrás de un módulo `graph-view` que recibe el grafo ya calculado; si algún día hace falta WebGL, se cambia ese módulo sin tocar el resto.
- La landing pública, si existe, va aparte (no condiciona la app).

> **Nota (2026-12-11, tarea 4.3):** el visor lleva la vista en la URL con la History API, sin router; TanStack Router entra en la fase 6, con varias pantallas. Zustand y Motion siguen pendientes de la tarea que los necesite. Ver [ADR-023](023-visor-zoom-niveles.md).
