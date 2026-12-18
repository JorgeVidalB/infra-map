# Cómo contribuir

1. Rama desde `develop`: `feat/…`, `fix/…`, `docs/…`, `chore/…`.
2. Commits con [Conventional Commits](https://www.conventionalcommits.org) (`feat(analyzer): detector de docker-compose`). Los valida un hook.
3. Antes de abrir el PR: `pnpm check`.
4. PR contra `develop`; se fusiona con la CI en verde.

## Reglas

- Nunca subir secretos. Usa `.env` (ignorado) y documenta variables en `.env.example`. gitleaks revisa cada commit.
- Toda decisión técnica relevante va en un ADR (`docs/decisiones/`). Si cambia una decisión, se escribe un ADR nuevo; el anterior no se borra.
- Al cerrar una tarea del [roadmap](docs/roadmap.md), márcala con fecha y agrega una entrada en la [bitácora](docs/bitacora.md).
- Dependencias nuevas: justificar en el PR. Si piden scripts de instalación, decidir en `allowBuilds` de `pnpm-workspace.yaml`.
