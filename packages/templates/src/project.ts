import { renderTemplate, type TemplateFile, type TemplateId } from "./index.ts";

/**
 * Los archivos con los que nace un proyecto (ADR-063): la web en `web/`, la API en `api/` y un README general.
 */

export const API_TEMPLATE_IDS = ["api-go", "api-python"] as const satisfies readonly TemplateId[];

export interface ProjectPieces {
  readonly web: boolean;
  readonly api: (typeof API_TEMPLATE_IDS)[number] | null;
}

/** El formato que admite GitHub. */
const REPOSITORY_NAME = /^[A-Za-z0-9._-]{1,100}$/;

const WEB_README = `## Web (\`web/\`)

La página que ve la gente. Hecha con React, Vite y TypeScript. Necesita
[Node](https://nodejs.org) 22.12 o posterior.

\`\`\`sh
cd web
npm ci
npm run dev
\`\`\`

La última orden muestra una dirección que empieza por \`http://localhost\`: ábrela en el navegador.

Más detalles en [web/README.md](web/README.md).
`;

const API_README: Readonly<Record<(typeof API_TEMPLATE_IDS)[number], string>> = {
  "api-go": `## API (\`api/\`)

El servicio que responde a las peticiones. Hecho en Go con Gin. Necesita
[Go](https://go.dev/dl/) 1.27 o posterior.

\`\`\`sh
cd api
go run .
\`\`\`

Para comprobar que funciona, abre <http://localhost:8080/health> en el navegador.

Más detalles en [api/README.md](api/README.md).
`,
  "api-python": `## API (\`api/\`)

El servicio que responde a las peticiones. Hecho en Python con FastAPI. Necesita
[uv](https://docs.astral.sh/uv/).

\`\`\`sh
cd api
uv run uvicorn app.main:app --reload --port 8080
\`\`\`

Para comprobar que funciona, abre <http://localhost:8080/health> en el navegador.

Más detalles en [api/README.md](api/README.md).
`,
};

const HOW_TO_START = `## Cómo arrancarlo en tu ordenador

Hasta publicarlo, solo funciona en el ordenador donde se arranca. Si no programas, no hace falta que lo hagas.

1. Descarga el proyecto: en GitHub, botón «Code» y «Download ZIP». Descomprímelo.
2. Instala lo que pide cada parte, con el enlace que verás en ella.
3. Abre la aplicación donde se escriben las órdenes: «Terminal» en Mac y Linux, «PowerShell» en Windows.
4. Escribe \`cd\`, un espacio, arrastra a esa ventana la carpeta del proyecto y pulsa Intro.
5. Copia ahí las órdenes de cada parte, de una en una. Usa una ventana para cada parte y repite en ella el paso 4.

Para parar una parte, pulsa Control + C en su ventana.
`;

function missing({ web, api }: ProjectPieces): string {
  return [
    "## Qué falta",
    "",
    ...(web && api !== null ? ["- Conectar la web con la API: por ahora no se hablan."] : []),
    "- Publicarlo en internet.",
    "- Base de datos e inicio de sesión.",
    "- Comprobaciones automáticas en GitHub.",
    "",
    "El código es tuyo: puedes usarlo y cambiarlo sin condiciones ni citar a nadie (licencia MIT-0).",
    "",
  ].join("\n");
}

const inFolder = (folder: string, id: TemplateId) =>
  renderTemplate(id, folder).map(({ path, text }) => ({ path: `${folder}/${path}`, text }));

/** Falla si no hay ninguna pieza o el nombre del repositorio no sirve. */
export function renderProject(name: string, pieces: ProjectPieces): TemplateFile[] {
  const { web, api } = pieces;
  if (!REPOSITORY_NAME.test(name)) throw new Error("Nombre de repositorio no válido");
  if (!web && api === null) throw new Error("Un proyecto necesita al menos una pieza");
  const readme = [
    `# ${name}\n\nProyecto creado con Infra Map.\n`,
    HOW_TO_START,
    ...(web ? [WEB_README] : []),
    ...(api === null ? [] : [API_README[api]]),
    missing(pieces),
  ].join("\n");
  return [
    { path: "README.md", text: readme },
    ...(web ? inFolder("web", "web-react") : []),
    ...(api === null ? [] : inFolder("api", api)),
  ];
}
