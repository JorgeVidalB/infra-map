import { describe, expect, it } from "vitest";
import { FAKE_SECRET } from "../test/fixtures.ts";
import { hasRandomRun, isSafeName, looksLikeSecret, RANDOM_RUN_MIN } from "./secrets.ts";

/** Une las partes en tiempo de ejecución: así gitleaks no ve un secreto en el código fuente. */
const fake = (...parts: string[]) => parts.join("");

const SHAPES: Record<string, string> = {
  github: FAKE_SECRET,
  "github de grano fino": fake("github", "_pat_", "11ABCDEFG0123456789_abcdefghij"),
  gitlab: fake("glpat", "-", "abcdefghij0123456789"),
  aws: fake("AKIA", "ABCDEFGHIJKLMNOP"),
  google: fake("AIza", "Sy", "A".repeat(33)),
  stripe: fake("sk", "_live_", "abcdefghij0123"),
  slack: fake("xoxb", "-", "1234567890-abcdef"),
  npm: fake("npm", "_", "a".repeat(36)),
  "sk-": fake("sk", "-", "proj-abcdefghij0123456789"),
  jwt: fake("eyJ", "hbGciOiJIUzI1NiJ9", ".", "eyJ", "zdWIiOiIxMjM0NTY3ODkwIn0", ".firma"),
  pem: fake("-----BEGIN ", "RSA PRIVATE KEY-----"),
  "url con credenciales": fake("postgres://", "usuario:clave", "@db/app"),
};

describe("looksLikeSecret (ADR-019, H5)", () => {
  it.each(Object.entries(SHAPES))(
    "detecta la forma %s, también dentro de un texto",
    (_, secret) => {
      expect(looksLikeSecret(secret)).toBe(true);
      expect(looksLikeSecret(`API de pagos (${secret}) en producción`)).toBe(true);
    },
  );

  it("no marca textos normales", () => {
    for (const text of [
      "API de pedidos",
      "app:apps/web",
      "https://stripe.com/docs",
      "https://usuario@example.com",
      "Postgres 16 con réplica de lectura",
      "sk-corto",
      "ghp_corto",
    ]) {
      expect(looksLikeSecret(text)).toBe(false);
    }
  });

  it("tarda poco con textos largos y repetitivos", () => {
    const start = performance.now();
    for (const text of ["://".repeat(5000), `://${":".repeat(10_000)}`, "eyJ".repeat(5000)]) {
      looksLikeSecret(text);
    }
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe("isSafeName (3.8, P1)", () => {
  /** Token hexadecimal en minúsculas: un nombre válido de npm y de PyPI sin forma conocida. */
  const HEX = fake("deadbeef", "0123456789abcdef", "0123456789ab");

  it("rechaza tokens en minúsculas que son nombres válidos de npm o PyPI", () => {
    expect(isSafeName(HEX)).toBe(false);
    expect(isSafeName(`api-${HEX}`)).toBe(false);
    expect(isSafeName(fake("xoxb", "-", "1234567890-abcdef"))).toBe(false);
    expect(isSafeName(FAKE_SECRET)).toBe(false);
  });

  it("acepta nombres legibles, aunque sean largos o lleven números", () => {
    const names = [
      "@acme/eslint-config",
      "full-stack-fastapi-template",
      "saleor",
      "react-email-v2",
      "worker_2024.core",
      "abcdefghijklmnopqrstuvwxyzabcdef", // larga pero sin dígitos
      `${"a".repeat(RANDOM_RUN_MIN - 3)}12`, // con dígitos pero corta
    ];
    expect(names.filter((name) => !isSafeName(name))).toEqual([]);
  });

  it("hasRandomRun corta la serie en cada separador", () => {
    expect(hasRandomRun("abc123-def456-ghi789-jkl012-mno345")).toBe(false);
    expect(hasRandomRun("abc123def456ghi789jkl012mno345")).toBe(true);
  });
});
