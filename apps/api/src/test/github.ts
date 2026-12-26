import { githubClient, type GithubClient } from "../github/client.ts";

// GitHub simulado para los tests (ADR-055): responde a las cuatro peticiones que hace el cliente real
// y apunta cuáles recibió. Los datos son inventados.

export const GITHUB_WEB_ORIGIN = "https://web.example.com";
const CLIENT_ID = "app-de-prueba";
const CLIENT_SECRET = "secreto-de-prueba-de-la-app";

export interface FakeRepository {
  readonly id: number;
  readonly full_name: string;
  readonly private: boolean;
  readonly permissions?: { readonly push: boolean };
}

export interface FakeInstallation {
  readonly id: number;
  readonly suspended_at?: string | null;
  readonly repositories: readonly FakeRepository[];
}

export interface FakeGithub {
  readonly client: GithubClient;
  /** Lo que ve la persona que confirma quién es. */
  installations: readonly FakeInstallation[];
  /** Estado con el que falla la API, si se fija. */
  failWith: number | undefined;
  revokeFails: boolean;
  /** `MÉTODO ruta` de cada petición. */
  readonly calls: string[];
  /** Cuerpos JSON enviados. */
  readonly bodies: Record<string, unknown>[];
  /** Permisos dados y no anulados. */
  readonly liveTokens: Set<string>;
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

const page = (url: URL, items: readonly FakeRepository[]) => {
  const size = Number(url.searchParams.get("per_page"));
  const start = (Number(url.searchParams.get("page")) - 1) * size;
  return items.slice(start, start + size);
};

export function fakeGithub(): FakeGithub {
  let issued = 0;

  const fakeFetch: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const method = init?.method ?? "GET";
    fake.calls.push(`${method} ${url.pathname}`);
    const headers = new Headers(init?.headers);
    const body =
      typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    if (init?.body !== undefined) fake.bodies.push(body);

    if (url.href === "https://github.com/login/oauth/access_token") {
      // GitHub contesta 200 también cuando rechaza el código.
      if (body["code"] !== "bueno" || body["client_secret"] !== CLIENT_SECRET) {
        return json({ error: "bad_verification_code" });
      }
      issued += 1;
      const token = `permiso-${issued}`;
      fake.liveTokens.add(token);
      return json({ access_token: token, token_type: "bearer" });
    }
    if (url.origin !== "https://api.github.com") throw new TypeError("destino inesperado");
    if (method === "DELETE") {
      if (fake.revokeFails) return json({}, 503);
      fake.liveTokens.delete(String(body["access_token"]));
      return new Response(null, { status: 204 });
    }
    if (fake.failWith !== undefined) return json({ message: "detalle" }, fake.failWith);
    if (!fake.liveTokens.has(headers.get("authorization")?.replace("Bearer ", "") ?? "")) {
      return json({}, 401);
    }
    if (url.pathname === "/user/installations") {
      const installations = fake.installations.map(({ id, suspended_at: suspended }) => ({
        id,
        suspended_at: suspended ?? null,
      }));
      return json({ total_count: installations.length, installations });
    }
    const id = Number(/^\/user\/installations\/(\d+)\/repositories$/.exec(url.pathname)?.[1]);
    const found = fake.installations.find((item) => item.id === id);
    if (found === undefined) return json({}, 404);
    return json({
      total_count: found.repositories.length,
      repositories: page(url, found.repositories),
    });
  };

  const fake: FakeGithub = {
    client: githubClient({
      clientId: CLIENT_ID,
      clientSecret: CLIENT_SECRET,
      slug: "infra-map-prueba",
      redirectUri: `${GITHUB_WEB_ORIGIN}/api/v1/github/callback`,
      fetch: fakeFetch,
    }),
    installations: [],
    failWith: undefined,
    revokeFails: false,
    calls: [],
    bodies: [],
    liveTokens: new Set(),
  };
  return fake;
}
