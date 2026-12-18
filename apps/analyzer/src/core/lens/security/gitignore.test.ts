import { describe, expect, it } from "vitest";
import { isIgnored, parseGitignore } from "./gitignore.ts";

function ignored(filePath: string, ...files: [base: string, text: string][]): boolean {
  return isIgnored(
    filePath,
    files.flatMap(([base, text]) => parseGitignore(base, text)),
  );
}

describe("gitignore (ADR-041, R5)", () => {
  it("nombres sueltos, comodines y anclajes", () => {
    expect(ignored("web/.env", ["", ".env\n"])).toBe(true);
    expect(ignored("web/.env.local", ["", ".env*\n"])).toBe(true);
    expect(ignored("web/.env", ["", "/.env\n"])).toBe(false);
    expect(ignored(".env", ["", "/.env\n"])).toBe(true);
    expect(ignored("web/.env", ["", "web/.env\n"])).toBe(true);
    expect(ignored("a/b/.env", ["", "**/.env\n"])).toBe(true);
    expect(ignored("web/.env", ["", "*.env\n"])).toBe(true);
    expect(ignored("web/.env", ["", "# .env\n\n.envrc\n"])).toBe(false);
  });

  it("carpetas, negaciones y .gitignore anidados", () => {
    expect(ignored("secrets/.env", ["", "secrets/\n"])).toBe(true);
    expect(ignored("x/secrets/.env", ["", "secrets/\n"])).toBe(true);
    expect(ignored(".env", ["", ".env/\n"])).toBe(false);
    expect(ignored("conf/a/.env", ["", "conf/**\n"])).toBe(true);
    expect(ignored(".env.example", ["", ".env*\n!.env.example\n"])).toBe(false);
    expect(ignored("web/.env", ["", ".env\n"], ["web", "!.env\n"])).toBe(false);
    expect(ignored("api/.env", ["web", ".env\n"])).toBe(false);
  });

  it("descarta lo que no entiende (lado seguro: no ignorado)", () => {
    expect(ignored(".env", ["", ".env[0-9]\n.e[n]v\n"])).toBe(false);
    expect(ignored(".env", ["", `${"*".repeat(9)}\n`])).toBe(false);
    expect(ignored(".env", ["", `${".env".padEnd(300, "x")}\n`])).toBe(false);
  });
});
