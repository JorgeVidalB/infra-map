import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { isPieceFolder, isPieceName, renderTemplate, type TemplateId } from "@infra-map/templates";
import { renderProject } from "@infra-map/templates/project";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { analyze } from "./analyze.ts";
import { IGNORED_DIRS } from "./repo/reader.ts";

// Una pieza nueva tiene que salir en el mapa como lo que es, y sin problemas en el informe (ADR-062).

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "infra-map-pieza-"));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

async function write(file: string, text: string) {
  const target = path.join(dir, file);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, text);
}

const PIECES: [TemplateId, string, string[]][] = [
  ["web-react", "frontend", ["React", "Vite"]],
  ["api-go", "backend", ["Gin", "Golang"]],
  ["api-python", "backend", ["FastAPI", "Python"]],
];

describe("piezas creadas con una plantilla", () => {
  it.each(PIECES)("%s sale en el mapa", async (id, kind, tech) => {
    await Promise.all(
      renderTemplate(id, "pieza-nueva").map(({ path: file, text }) =>
        write(`apps/pieza-nueva/${file}`, text),
      ),
    );
    const { graph } = await analyze(dir, { name: "cliente" });
    const piece = graph.nodes.find((node) => node.id === "app:apps/pieza-nueva");
    expect(piece).toMatchObject({ kind, name: "pieza-nueva" });
    expect(piece?.tech?.map(({ name }) => name)).toEqual(expect.arrayContaining(tech));
    expect((graph.findings ?? []).filter(({ severity }) => severity !== "ok")).toEqual([]);
    expect(graph.coverage?.gaps).toEqual([]);
  });

  it.each(["api-go", "api-python"] as const)(
    "un proyecto nuevo nace con su mapa (%s)",
    async (api) => {
      await Promise.all(
        renderProject("tienda", { web: true, api }).map(({ path: file, text }) =>
          write(file, text),
        ),
      );
      const { graph } = await analyze(dir, { name: "tienda" });
      const pieces = graph.nodes.filter(({ id }) => id.startsWith("app:"));
      expect(pieces.map(({ id, kind }) => [id, kind])).toEqual([
        ["app:api", "backend"],
        ["app:web", "frontend"],
      ]);
      expect((graph.findings ?? []).filter(({ severity }) => severity !== "ok")).toEqual([]);
      expect(graph.coverage?.gaps).toEqual([]);
    },
  );

  it("ninguna carpeta que se salta el analizador sirve de nombre", () => {
    expect([...IGNORED_DIRS].filter(isPieceName)).toEqual([]);
    expect([...IGNORED_DIRS].filter(isPieceFolder)).toEqual([]);
  });
});
