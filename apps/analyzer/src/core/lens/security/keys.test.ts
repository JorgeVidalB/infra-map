import { afterEach, describe, expect, it } from "vitest";
import { makeRepo, type TempRepo } from "../../../test/fixtures.ts";
import { analyze } from "../../analyze.ts";
import { createSecurityLens } from "./security.ts";

let repo: TempRepo | undefined;
afterEach(async () => {
  await repo?.cleanup();
  repo = undefined;
});

/** Se une al ejecutar: así gitleaks no ve una clave en el código fuente. */
const KEY = ["clave", "de", "prueba", "7Q2"].join("-");

const MANIFESTS: Record<string, [string, string]> = {
  js: ["package.json", '{"name":"api","dependencies":{"express":"5.0.0"}}'],
  ts: ["package.json", '{"name":"api","dependencies":{"express":"5.0.0"}}'],
  py: ["pyproject.toml", '[project]\nname = "api"\ndependencies = ["fastapi"]\n'],
  go: ["go.mod", "module example.com/api\n\ngo 1.23\n"],
  java: ["pom.xml", "<project><artifactId>api</artifactId></project>"],
  kt: ["pom.xml", "<project><artifactId>api</artifactId></project>"],
  cs: ["Api.csproj", '<Project Sdk="Microsoft.NET.Sdk.Web"></Project>'],
  php: ["composer.json", '{"name":"a/api","require":{"php":"^8.3"}}'],
  rb: ["Gemfile", 'gem "rails"\n'],
  rs: ["Cargo.toml", '[package]\nname = "api"\nversion = "0.1.0"\n'],
};

/** Avisos de claves de un archivo: `regla:línea severidad`. `KEY` se cambia por la clave. */
async function keys(file: string, code: string): Promise<string[]> {
  const [manifest, content] = MANIFESTS[file.split(".").at(-1)!]!;
  repo = await makeRepo({ [manifest]: content, [file]: code.replaceAll('"KEY"', `"${KEY}"`) });
  const { graph } = await analyze(repo.root, { name: "demo", lenses: [createSecurityLens()] });
  // Nunca se enseña la clave (ADR-009).
  expect(JSON.stringify(graph)).not.toContain(KEY);
  return graph.findings
    .filter((f) => /jwt-(?:hard|fall)|session-hard|development/.test(f.ruleId ?? ""))
    .map((f) => `${f.ruleId?.split("/")[1] ?? ""}:${f.location?.line ?? ""} ${f.severity}`);
}

const JWT = "jwt-hardcoded-secret";
const FALLBACK = "jwt-fallback-secret";
const SESSION = "session-hardcoded-secret";
const GO = 'package main\nimport "github.com/golang-jwt/jwt/v5"\n';
const JS = 'import jwt from "jsonwebtoken";\n';
const JAVA = "import com.auth0.jwt.algorithms.Algorithm;\n";
const PHP = "<?php\nuse Firebase\\JWT\\JWT; use Firebase\\JWT\\Key;\n";

