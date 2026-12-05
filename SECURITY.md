# Seguridad

## Reportar una vulnerabilidad

No abras un issue público. Usa el reporte privado de GitHub: pestaña **Security → Report a vulnerability** de este repositorio.

Incluye qué componente afecta, cómo reproducirlo y su impacto. Se responde en un plazo de 7 días.

## Alcance

Infra Map lee repositorios de terceros, así que se tratan como entrada no confiable. Son especialmente relevantes:

- Ejecución de código del repositorio analizado.
- Lectura de archivos fuera del repositorio (symlinks, rutas).
- Secretos que terminen en `graph.json` o en logs.
- Inyección de HTML/JS en la web a partir de datos del grafo.

Reglas completas: [ADR-009](docs/decisiones/009-linea-base-seguridad.md).
