import { describe, expect, it, vi } from "vitest";
import { requestJobKey } from "./identity.ts";

const REQUEST = {
  api: "https://api.example.net",
  jobId: "3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90",
  audience: "https://web.example.com",
};

function fakeFetch(key: () => Response, identity = () => new Response("identidad\n")) {
  return vi.fn<typeof fetch>(async (url) =>
    String(url).startsWith("http://metadata.google.internal/") ? identity() : key(),
  );
}

const denied = () => new Response(null, { status: 401 });

describe("pedir la clave de un trabajo", () => {
  it("la cambia por la identidad del contenedor", async () => {
    const calls = fakeFetch(() => Response.json({ secret: "clave" }));
    expect(await requestJobKey(REQUEST, calls)).toBe("clave");
    const [metadata, api] = calls.mock.calls;
    expect(String(metadata?.[0])).toContain("audience=https%3A%2F%2Fweb.example.com");
    expect(new Headers(metadata?.[1]?.headers).get("metadata-flavor")).toBe("Google");
    expect(String(api?.[0])).toBe(`${REQUEST.api}/v1/jobs/${REQUEST.jobId}/key`);
    expect(new Headers(api?.[1]?.headers).get("authorization")).toBe("Bearer identidad");
  });

  it("si nadie espera ese trabajo, no hay nada que hacer", async () => {
    const calls = fakeFetch(() => new Response(null, { status: 404 }));
    expect(await requestJobKey(REQUEST, calls)).toBeUndefined();
  });

  it("falla sin identidad, si la API la rechaza o con otra respuesta", async () => {
    const attempts = [
      fakeFetch(() => Response.json({}), denied),
      fakeFetch(denied),
      fakeFetch(() => Response.json({ secret: 1 })),
    ];
    const failures = await Promise.allSettled(attempts.map((call) => requestJobKey(REQUEST, call)));
    expect(failures.map(({ status }) => status)).toEqual(["rejected", "rejected", "rejected"]);
    expect(attempts[0]).toHaveBeenCalledTimes(1);
  });
});
