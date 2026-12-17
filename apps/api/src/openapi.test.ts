import { readFile } from "node:fs/promises";

import { expect, it } from "vitest";

import { generateOpenapi } from "./openapi.ts";

// docs/api/openapi.json debe coincidir con las rutas (ADR-033, B9).
it("docs/api/openapi.json está al día (si falla, regenera con `pnpm --filter @infra-map/api openapi`)", async () => {
  const committed = JSON.parse(
    await readFile(new URL("../../../docs/api/openapi.json", import.meta.url), "utf8"),
  ) as unknown;
  expect(await generateOpenapi()).toStrictEqual(committed);
});