describe("claves de firma en constantes del mismo archivo (ADR-067)", () => {
  it.each([
    ["Go, escrita al firmar", "main.go", `${GO}func f() { t.SignedString([]byte("KEY")) }`, 3],
    [
      "Go, en una constante",
      "main.go",
      `${GO}const Secret = "KEY"\nfunc f() { t.SignedString([]byte(Secret)) }`,
      3,
    ],
    [
      "Go, en bytes y en un grupo",
      "main.go",
      `${GO}var (\n\ta = 1\n\tkey = []byte("KEY")\n)\nfunc f() { t.SignedString(key) }`,
      5,
    ],
    [
      "Go, al comprobar el pase",
      "main.go",
      `${GO}const k = "KEY"\nfunc f() { jwt.Parse(x, func(t *jwt.Token) (any, error) { return []byte(k), nil }) }`,
      3,
    ],
    ["JavaScript", "a.js", `${JS}const S = "KEY";\njwt.sign({}, S);`, 2],
    // «example» en el nombre de la aplicación no la convierte en un ejemplo.
    ["aplicación de ejemplo", "realworld-example-app/a.js", `${JS}jwt.sign({}, "KEY");`, 2],
    [
      "JavaScript, en un objeto",
      "a.js",
      `${JS}const c = { secret: "KEY" };\njwt.sign({}, c.secret);`,
      2,
    ],
    [
      "TypeScript, en una clase",
      "a.ts",
      `${JS}class A { private readonly k = "KEY" as const;\n f() { return jwt.sign({}, this.k!); } }`,
      2,
    ],
    [
      "TypeScript con jose",
      "a.ts",
      'import { jwtVerify } from "jose";\nconst s = new TextEncoder().encode("KEY");\nawait jwtVerify(t, s);',
      2,
    ],
    ["Python", "a.py", 'import jwt\nS: str = "KEY"\njwt.encode({}, S)', 2],
    [
      "Python, con nombre",
      "a.py",
      'import jwt\nS = "KEY"\njwt.encode({}, key=S.encode("utf-8"))',
      2,
    ],
    [
      "Java",
      "A.java",
      `${JAVA}class A {\n static final String S = "KEY";\n Object f() { return Algorithm.HMAC256(A.S); } }`,
      3,
    ],
    [
      "Java con jjwt",
      "A.java",
      'import io.jsonwebtoken.security.Keys;\nclass A { String s = "KEY";\n Object f() { return Keys.hmacShaKeyFor(s.getBytes(UTF_8)); } }',
      2,
    ],
    [
      "Kotlin",
      "A.kt",
      `${JAVA}class A {\n  companion object {\n    const val S = "KEY"\n  }\n  fun f() = Algorithm.HMAC256(S)\n}\n`,
      4,
    ],
    [
      "C#",
      "A.cs",
      'class A {\n const string S = "KEY";\n object F() { return new SymmetricSecurityKey(Encoding.UTF8.GetBytes(S)); } }',
      2,
    ],
    [
      "PHP",
      "a.php",
      `${PHP}class A { const S = "KEY";\n function f() { JWT::encode([], self::S, "HS256"); } }`,
      3,
    ],
    [
      "PHP, con define",
      "a.php",
      `${PHP}define("S", "KEY");\nJWT::decode($t, new Key(S, "HS256"));`,
      3,
    ],
    ["Ruby", "a.rb", 'S = "KEY".freeze\nJWT.encode({}, S, "HS256")', 1],
    [
      "Rust",
      "main.rs",
      'const S: &str = "KEY";\nfn f() { jsonwebtoken::EncodingKey::from_secret(S.as_bytes()); }',
      1,
    ],
  ])("%s", async (_name, file, code, line) => {
    expect(await keys(file, code)).toEqual([`${JWT}:${line} error`]);
  });

  it("avisa una vez de una clave usada en varios sitios", async () => {
    const code = `${JS}const S = "KEY";\njwt.sign({}, S);\njwt.verify(t, S);`;
    expect(await keys("a.js", code)).toEqual([`${JWT}:2 error`]);
  });
});

