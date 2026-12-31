import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { tar } from "../test/tar.ts";
import { downloadRepository } from "./download.ts";
import { SCHEMA_VERSION } from "@infra-map/graph-schema";
import { GENERATOR } from "../core/analyze.ts";
import { runJob } from "./run.ts";

// El proceso de análisis contra una API y un GitHub simulados (ADR-056).

const API = "http://127.0.0.1:3000";
const JOB = { api: API, jobId: "trabajo", secret: "clave-del-trabajo" };
const COMMIT = "c".repeat(40);
const CLAIM = { token: "permiso-de-lectura", fullName: "nova/web", commit: COMMIT };
const LINK = `https://api.github.com/repos/nova/web/tarball/${COMMIT}`;
const ARCHIVE = "https://codeload.github.com/nova/web/legacy.tar.gz/x?token=temporal";
const REVOKE = "https://api.github.com/installation/token";

const REPO = gzipSync(
  tar(
    {
      name: "nova-web-c/package.json",
      content: JSON.stringify({ name: "web", dependencies: { express: "5.0.0" } }),
    },
    { name: "nova-web-c/index.js", content: "import express from 'express';\n" },
  ),
);

type Answers = Record<string, () => Response>;
interface Call {
  url: string;
  authorization: string | null;
  body: unknown;
}

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "infra-map-worker-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function redirect(location: string) {
  return new Response(null, { status: 302, headers: { location } });
}

function fakeNetwork(answers: Answers = {}) {
  const calls: Call[] = [];
  const routes: Answers = {
    [`${API}/v1/jobs/trabajo/claim`]: () => Response.json(CLAIM),
    [`${API}/v1/jobs/trabajo/result`]: () => new Response(null, { status: 204 }),
    [`${API}/v1/jobs/trabajo/failure`]: () => new Response(null, { status: 204 }),
    [LINK]: () => redirect(ARCHIVE),
    [ARCHIVE]: () => new Response(REPO),
    [REVOKE]: () => new Response(null, { status: 204 }),
    ...answers,
  };
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : undefined;
    calls.push({ url, authorization: new Headers(init?.headers).get("authorization"), body });
    const answer = routes[url];
    if (answer === undefined) throw new TypeError(`destino inesperado: ${url}`);
    return answer();
  };
  const bodyOf = (action: string) => calls.find((call) => call.url.endsWith(`/${action}`))?.body;
  return { fetch: fakeFetch, calls, bodyOf };
}

/** Una API que manda arreglar algo. */
const fixWork = (fix: object): Answers => ({
  [`${API}/v1/jobs/trabajo/claim`]: () => Response.json({ fix }),
  [`${API}/v1/jobs/trabajo/fix`]: () => new Response(null, { status: 204 }),
});

const signal = () => AbortSignal.timeout(20_000);

