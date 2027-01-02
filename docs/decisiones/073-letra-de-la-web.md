# ADR-073: Letra de la web

- **Estado:** Aceptada
- **Fecha:** 2027-01-02

## Contexto

Jorge pidió para la web el tipo y los tamaños de letra de Cloki, el proyecto que dio como referencia en el
[ADR-072](072-dashboard-y-formato-comun.md). Hasta ahora se usaba la letra del sistema ([ADR-022](022-visor-lienzo-worker.md), L10).
El tipo y los tamaños se midieron sobre sus capturas, no sobre el código de Cloki.

## Opciones consideradas

| Opción                                            | A favor                                        | En contra                                            |
| ------------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------- |
| **Public Sans alojada en `src/assets`** (elegida) | La misma letra en todos los equipos; CSP igual | 27 KB la primera vez (45 KB con letras poco usadas)  |
| El paquete `@fontsource-variable/public-sans`     | Se actualiza sola                              | Una dependencia más por dos archivos                 |
| Google Fonts                                      | Nada que alojar                                | Hay que abrir la CSP y avisa a Google de cada visita |

## Decisión

- **Tipo:** Public Sans (licencia OFL, en `public/licenses/`). Rutas, archivos y claves siguen en letra de ancho fijo.
- **Tamaños:** los de Tailwind se cambian en `index.css`, una vez para toda la web: 11 px rótulos, 12 notas, 13 texto y botones,
  14 menú y nombres, 15,5 título de un bloque, 22 título de la pantalla y 28 cifras.
- **Informes para el cliente:** cambian de letra, pero no de tamaño (D5 del ADR-072).

## Consecuencias

- Una pantalla nueva usa los tamaños de Tailwind (`text-sm`, `text-base`…), nunca uno suelto entre corchetes.
- Mientras se descarga la letra se ve la del sistema.