describe("claves de reserva", () => {
  it.each([
    ["JavaScript", "a.js", `${JS}jwt.sign({}, process.env.S || "KEY");`, 2],
    ["TypeScript", "a.ts", `${JS}const S = process.env.S ?? "KEY";\njwt.sign({}, S);`, 2],
    ["Python", "a.py", 'import jwt, os\nS = os.getenv("S", "KEY")\njwt.encode({}, S)', 2],
    ["Python con or", "a.py", 'import jwt, os\njwt.encode({}, os.environ.get("S") or "KEY")', 2],
    ["Go", "a.go", `${GO}var k = getEnv("S", "KEY")\nfunc f() { t.SignedString([]byte(k)) }`, 3],
    [
      "Java",
      "A.java",
      `${JAVA}class A { Object f() {\n return Algorithm.HMAC256(System.getenv().getOrDefault("S", "KEY")); } }`,
      3,
    ],
    [
      "Kotlin",
      "A.kt",
      `${JAVA}val s = System.getenv("S") ?: "KEY"\nval a = Algorithm.HMAC256(s)\n`,
      2,
    ],
    [
      "C#",
      "A.cs",
      'class A { object F() {\n return new SymmetricSecurityKey(Encoding.UTF8.GetBytes(config["S"] ?? "KEY")); } }',
      2,
    ],
    ["PHP", "a.php", `${PHP}JWT::encode([], getenv("S") ?: "KEY", "HS256");`, 3],
    ["Ruby", "a.rb", 'JWT.encode({}, ENV.fetch("S", "KEY"), "HS256")', 1],
    ["Ruby con bloque", "a.rb", 'JWT.encode({}, ENV.fetch("S") { "KEY" }, "HS256")', 1],
    [
      "Rust",
      "main.rs",
      'fn f() { let s = std::env::var("S").unwrap_or_else(|_| "KEY".to_string());\n EncodingKey::from_secret(s.as_ref()); }',
      1,
    ],
  ])("%s", async (_name, file, code, line) => {
    expect(await keys(file, code)).toEqual([`${FALLBACK}:${line} warn`]);
  });
});

describe("claves de sesión", () => {
  it.each([
    ["Django", "shop/settings.py", 'SECRET_KEY = "KEY"', 1],
    [
      "Django, de reserva",
      "shop/settings/base.py",
      'SECRET_KEY = config("SECRET_KEY", default="KEY")',
      1,
    ],
    ["Django, en otro archivo", "shop/conf.py", 'INSTALLED_APPS = []\nSECRET_KEY = "KEY"', 2],
    ["Flask", "a.py", 'from flask import Flask\napp = Flask(__name__)\napp.secret_key = "KEY"', 3],
    ["Flask, en config", "a.py", 'app.config["SECRET_KEY"] = "KEY"', 1],
    [
      "Flask, en una clase",
      "a.py",
      'class Config:\n    SECRET_KEY = os.environ.get("S") or "KEY"',
      2,
    ],
    ["Flask, con from_mapping", "a.py", 'app.config.from_mapping(SECRET_KEY="KEY")', 1],
    [
      "Express",
      "a.js",
      'import session from "express-session";\napp.use(session({ secret: "KEY" }));',
      2,
    ],
    [
      "Express, en constantes",
      "a.js",
      'const session = require("express-session");\nconst secret = "KEY";\nconst options = { secret };\napp.use(session(options));',
      2,
    ],
    [
      "Express, varias",
      "a.js",
      'import session from "express-session";\napp.use(session({ secret: [process.env.S, "KEY"] }));',
      2,
    ],
  ])("%s", async (_name, file, code, line) => {
    expect(await keys(file, code)).toEqual([`${SESSION}:${line} warn`]);
  });

  it("si también firma los pases, basta el aviso más grave", async () => {
    const code = 'import jwt\nSECRET_KEY = "KEY"\njwt.encode({}, SECRET_KEY)';
    expect(await keys("config.py", code)).toEqual([`${JWT}:2 error`]);
  });

  it("en una configuración de desarrollo solo queda anotada", async () => {
    expect(await keys("shop/settings/dev.py", 'SECRET_KEY = "KEY"')).toEqual([
      "development-secret:1 info",
    ]);
    await repo?.cleanup();
    const code = 'class DevelopmentConfig:\n    SECRET_KEY = "KEY"';
    expect(await keys("a.py", code)).toEqual(["development-secret:2 info"]);
  });
});

