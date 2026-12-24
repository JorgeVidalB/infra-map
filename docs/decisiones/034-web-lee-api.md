# ADR-034: La web lee los grafos de la API

- **Estado:** Aceptada (D1 = a, D2–D12 aprobadas el 2026-12-17; implementada el 2026-12-17). El 2026-12-24,
  el [ADR-053](053-login-sesiones-roles.md) (L8) sustituye el token (D1), el worker de la API y su
  puerto (D2 y D7), `VITE_API_ORIGIN` (D3), CORS (D4) y la caché con ETag (D9); siguen las rutas (D5),
  los errores fijos (D8) y que el grafo no pase por el hilo principal
- **Fecha:** 2026-12-17

## Contexto

La API guarda proyectos y análisis, y la CLI los sube con `infra-map push`
([ADR-033](033-api-endpoints-tokens.md)). Hoy la web solo abre los ejemplos y archivos locales.
La 6.4 hace que lea el último grafo de un proyecto desde la API y trae TanStack Router, aplazado
en el [ADR-023](023-visor-zoom-niveles.md) hasta que hubiera varias pantallas.

Hay tres restricciones:

- **No hay login.** Es una decisión diferida a la 7.1; la API solo conoce tokens por workspace.
- **La CSP es estricta** (`connect-src 'self'`) y la API vivirá en otro origen.
- **La API aún no está publicada** (6.5). Hasta entonces, la fuente "API" solo funciona en local.

El visor público (ejemplos y archivo local) sigue igual.

## Opciones consideradas

| Tema                    | Opción                                                           | A favor                                                                  | En contra                                                                         |
| ----------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| D1 credencial (usuario) | **a. Token `read` pegado en la web, solo en memoria del worker** | Sin cambios en la API; nada persiste; se cierra la pestaña y desaparece  | Hay que pegarlo tras cada recarga; un token en el navegador es robable con un XSS |
| D1 credencial (usuario) | b. Igual, guardado en `sessionStorage`                           | Sobrevive a recargas en la pestaña                                       | Legible por cualquier script del origen                                           |
| D1 credencial (usuario) | c. Enlaces de solo lectura por proyecto (token nuevo en la API)  | Compartible sin dar acceso al workspace                                  | Otro tipo de credencial; un enlace filtrado da acceso hasta revocarlo             |
| D1 credencial (usuario) | d. Esperar al login (7.1) y no hacer la 6.4 aún                  | Sin tokens en el navegador                                               | Bloquea la fase 6                                                                 |
| D2 quién llama          | **El worker**                                                    | El grafo no pasa por el hilo principal (ADR-022); el token se queda allí | El worker gana red                                                                |
| D2 quién llama          | El hilo principal                                                | Más simple                                                               | El grafo entero cruzaría al worker por `postMessage`                              |
| D3 origen de la API     | **Origen exacto en el build y en `connect-src`; CORS en la API** | El Worker de Cloudflare sigue sin script                                 | La CSP gana un origen; preflight por `Authorization`                              |
| D3 origen de la API     | Mismo origen con un proxy `/api` en el Worker                    | CSP intacta, sin CORS                                                    | El Worker deja de ser solo assets (ADR-026): más superficie y otro deploy         |
| D4 CORS                 | **`@fastify/cors` con lista exacta**                             | Plugin oficial, probado                                                  | Una dependencia más                                                               |
| D4 CORS                 | Hook propio                                                      | Sin dependencias                                                         | Reimplementar preflight y `Vary` a mano                                           |
| D5 rutas                | **TanStack Router con rutas en código**                          | Previsto en ADR-002; parámetros tipados y validados                      | Una dependencia y algo más de bundle                                              |
| D5 rutas                | Ampliar `navigation/url.ts`                                      | Sin dependencias                                                         | Rutas con parámetros y varias pantallas a mano                                    |

## Decisión

- **D1 Credencial (la decides tú):** recomiendo **a** hasta la 7.1. El token es `read` (no puede
  subir ni crear), caduca y se puede revocar. Se pega en un campo `password` con
  `autocomplete="off"`, pasa una vez al worker y no se guarda en `localStorage`,
  `sessionStorage`, la URL ni `history.state`. El hilo principal no lo conserva. El texto avisa
  de que es temporal y recomienda un token con caducidad corta.
- **D2 El worker hace las peticiones** (`fetch` con `redirect: "error"`, plazo de 30 s, `Accept:
  application/json`). El grafo se valida con `parseGraphJson` igual que un archivo, con el
  límite del contrato. Al hilo principal solo llegan `GraphInfo`, vistas y la lista de proyectos
  ya saneada (id UUID, nombre como texto).
- **D3 Origen de la API en el build:** `VITE_API_ORIGIN` (https, un origen exacto sin ruta; http
  solo para `localhost`). Un plugin de Vite lo valida y añade ese origen a `connect-src` de
  `dist/_headers`; el resto de la CSP no cambia. Sin la variable, la fuente "API" no aparece y la
  CSP queda como hoy. Los builds publicados no la llevan hasta la 6.5.
