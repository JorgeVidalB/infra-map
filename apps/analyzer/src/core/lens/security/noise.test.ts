import { describe, expect, it } from "vitest";
import { secretShapesIn } from "@infra-map/override/secrets";
import { credentialNoise, isFalseKey } from "./noise.ts";

/** Une las partes en tiempo de ejecución: así gitleaks no ve un secreto en el código fuente. */
const fake = (...parts: string[]) => parts.join("");

const url = (credentials: string, host: string) => fake("postgres://", credentials, "@", host);

/** `true` si la primera línea tiene forma de secreto y toda ella se descarta. */
function falseKey(text: string): boolean {
  const lines = text.split("\n");
  const shapes = secretShapesIn(lines[0] ?? "");
  expect(shapes.length).toBeGreaterThan(0);
  return shapes.every((shape) => isFalseKey(shape, lines, 0));
}

const PEM = fake("-----BEGIN ", "PRIVATE KEY-----");
const PEM_BODY = fake("MIIEvQIBADANBgkqhkiG9w0", "BAQEFAASCBKcwggSjAgEAAoIB");
const RANDOM = "a8Kd03mZq71LxVb95TnRw2Yc";

describe("credentialNoise (ADR-048, S1 y S2)", () => {
  it.each([
    "usuario:clave",
    "usuario:contraseña",
    "usuario:token",
    "app:your-password",
    "app:****",
    "app:xxxx",
    "app:...",
    "app:…",
    "{user}:{password}",
    "app:%(password)s",
    "app:${DB_PASSWORD}",
  ])("contraseña de relleno: %s", (credentials) => {
    expect(credentialNoise(url(credentials, "db.empresa.com/app"))).toBe("relleno");
  });

  it.each([
    "localhost:5432/app",
    "localhost",
    "localhost), y",
    "127.0.0.1/app",
    "[::1]:5432/app",
    "example.com",
    "db.example.org:5432/app",
  ])("host local o de ejemplo: %s", (host) => {
    expect(credentialNoise(url("app:Kd03mZq7", host))).toBe("local");
  });

  it.each([
    "db:5432/app",
    "10.0.0.5/app",
    "db.empresa.com/app",
    "localhost.empresa.com/app",
    "miexample.com/app",
    "example.com.empresa.com/app",
    "localhost@db.empresa.com/app",
    "localhost,db.empresa.com/app",
    "localhost:5432,db.empresa.com/app",
  ])("cualquier otro host sigue avisando: %s", (host) => {
    expect(credentialNoise(url("app:Kd03mZq7", host))).toBeUndefined();
  });

  it("basta una credencial que pueda ser real para avisar", () => {
    const real = url("app:Kd03mZq7", "db.empresa.com");
    expect(credentialNoise(`${url("a:clave", "db")} ${real}`)).toBeUndefined();
    expect(credentialNoise(`${url("a:clave", "localhost")},${real}`)).toBeUndefined();
    expect(credentialNoise(`${url("a:clave", "db")} ${url("a:Kd03", "localhost")}`)).toBe("local");
  });

  it("una contraseña que solo contiene una palabra de relleno sigue avisando", () => {
    expect(credentialNoise(url("app:clave-larga", "db"))).toBeUndefined();
    expect(credentialNoise(url("app:your-pass-93", "db"))).toBeUndefined();
  });
});

describe("isFalseKey (ADR-048, S4)", () => {
  it.each([
    fake("sk", "-loading-indicator-container"),
    fake("sk", "-your-openai-api-key-goes-here"),
    fake("ghp", "_xxxxxxxxxxxxxxxxxxxxxxxx"),
    fake("sk", "_live_xxxxxxxxxxxxxxxx"),
    fake("sk", "_test_xxxxxxxxxxxxxxxx"),
    fake("xoxb", "-your-slack-bot-token"),
    fake("xoxb", "-xxxx-xxxx-xxxx"),
    fake("AKIA", "IOSFODNN7EXAMPLE"),
    `key.replace("${PEM}", "")`,
    `const header = "${PEM}";\nexport function createPrivateKeyFromPemString() {}`,
  ])("no es una clave: %s", (text) => {
    expect(falseKey(text)).toBe(true);
  });

  it.each([
    fake("sk", "-proj-", RANDOM),
    fake("ghp", "_", RANDOM),
    fake("github", "_pat_", RANDOM),
    fake("sk", "_live_", RANDOM),
    fake("xoxb", "-1234567890-", RANDOM),
    fake("AKIA", "ABCDEFGHIJKLMNOP"),
    `${PEM}\n${PEM_BODY}`,
    `"${PEM}\\n${PEM_BODY}"`,
    `"${PEM}\\n" +\n  "${PEM_BODY}"`,
    `${fake("-----BEGIN RSA ", "PRIVATE KEY-----")}\nProc-Type: 4,ENCRYPTED\nDEK-Info: AES\n\n${PEM_BODY}`,
  ])("con aspecto real sigue en error: %s", (text) => {
    expect(falseKey(text)).toBe(false);
  });

  it("un ejemplo no tapa una clave real en la misma línea", () => {
    const example = fake("ghp", "_xxxxxxxxxxxxxxxxxxxxxxxx");
    expect(falseKey(`${example} ${fake("ghp", "_", RANDOM)}`)).toBe(false);
    expect(falseKey(`${example} ${fake("github", "_pat_", RANDOM)}`)).toBe(false);
  });
});