describe("no avisa", () => {
  it.each([
    // Variables de entorno.
    ["JavaScript, del entorno", "a.js", `${JS}const S = process.env.S;\njwt.sign({}, S);`],
    ["JavaScript, reserva vacía", "a.js", `${JS}jwt.sign({}, process.env.S || "");`],
    [
      "Go, del entorno",
      "a.go",
      `${GO}var k = os.Getenv("S")\nfunc f() { t.SignedString([]byte(k)) }`,
    ],
    [
      "Python, del entorno",
      "a.py",
      'import jwt, os\nS = os.environ["S"]\njwt.encode({}, S.encode("utf-8"))',
    ],
    ["Django, del entorno", "settings.py", 'SECRET_KEY = os.environ.get("SECRET_KEY")'],
    ["Django, vacía", "settings.py", 'SECRET_KEY = ""'],
    [
      "Express, del entorno",
      "a.js",
      'import session from "express-session";\nsession({ secret: process.env.S });',
    ],
    [
      "Java, del entorno",
      "A.java",
      `${JAVA}class A { Object f() { return Algorithm.HMAC256(System.getenv("S")); } }`,
    ],
    ["Kotlin, del entorno", "A.kt", `${JAVA}val a = Algorithm.HMAC256(System.getenv("S"))\n`],
    [
      "C#, de la configuración",
      "A.cs",
      'class A { object F() { return new SymmetricSecurityKey(Encoding.UTF8.GetBytes(config["Jwt:Key"])); } }',
    ],
    ["PHP, del entorno", "a.php", `${PHP}JWT::encode([], getenv("S"), "HS256");`],
    ["Ruby, del entorno", "a.rb", 'JWT.encode({}, ENV.fetch("S"), "HS256")'],
    [
      "Rust, del entorno",
      "main.rs",
      'fn f() { EncodingKey::from_secret(std::env::var("S").unwrap().as_bytes()); }',
    ],
    // Ejemplos y pruebas.
    ["carpeta de ejemplos", "examples/a.js", `${JS}jwt.sign({}, "KEY");`],
    ["archivo de ejemplo", "config.example.js", `${JS}jwt.sign({}, "KEY");`],
    ["prueba de Go", "main_test.go", `${GO}func f() { t.SignedString([]byte("KEY")) }`],
    ["ayudas de prueba", "test_helpers.go", `${GO}func f() { t.SignedString([]byte("KEY")) }`],
    ["carpeta de pruebas", "tests/a.py", 'import jwt\njwt.encode({}, "KEY")'],
    ["ajustes de prueba", "shop/settings/test.py", 'SECRET_KEY = "KEY"'],
    ["clase de prueba", "a.py", 'class TestingConfig:\n    SECRET_KEY = "KEY"'],
    [
      "pruebas dentro de un archivo de Rust",
      "lib.rs",
      '#[cfg(test)]\nmod tests { fn f() { EncodingKey::from_secret("KEY".as_ref()); } }',
    ],
    // Lo que no está claro.
    ["cambia en otro punto", "a.js", `${JS}let S = "KEY";\nS = load();\njwt.sign({}, S);`],
    ["se le suma algo", "a.js", `${JS}let S = "KEY";\nS += load();\njwt.sign({}, S);`],
    [
      "un parámetro con el mismo nombre",
      "a.js",
      `${JS}const S = "KEY";\nconst f = (S) => jwt.sign({}, S);`,
    ],
    [
      "un campo que cambia",
      "a.js",
      `${JS}const c = { s: "KEY" };\nc.s = load();\njwt.sign({}, c.s);`,
    ],
    ["una constante que se llama a sí misma", "a.js", `${JS}let S = S;\njwt.sign({}, S);`],
    [
      "otra función con ese nombre",
      "a.go",
      'package main\nfunc f(t *other.Token) (any, error) { return "KEY", nil }',
    ],
    ["SECRET_KEY fuera de unos ajustes", "a.py", 'SECRET_KEY = "KEY"'],
    ["secret_key sin Flask", "a.py", 's3.secret_key = "KEY"'],
    [
      "una clave pública",
      "a.js",
      `${JS}const P = "-----BEGIN PUBLIC KEY-----abc";\njwt.verify(t, P);`,
    ],
  ])("%s", async (_name, file, code) => {
    expect(await keys(file, code)).toEqual([]);
  });
});
