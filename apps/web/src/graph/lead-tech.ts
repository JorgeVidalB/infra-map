/**
 * Con qué está hecha una pieza, para su tarjeta. El grafo trae las tecnologías por orden alfabético, así
 * que la primera puede ser solo el entorno («NodeJS») y no el framework que la persona reconoce («React»).
 */
import type { Node, Tech } from "@infra-map/graph-schema";

/** Nombres del catálogo del analizador. Primero los que se montan sobre otro: Next.js antes que React. */
const FRAMEWORKS: Partial<Record<Node["kind"], readonly string[]>> = {
  frontend: [
    "Next.js",
    "Nuxt.js",
    "Remix",
    "SvelteKit",
    "Tanstack Start",
    "Astro",
    "Gatsby",
    "Docusaurus",
    "VitePress",
    "React",
    "Vue.js",
    "Angular",
    "Solid js",
    "Ember",
  ],
  backend: [
    "NestJS",
    "AdonisJS",
    "Express",
    "Fastify",
    "HonoJS",
    "Koa",
    "ElysiaJS",
    "Django",
    "FastAPI",
    "Flask",
    "Laravel",
    "Symfony",
    "Rails",
    "Spring Boot",
    "ASP.NET Core",
  ],
};

/** El framework conocido de la pieza o, si no hay, su primera tecnología. */
export function leadTech({ kind, tech = [] }: Pick<Node, "kind" | "tech">): Tech | undefined {
  for (const name of FRAMEWORKS[kind] ?? []) {
    const found = tech.find((item) => item.name === name);
    if (found) return found;
  }
  return tech[0];
}
