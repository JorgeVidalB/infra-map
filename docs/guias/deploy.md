# Deploy del visor

El visor se publica en Cloudflare Workers desde la CI ([ADR-026](../decisiones/026-deploy-visor.md)), con los entornos del [ADR-020](../decisiones/020-entornos-despliegue.md).

| Entorno    | Se despliega con                       | URL                                                     |
| ---------- | -------------------------------------- | ------------------------------------------------------- |
| Preview    | Cada PR de una rama de este repo       | `https://pr-<n>-infra-map-dev.<subdominio>.workers.dev` |
| `dev`      | Cada fusión en `develop`               | `https://infra-map-dev.<subdominio>.workers.dev`        |
| Producción | Un tag `vX.Y.Z`, con aprobación manual | `https://infra-map.<subdominio>.workers.dev`            |

## Configuración inicial (una vez)

1. **Cuenta de Cloudflare** (plan gratuito). En _Workers & Pages_, elige el subdominio `workers.dev`.
2. **Account ID:** está en la portada de _Workers & Pages_.
3. **Tres tokens de API** (_My Profile → API Tokens → Create Token → Custom token_), uno por entorno:
   - nombre: `infra-map-preview`, `infra-map-dev` e `infra-map-production`;
   - permiso: _Account → Workers Scripts → Edit_, y nada más;
   - recursos: solo tu cuenta;
   - con fecha de caducidad.
4. **Secretos en GitHub** (_Settings → Environments_), en `preview`, `dev` y `production`, cada uno con su token:
   - `CLOUDFLARE_API_TOKEN`;
   - `CLOUDFLARE_ACCOUNT_ID`.

   Con `gh`: `gh secret set CLOUDFLARE_API_TOKEN --env dev` (pide el valor sin dejarlo en el historial).

5. **Primer deploy de `dev`:** se hace solo al fusionar en `develop`. Los previews necesitan que el Worker `infra-map-dev` ya exista.

## Publicar una versión

1. Comprueba que `dev` funciona.
2. PR `develop → main` y fusiónalo con **merge commit** (no squash; [ADR-043](../decisiones/043-rama-develop.md)).
3. En `main` actualizado, crea el tag y súbelo: `git tag vX.Y.Z && git push origin vX.Y.Z` (sube la versión menor con funciones nuevas).
4. Aprueba el deploy en _Actions_ (el Environment `production` lo pide).
5. Crea la release: `gh release create vX.Y.Z --generate-notes`.

## Probar en local

```sh
corepack pnpm --filter @infra-map/web build
cd .github/deploy
corepack pnpm install --frozen-lockfile --ignore-scripts
corepack pnpm exec wrangler deploy --dry-run --env=""   # o --env=production
corepack pnpm exec wrangler dev --env=""                # sirve dist con las cabeceras de _headers
```

## Actualizar wrangler

Dependabot abre los PR de `.github/deploy`. A mano: cambia la versión exacta en `package.json` y ejecuta `corepack pnpm install --lockfile-only --ignore-scripts` en esa carpeta.