describe("runJob", () => {
  it("descarga, analiza y sube el mapa", async () => {
    const net = fakeNetwork();
    expect(await runJob({ ...JOB, dir }, { signal: signal(), fetch: net.fetch })).toBe(true);
    expect(net.calls.map((call) => call.url)).toStrictEqual([
      `${API}/v1/jobs/trabajo/claim`,
      LINK,
      ARCHIVE,
      REVOKE,
      `${API}/v1/jobs/trabajo/result`,
    ]);
    // Dice con qué analizador va: si es otro, la API repite el análisis (ADR-070).
    expect(net.bodyOf("claim")).toStrictEqual({
      schemaVersion: SCHEMA_VERSION,
      analyzerVersion: GENERATOR.version,
    });
    expect(net.bodyOf("result")).toMatchObject({ analysis: { sources: [{ name: "web" }] } });
  });

  it("arregla los archivos que le manda la API, sin hablar con GitHub (ADR-061)", async () => {
    const text = "f({ rejectUnauthorized: false });\n";
    const files = [
      { path: "src/a.js", text, lines: [1] },
      { path: "src/b.js", text: "nada();\n", lines: [1] },
    ];
    const net = fakeNetwork(fixWork({ ruleId: "security/tls-verification-disabled", files }));
    expect(await runJob({ ...JOB, dir }, { signal: signal(), fetch: net.fetch })).toBe(true);
    const start = text.indexOf("false");
    expect(net.bodyOf("fix")).toStrictEqual({
      files: [
        {
          path: "src/a.js",
          patches: [{ start, end: start + 5, text: "true" }],
          fixed: [1],
          pending: [],
        },
        { path: "src/b.js", patches: [], fixed: [], pending: [1] },
      ],
    });
    expect(net.calls).toHaveLength(2);

    const unknown = fakeNetwork(fixWork({ ruleId: "security/env-file", files }));
    await runJob({ ...JOB, dir }, { signal: signal(), fetch: unknown.fetch });
    expect(unknown.bodyOf("failure")).toStrictEqual({ code: "internal" });
  });

  it("cada destino recibe solo su credencial", async () => {
    const net = fakeNetwork();
    await runJob({ ...JOB, dir }, { signal: signal(), fetch: net.fetch });
    for (const { url, authorization } of net.calls) {
      let expected: string | null = `Bearer ${JOB.secret}`;
      if (url === ARCHIVE) expected = null;
      else if (new URL(url).origin === "https://api.github.com") expected = `Bearer ${CLAIM.token}`;
      expect([url, authorization]).toStrictEqual([url, expected]);
    }
    expect(JSON.stringify(net.bodyOf("result"))).not.toContain(CLAIM.token);
  });

  it.each([204, 401, 404])(
    "si la API responde %i al pedir el trabajo, no hace nada",
    async (status) => {
      const net = fakeNetwork({
        [`${API}/v1/jobs/trabajo/claim`]: () => new Response(null, { status }),
      });
      expect(await runJob({ ...JOB, dir }, { signal: signal(), fetch: net.fetch })).toBe(false);
      expect(net.calls).toHaveLength(1);
    },
  );

  it.each<[string, string, Answers]>([
    ["GitHub no da el archivo", "github", { [LINK]: () => new Response(null, { status: 500 }) }],
    [
      "la redirección va a otro sitio",
      "github",
      { [LINK]: () => redirect("https://mala.example/x") },
    ],
    ["el archivo llega cortado", "github", { [ARCHIVE]: () => new Response(REPO.subarray(0, 90)) }],
    ["no es un gzip", "github", { [ARCHIVE]: () => new Response("<html>") }],
    [
      "la API rechaza el mapa",
      "internal",
      { [`${API}/v1/jobs/trabajo/result`]: () => new Response(null, { status: 422 }) },
    ],
    [
      "el mapa es demasiado grande",
      "too_large",
      { [`${API}/v1/jobs/trabajo/result`]: () => new Response(null, { status: 413 }) },
    ],
  ])("si %s, avisa con un código y anula el permiso", async (_case, code, answers) => {
    const net = fakeNetwork(answers);
    expect(await runJob({ ...JOB, dir }, { signal: signal(), fetch: net.fetch })).toBe(false);
    expect(net.bodyOf("failure")).toStrictEqual({ code });
    expect(net.calls.map((call) => call.url)).toContain(REVOKE);
  });

  it("no pide nada con un repositorio mal formado", async () => {
    const net = fakeNetwork({
      [`${API}/v1/jobs/trabajo/claim`]: () => Response.json({ ...CLAIM, fullName: "../../user" }),
    });
    await runJob({ ...JOB, dir }, { signal: signal(), fetch: net.fetch });
    expect(net.bodyOf("failure")).toStrictEqual({ code: "internal" });
    expect(net.calls).toHaveLength(2);
  });

  it("si se acaba el tiempo, lo dice", async () => {
    const net = fakeNetwork();
    await runJob({ ...JOB, dir }, { signal: AbortSignal.abort(), fetch: net.fetch });
    expect(net.bodyOf("failure")).toStrictEqual({ code: "timeout" });
  });

  it("si borraron el proyecto, no insiste", async () => {
    const net = fakeNetwork({
      [`${API}/v1/jobs/trabajo/result`]: () => new Response(null, { status: 404 }),
    });
    expect(await runJob({ ...JOB, dir }, { signal: signal(), fetch: net.fetch })).toBe(false);
    expect(net.bodyOf("failure")).toBeUndefined();
  });
});

describe("downloadRepository", () => {
  it("corta una descarga demasiado grande, comprimida o no", async () => {
    const limits = { maxDownloadBytes: 1e6, maxBytes: 1e6, maxEntries: 10 };
    const net = fakeNetwork();
    const attempt = (change: Partial<typeof limits>) =>
      downloadRepository(CLAIM, dir, {
        signal: signal(),
        fetch: net.fetch,
        limits: { ...limits, ...change },
      });
    await expect(attempt({ maxDownloadBytes: 50 })).rejects.toMatchObject({ code: "too_large" });
    await expect(attempt({ maxBytes: 600 })).rejects.toMatchObject({ code: "too_large" });
    expect(await readdir(dir)).toStrictEqual([]);
  });
});
