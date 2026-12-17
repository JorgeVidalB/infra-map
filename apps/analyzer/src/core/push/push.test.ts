import { once } from "node:events";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MAX_RESPONSE_BYTES, pushGraph } from "./push.ts";
import { resolvePushTarget, type PushTarget } from "./target.ts";

const WS = "11111111-2222-4333-8444-555555555555";
const PROJECT = "66666666-7777-4888-9999-aaaaaaaaaaaa";
const ANALYSIS = "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff";
const TOKEN = `im_${"b".repeat(43)}`;
const GRAPH = '{"schemaVersion":"0.4.0"}';

interface Received {
  method: string | undefined;
  url: string | undefined;
  headers: IncomingMessage["headers"];
  body: string;
}

type Handler = (response: ServerResponse) => void;

let server: Server;
let base: string;
let handler: Handler;
let received: Received[];

function json(status: number, body: unknown): Handler {
  return (response) => {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify(body));
  };
}

function target(timeoutSeconds = 5): PushTarget {
  return resolvePushTarget({
    api: base,
    workspace: WS,
    project: PROJECT,
    token: TOKEN,
    timeoutSeconds,
  });
}

function push(timeoutSeconds?: number) {
  return pushGraph(GRAPH, target(timeoutSeconds), { userAgent: "infra-map-cli/test" });
}

beforeAll(async () => {
  server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      received.push({
        method: request.method,
        url: request.url,
        headers: request.headers,
        body: Buffer.concat(chunks).toString("utf8"),
      });
      handler(response);
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  server.close();
  await once(server, "close");
});

beforeEach(() => {
  received = [];
  handler = json(201, { analysis: { id: ANALYSIS }, duplicate: false });
});

describe("pushGraph", () => {
  it("envía el grafo con el token y las cabeceras esperadas", async () => {
    expect(await push()).toStrictEqual({
      kind: "uploaded",
      analysisId: ANALYSIS,
      duplicate: false,
    });
    expect(received).toHaveLength(1);
    const [request] = received;
    expect(request?.method).toBe("POST");
    expect(request?.url).toBe(`/v1/workspaces/${WS}/projects/${PROJECT}/analyses`);
    expect(request?.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(request?.headers["content-type"]).toBe("application/json");
    expect(request?.headers["user-agent"]).toBe("infra-map-cli/test");
    expect(request?.body).toBe(GRAPH);
  });

  it("un 200 es un duplicado", async () => {
    handler = json(200, { analysis: { id: ANALYSIS }, duplicate: true });
    expect(await push()).toStrictEqual({ kind: "uploaded", analysisId: ANALYSIS, duplicate: true });
  });

  it("un 2xx sin un id válido es una respuesta inesperada", async () => {
    handler = json(201, { analysis: { id: "<script>" } });
    expect(await push()).toStrictEqual({ kind: "unexpected", reason: "response", status: 201 });
  });

  it("no sigue redirecciones", async () => {
    handler = (response) => {
      response.writeHead(307, { location: "https://otro.example.com/robar" });
      response.end();
    };
    expect(await push()).toStrictEqual({ kind: "unexpected", reason: "redirect", status: 307 });
    expect(received).toHaveLength(1);
  });

  it("un 4xx devuelve el código y el número de problemas", async () => {
    handler = json(422, {
      error: "invalid_graph",
      issues: [
        { path: "/", message: "x" },
        { path: "/a", message: "y" },
      ],
    });
    expect(await push()).toStrictEqual({
      kind: "rejected",
      status: 422,
      code: "invalid_graph",
      issues: 2,
    });
  });

  it("descarta un código de error con formato libre", async () => {
    handler = json(403, { error: "Texto Libre <b>" });
    expect(await push()).toStrictEqual({ kind: "rejected", status: 403 });
  });

  it.each([
    [429, "rate_limited"],
    [500, "server"],
    [503, "server"],
  ] as const)("un %i es reintentable", async (status, reason) => {
    handler = json(status, { error: "x" });
    expect(await push()).toStrictEqual({ kind: "unavailable", reason });
  });

  it("no lee más de MAX_RESPONSE_BYTES", async () => {
    handler = (response) => {
      response.writeHead(201, { "content-type": "application/json" });
      response.end(
        JSON.stringify({ analysis: { id: ANALYSIS }, pad: "x".repeat(MAX_RESPONSE_BYTES) }),
      );
    };
    expect(await push()).toStrictEqual({ kind: "unexpected", reason: "response", status: 201 });
  });

  it("corta cuando se agota el tiempo", async () => {
    handler = () => {
      // No responde nunca.
    };
    expect(await push(1)).toStrictEqual({ kind: "unavailable", reason: "timeout" });
  });

  it("un servidor inalcanzable es un error de red", async () => {
    const closed = createServer();
    closed.listen(0, "127.0.0.1");
    await once(closed, "listening");
    const { port } = closed.address() as AddressInfo;
    closed.close();
    await once(closed, "close");
    const unreachable = resolvePushTarget({
      api: `http://127.0.0.1:${port}`,
      workspace: WS,
      project: PROJECT,
      token: TOKEN,
    });
    expect(await pushGraph(GRAPH, unreachable, { userAgent: "t" })).toStrictEqual({
      kind: "unavailable",
      reason: "network",
    });
  });
});
