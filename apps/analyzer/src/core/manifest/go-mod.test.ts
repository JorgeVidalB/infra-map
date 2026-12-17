import { describe, expect, it } from "vitest";
import { FAKE_SECRET } from "../../test/fixtures.ts";
import { parseGoMod } from "./go-mod.ts";

describe("parseGoMod (tarea 6A.2, ADR-039)", () => {
  it("lee module, go y require suelto y en bloque, sin las indirectas", () => {
    const result = parseGoMod(
      [
        "// comentario",
        "module github.com/acme/api/v2",
        "",
        "go 1.23.4",
        "toolchain go1.23.5",
        "",
        "require github.com/gin-gonic/gin v1.10.0",
        "",
        "require (",
        '\t"github.com/jackc/pgx/v5" v5.7.1',
        "\tgithub.com/aws/aws-sdk-go-v2/service/s3 v1.67.0 // comentario",
        "\tgolang.org/x/net v0.0.0-20240101000000-abcdef123456",
        "\tgithub.com/bytedance/sonic v1.12.0 // indirect",
        ")",
        "",
        "replace github.com/gin-gonic/gin => ../gin",
        "exclude github.com/x/y v1.0.0",
      ].join("\n"),
    );
    expect(result.module).toBe("github.com/acme/api/v2");
    expect(result.go).toBe("1.23.4");
    expect([...result.requires]).toEqual([
      ["github.com/gin-gonic/gin", "1.10.0"],
      ["github.com/jackc/pgx/v5", "5.7.1"],
      ["github.com/aws/aws-sdk-go-v2/service/s3", "1.67.0"],
      // Una pseudo-versión no es una versión simple: no se copia.
      ["golang.org/x/net", undefined],
    ]);
  });

  it("descarta rutas, versiones y módulos con formato extraño, sin citar nada", () => {
    const result = parseGoMod(
      [
        `module ${FAKE_SECRET} extra`,
        "go 1.23; rm -rf /",
        "require (",
        "\t../fuera v1.0.0",
        "\tgithub.com/a b v1.0.0",
        "\tgithub.com/ok/ok v1.0.0-<script>",
        "",
      ].join("\n"),
    );
    expect(result.module).toBeUndefined();
    expect(result.go).toBeUndefined();
    // La ruta válida se queda; la versión con formato extraño no.
    expect([...result.requires]).toEqual([
      ["github.com/a", undefined],
      ["github.com/ok/ok", undefined],
    ]);
    expect(JSON.stringify([...result.requires])).not.toContain("script");
  });

  it("un archivo vacío o roto no lanza", () => {
    expect(parseGoMod("").requires.size).toBe(0);
    expect(parseGoMod("require (\n\tgithub.com/x/y v1.0.0").requires.size).toBe(1);
  });
});