- **D4 CORS en la API:** `@fastify/cors` (dependencia nueva) con `CORS_ORIGINS`, lista de orígenes
  exactos validada al arrancar (vacía por defecto: sin CORS). Solo `GET`; cabeceras
  `Authorization` e `If-None-Match`; expone `ETag`; sin `credentials`; `maxAge` de 10 minutos.
- **D5 TanStack Router** (`@tanstack/react-router`, dependencia nueva) con rutas definidas en
  código, sin el plugin de generación:
  - `/` — visor actual (ejemplo o archivo) con `?ejemplo=&vista=&nodo=&lente=`;
  - `/w/$workspaceId` — conectar (pegar el token) y lista de proyectos;
  - `/w/$workspaceId/p/$projectId` — último grafo del proyecto, con `?vista=&nodo=&lente=`.

  `validateSearch` y los parámetros de ruta reutilizan los validadores de hoy (UUID, `isViewId`,
  `isNodeId`, `LENS_SLUGS`). El token nunca va en la URL.

- **D6 Deep links en Cloudflare:** `not_found_handling: "single-page-application"` en
  `wrangler.jsonc`, para que `/w/…` sirva `index.html`. Las cabeceras de `_headers` aplican igual.
- **D7 Protocolo del worker:** mensajes nuevos `auth` (fija o borra el token), `projects` (lista)
  y `load` con `{ type: "api", workspaceId, projectId }`. `parseRequest` los valida como los demás.
- **D8 Errores:** mensajes fijos según el estado (401 "token inválido o caducado", 403 "el token
  no tiene permiso de lectura", 404 "no existe o no es de este workspace", 429, 5xx, red y plazo).
  Nunca se cita la respuesta ni el token. Un 401 borra el token del worker.
- **D9 Caché:** el worker guarda el `ETag` del último grafo y manda `If-None-Match` al recargar;
  un 304 reutiliza el grafo ya indexado.
- **D10 Alcance:** solo el último análisis. El historial y los diffs son de la fase 8.
- **D11 Pruebas:** tests del servicio del worker con un `fetch` falso, de las rutas y de CORS en la
  API. Comprobación en Chrome contra `vite preview` (CSP de producción) y la API local: consola
  sin errores ni violaciones de CSP, temas claro y oscuro, 800 px.
- **D12 Dependencias:** `@tanstack/react-router` en la web y `@fastify/cors` en la API, versiones
  exactas y auditadas; sin scripts de instalación.

### Cambios al implementar (2026-12-17)

- **D2 y D7, dos workers:** el del grafo se recrea en cada carga (para cancelar una validación o
  un layout largos), así que no puede guardar el token. Hay un **worker de la API** de larga vida
  que guarda el token y hace las peticiones. Para cada carga, el hilo principal crea un
  `MessageChannel`: un puerto va al worker de la API y el otro, dentro del mensaje `load`, al del
  grafo. El texto del grafo va de un worker a otro sin pasar por el hilo principal. Si el worker
  de la API no responde en 45 s, la carga falla con "tardó demasiado".
- **D1:** el hilo principal no guarda el token, solo si hay sesión (para elegir entre el
  formulario y la lista). La lista tiene "Olvidar el token", y un 401 lo vuelve a pedir con un
  aviso.
- **D5:** el router elige la pantalla por la ruta. Dentro del visor, la vista, el nodo y la lente
  siguen en `navigation/url.ts` con la History API (ADR-023), que el router observa: TanStack
  intercepta `pushState` y `replaceState`. Por eso no se usa `validateSearch`. La query se lee
  siempre como texto (`parseSearch` y `stringifySearch` propios): el router nunca la interpreta
  como JSON ni la reescribe.
- **D9:** el ETag ahorra la descarga, no la validación. Ante un 304, el worker de la API devuelve
  el último texto guardado, pero el worker del grafo, recién creado, lo vuelve a validar e indexar.
- **D3:** `isApiOrigin` también exige un host solo con letras, dígitos, puntos y guiones (o
  IPv6): `URL` acepta `https://*.example.com`. La API aplica la misma regla a `CORS_ORIGINS`.
- **D12:** `@tanstack/react-router` 1.171.0 y `@fastify/cors` 11.4.3. El router pide el permiso
  `skills` de pnpm, que se deniega como el de tsdown.
- **Bundle:** el principal pasa de 507 a 589 KB (de unos 165 a 195 KB con gzip). Un build sin
  `VITE_API_ORIGIN` deja el worker de la API casi vacío (0,08 KB).

## Consecuencias

- Un usuario con un token `read` ve los grafos de su workspace en el visor; la CLI y la CI siguen
  con tokens `write`.
- La CSP solo se amplía con el origen exacto de la API, y solo en builds que lo configuren.
- El login de la 7.1 sustituirá el token pegado por una sesión sin cambiar las rutas de la web.
- `CLAUDE.md` cambia: la CSP admite el origen de la API en `connect-src` y el Worker sirve la SPA.
- Mientras no haya login, cada recarga pide el token otra vez.
