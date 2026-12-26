# Infra Map

Herramienta para **visualizar, editar y crear** proyectos de software. Hoy analiza repositorios y muestra su infraestructura (front, back, base de datos, nube) como un **mapa navegable** con zoom por niveles ([modelo C4](https://c4model.com)) y vistas de seguridad, comunicación, datos y despliegue. Después llegan editar por PR y crear desde cero; primero SaaS y, más adelante, apps mobile.

> Estado: en desarrollo, fase 6A (análisis confiable). Contrato `graph.json` 0.6.0: [docs/contrato-graph.md](docs/contrato-graph.md). Nombre provisional. Ver el [roadmap](docs/roadmap.md).

## Estructura

```
apps/
  analyzer/          # CLI `infra-map`: analiza un repo y genera graph.json
  web/               # Visor web (React + React Flow)
  api/               # API (Fastify + Postgres): guarda proyectos y grafos
packages/
  graph-schema/      # Contrato graph.json compartido
docs/                # Análisis, roadmap, bitácora y decisiones (ADRs)
```

## Empezar

Requisitos: Node 24 y corepack (incluido en Node).

```sh
corepack enable
pnpm install
pnpm tools:gitleaks   # necesario para los hooks de commit
pnpm check            # formato, lint, tipos, tests y build
```

Guía completa: [docs/guias/arranque-local.md](docs/guias/arranque-local.md).

## Documentación

- [Análisis inicial](docs/analisis-inicial.md): la idea original (el alcance vigente está en el roadmap).
- [Roadmap](docs/roadmap.md) y [bitácora](docs/bitacora.md).
- [Contrato `graph.json`](docs/contrato-graph.md).
- [Decisiones de arquitectura](docs/decisiones/README.md).
- [Cómo contribuir](CONTRIBUTING.md) · [Seguridad](SECURITY.md).

## Licencia

[FSL-1.1-MIT](LICENSE.md): puedes usar, modificar y redistribuir el código para cualquier fin excepto ofrecer un producto que compita. Cada versión pasa a MIT a los dos años. Ver [ADR-010](docs/decisiones/010-visibilidad-licencia.md).

Las [plantillas de piezas](packages/templates/templates) llevan [MIT-0](packages/templates/LICENSE.md): libres y sin condiciones.
