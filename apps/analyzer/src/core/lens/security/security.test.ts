import { validateGraph, type Finding, type Graph } from "@infra-map/graph-schema";
import { afterEach, describe, expect, it } from "vitest";
import { FAKE_SECRET, makeRepo, type TempRepo } from "../../../test/fixtures.ts";
import { analyze } from "../../analyze.ts";
import type { CodeLimits } from "../../limits.ts";
import { createSecurityLens, MAX_SECRETS_PER_FILE } from "./security.ts";

let repo: TempRepo | undefined;
afterEach(async () => {
  await repo?.cleanup();
  repo = undefined;
});

const now = () => new Date("2026-12-15T12:00:00Z");

/** Une las partes en tiempo de ejecución: así gitleaks no ve un secreto en el código fuente. */
const fake = (...parts: string[]) => parts.join("");

const AWS_KEY = fake("AKIA", "ABCDEFGHIJKLMNOP");
const STRIPE_TEST = fake("sk", "_test_", "abcdefghij0123");
const DB_URL = fake("postgres://", "app:clave-larga", "@db:5432/app");

async function run(files: Record<string, string>, limits: Partial<CodeLimits> = {}) {
  repo = await makeRepo(files);
  const lenses = [createSecurityLens({ limits })];
  const result = await analyze(repo.root, { now, name: "demo", lenses });
  expect(validateGraph(result.graph).ok).toBe(true);
  return result;
}

function security(graph: Graph): Finding[] {
  return graph.findings.filter((f) => f.lens === "security");
}

/** `regla@ruta:línea severidad` de cada hallazgo, ordenados. */
function summary(graph: Graph): string[] {
  return security(graph)
    .map((f) => {
      const where = f.location ? `@${f.location.path}:${f.location.line ?? ""}` : "";
      return `${f.ruleId ?? ""}${where} ${f.severity}`;
    })
    .toSorted();
}

const GO_API = {
  "api/go.mod": [
    "module example.com/api",
    "",
    "go 1.23",
    "",
    "require (",
    "\tgithub.com/gin-gonic/gin v1.10.0",
    "\tgithub.com/go-resty/resty/v2 v2.16.0",
    "\tgithub.com/golang-jwt/jwt/v5 v5.2.1",
    ")",
    "",
  ].join("\n"),
};
const WEB = { "web/package.json": '{"name":"web","dependencies":{"react":"19.0.0"}}' };
const API = { "api/pyproject.toml": '[project]\nname = "api"\ndependencies = ["fastapi"]\n' };

describe("lente de seguridad (tarea 5.3, ADR-029)", () => {
  it("JS/TS: tokens en el navegador, cookies, JWT y TLS", async () => {
    const { graph } = await run({
      ...WEB,
      "web/src/auth.ts": [
        'import jwt from "jsonwebtoken";',
        'import { verify as check } from "jsonwebtoken";',
        'localStorage.setItem("accessToken", t);',
        'window.sessionStorage.setItem("jwt", t);',
        "document.cookie = `session_id=${t}; path=/`;",
        'jwt.sign(payload, "clave-de-desarrollo");',
        'check(token, "otra-clave", { algorithms: ["HS256", "none"] });',
        'res.cookie("refresh_token", t);',
        'res.cookie("sid", t, { httpOnly: true, secure: false });',
        "const agent = new https.Agent({ rejectUnauthorized: false });",
        'process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";',
        "",
      ].join("\n"),
      "web/src/legacy.js": 'const jwt = require("jsonwebtoken");\njwt.verify(t, "x");\n',
    });
    expect(summary(graph)).toEqual([
      "security/cookie-without-httponly@web/src/auth.ts:8 warn",
      "security/cookie-without-secure@web/src/auth.ts:9 warn",
      "security/jwt-hardcoded-secret@web/src/auth.ts:6 error",
      "security/jwt-hardcoded-secret@web/src/auth.ts:7 error",
      "security/jwt-hardcoded-secret@web/src/legacy.js:2 error",
      "security/jwt-none-algorithm@web/src/auth.ts:7 error",
      "security/tls-verification-disabled@web/src/auth.ts:10 warn",
      "security/tls-verification-disabled@web/src/auth.ts:11 warn",
      "security/token-cookie-from-js@web/src/auth.ts:5 warn",
      "security/token-in-web-storage@web/src/auth.ts:3 warn",
      "security/token-in-web-storage@web/src/auth.ts:4 warn",
    ]);
    expect(security(graph).every((f) => f.nodeId === "app:web")).toBe(true);
  });

  it("JS/TS: no marca lo que no es un token ni lo que no se puede saber", async () => {
    const { graph } = await run({
      ...WEB,
      "web/src/ok.ts": [
        'import jwt from "jsonwebtoken";',
        'import { sign } from "./local-jwt";',
        'localStorage.setItem("theme", "dark");',
        'localStorage.setItem("author", name);',
        "localStorage.setItem(key, value);",
        "jwt.sign(payload, process.env.JWT_SECRET);",
        'sign(payload, "no-es-jsonwebtoken");',
        'res.cookie("token", t, { httpOnly: true });',
        'res.cookie("token", t, options);',
        'res.cookie("token", t, { ...defaults });',
        'res.cookie("lang", "es");',
        'document.cookie = "lang=es";',
        "const tls = { rejectUnauthorized: true };",
        '// localStorage.setItem("token", t);',
        "const doc = 'jwt.sign(payload, \"secreto\")';",
        "",
      ].join("\n"),
      // Sin importar `jsonwebtoken`, `jwt` no es ese módulo.
      "web/src/other.js": 'jwt.sign(payload, "x");\n',
    });
    expect(summary(graph)).toEqual([]);
  });

  it("Python: JWT, TLS y cookies de Django", async () => {
    const { graph } = await run({
      ...API,
      "api/app/auth.py": [
        "import jwt",
        "import requests",
        "from jose import jwt as jose_jwt",
        "import httpx",
        'jwt.decode(token, "clave", algorithms=["HS256"])',
        'jwt.decode(token, options={"verify_signature": False})',
        "jwt.decode(token, verify=False)",
        'jose_jwt.decode(token, key, algorithms=["none"])',
        'requests.get("https://x.io", verify=False)',
        "client = httpx.Client(verify=False)",
        "",
      ].join("\n"),
      "api/app/settings.py": [
        "SESSION_COOKIE_SECURE = False",
        "SESSION_COOKIE_HTTPONLY = True",
        "CSRF_COOKIE_SECURE = False",
        "def dev():",
        "    SESSION_COOKIE_HTTPONLY = False",
        "",
      ].join("\n"),
    });
    expect(summary(graph)).toEqual([
      "security/django-insecure-cookie@api/app/settings.py:1 warn",
      "security/django-insecure-cookie@api/app/settings.py:3 warn",
      "security/jwt-hardcoded-secret@api/app/auth.py:5 error",
      "security/jwt-none-algorithm@api/app/auth.py:8 error",
      "security/jwt-verification-disabled@api/app/auth.py:6 error",
      "security/jwt-verification-disabled@api/app/auth.py:7 error",
      "security/tls-verification-disabled@api/app/auth.py:10 warn",
      "security/tls-verification-disabled@api/app/auth.py:9 warn",
    ]);
    const messages = security(graph).map((f) => f.message);
    expect(messages).toContain("Cookie de Django sin protección: SESSION_COOKIE_SECURE = False");
  });

  it("Python: sin import, una llamada no es del módulo que se sigue", async () => {
    const { graph } = await run({
      ...API,
      "api/app/x.py": 'requests.get("https://x.io", verify=False)\njwt.decode(t, "k")\n',
    });
    expect(summary(graph)).toEqual([]);
  });

  it("secretos en el código y la configuración: tipo, archivo y línea, nunca el valor", async () => {
    const { graph, warnings } = await run({
      ...WEB,
      "web/src/config.ts": `export const KEY = "${AWS_KEY}";\n`,
      "web/config/app.yaml": `github:\n  token: ${FAKE_SECRET}\n`,
      "web/.env.example": `STRIPE_KEY=${STRIPE_TEST}\n`,
      ".env": `DATABASE_URL=${DB_URL}\nAWS_KEY=${AWS_KEY}\n`,
      "docker-compose.yml": `services:\n  api:\n    environment:\n      DB: ${DB_URL}\n`,
      ".github/workflows/ci.yml": `env:\n  TOKEN: ${FAKE_SECRET}\n`,
      "scripts/deploy.py": `KEY = "${AWS_KEY}"\n`,
    });
    expect(summary(graph)).toEqual([
      "security/env-file@.env: warn",
      "security/secret-aws-access-key@.env:2 warn",
      "security/secret-aws-access-key@scripts/deploy.py:1 error",
      "security/secret-aws-access-key@web/src/config.ts:1 error",
      "security/secret-github-token@.github/workflows/ci.yml:2 error",
      "security/secret-github-token@web/config/app.yaml:2 error",
      "security/secret-stripe-test-key@web/.env.example:1 info",
      "security/secret-url-credentials@.env:1 warn",
      "security/secret-url-credentials@docker-compose.yml:4 info",
    ]);
    // Fuera de todo contenedor, el dueño es el sistema.
    const owners = Object.fromEntries(security(graph).map((f) => [f.location?.path, f.nodeId]));
    expect(owners).toMatchObject({
      ".env": "system",
      "scripts/deploy.py": "system",
      "web/src/config.ts": "app:web",
    });
    expect(security(graph).map((f) => f.message)).toContain("Posible secreto: token de GitHub");
    const serialized = JSON.stringify({ graph, warnings });
    for (const secret of [AWS_KEY, FAKE_SECRET, STRIPE_TEST, DB_URL, "clave-larga"]) {
      expect(serialized).not.toContain(secret);
    }
  });

  it("ruido (ADR-041): ejemplos, compose, workflows y relleno bajan a info; un proveedor no", async () => {
    const placeholder = fake("postgres://", "postgres:postgres", "@localhost:5432/app");
    const fromVar = fake("postgres://", "app:${DB_PASSWORD}", "@db/app");
    const { graph } = await run({
      ...WEB,
      "web/config.sample.yaml": `db: ${DB_URL}\nkey: ${AWS_KEY}\n`,
      "compose.test.yml": `services:\n  db:\n    environment:\n      URL: ${DB_URL}\n`,
      ".github/workflows/test.yml": `env:\n  DB: ${DB_URL}\n`,
      "web/settings.json": `{"a": "${placeholder}", "b": "${fromVar}"}\n`,
      "web/src/config.ts": `const url = process.env.DB ?? "${DB_URL}";\n`,
    });
    expect(summary(graph)).toEqual([
      "security/secret-aws-access-key@web/config.sample.yaml:2 error",
      "security/secret-url-credentials@.github/workflows/test.yml:2 info",
      "security/secret-url-credentials@compose.test.yml:4 info",
      "security/secret-url-credentials@web/config.sample.yaml:1 info",
      "security/secret-url-credentials@web/settings.json:1 info",
      "security/secret-url-credentials@web/src/config.ts:1 warn",
    ]);
    const messages = security(graph).map((f) => f.message);
    expect(messages).toContain("Credencial de relleno: URL con usuario y contraseña");
    expect(messages).toContain(
      "Credencial de ejemplo o de desarrollo (workflow): URL con usuario y contraseña",
    );
    expect(messages).toContain("Posible secreto en el código: URL con usuario y contraseña");
  });

  it("ruido (ADR-048): lo que no puede ser un secreto baja a info, también en un .env", async () => {
    const local = fake("postgres://", "app:Kd03mZq7", "@localhost:5432/app");
    const cssClass = fake("sk", "-loading-indicator-container");
    const { graph } = await run({
      ...WEB,
      ".env": `A=${local}\nB=${DB_URL}\n`,
      "web/src/config.ts": `// ${local}\n// ${DB_URL}\nconst css = "${cssClass}";\n`,
    });
    expect(summary(graph)).toEqual([
      "security/env-file@.env: warn",
      "security/secret-sk-api-key@web/src/config.ts:3 info",
      "security/secret-url-credentials@.env:1 info",
      "security/secret-url-credentials@.env:2 warn",
      "security/secret-url-credentials@web/src/config.ts:1 info",
      "security/secret-url-credentials@web/src/config.ts:2 warn",
    ]);
  });

  it("un .env que git ignora no se abre: queda un hallazgo info (ADR-041, R5)", async () => {
    const { graph } = await run({
      ...WEB,
      ".gitignore": "# local\n.env\n",
      ".env": `AWS_KEY=${AWS_KEY}\n`,
      "web/.gitignore": ".env.*\n!.env.production\n",
      "web/.env.local": `AWS_KEY=${AWS_KEY}\n`,
      "web/.env.production": `AWS_KEY=${AWS_KEY}\n`,
    });
    expect(summary(graph)).toEqual([
      "security/env-file-ignored@.env: info",
      "security/env-file-ignored@web/.env.local: info",
      "security/env-file@web/.env.production: warn",
      "security/secret-aws-access-key@web/.env.production:1 warn",
    ]);
  });

  it("no lee pruebas, carpetas ocultas, lockfiles ni archivos minificados", async () => {
    const { graph } = await run({
      ...WEB,
      "web/src/app.test.ts": `const k = "${AWS_KEY}";\n`,
      "web/tests/data.json": `{"k": "${AWS_KEY}"}\n`,
      "web/fixtures/repo.yaml": `k: ${AWS_KEY}\n`,
      ".semgrep/rules.yaml": `k: ${AWS_KEY}\n`,
      "pnpm-lock.yaml": `k: ${AWS_KEY}\n`,
      "web/data.json": `{"k": "${AWS_KEY}", "pad": "${"x".repeat(1200)}"}\n`,
      "README.md": `${AWS_KEY}\n`,
    });
    expect(summary(graph)).toEqual([]);
  });

  it("librerías de autenticación: catálogo y lista propia, por contenedor", async () => {
    const { graph } = await run({
      "web/package.json": JSON.stringify({
        name: "web",
        dependencies: { auth0: "4.0.0", passport: "0.7.0", jsonwebtoken: "9.0.0" },
        devDependencies: { bcrypt: "5.0.0" },
      }),
      "api/pyproject.toml": '[project]\nname = "api"\ndependencies = ["PyJWT>=2", "Flask_Login"]\n',
    });
    const auth = security(graph).map((f) => `${f.nodeId} ${f.severity} ${f.message}`);
    expect(auth.toSorted()).toEqual([
      "app:api ok Autenticación: Flask-Login",
      "app:api ok Autenticación: PyJWT",
      "app:web ok Autenticación: Auth0",
      "app:web ok Autenticación: Passport",
      "app:web ok Autenticación: jsonwebtoken (JWT)",
    ]);
  });

  it("límites: secretos por archivo y hallazgos por nodo", async () => {
    const many = Array.from({ length: MAX_SECRETS_PER_FILE + 5 }, () => `k: ${AWS_KEY}`);
    const { graph, warnings, truncated } = await run({
      ...WEB,
      "web/a.yaml": `${many.join("\n")}\n`,
      "web/b.yaml": `k: ${AWS_KEY}\nk: ${AWS_KEY}\nk: ${AWS_KEY}\n`,
    });
    expect(security(graph).filter((f) => f.location?.path === "web/a.yaml")).toHaveLength(
      MAX_SECRETS_PER_FILE,
    );
    expect(warnings.map((w) => w.code)).toContain("code-limit");
    expect(truncated).toBe(true);

    const limited = await run(
      { ...WEB, "web/b.yaml": `k: ${AWS_KEY}\nk: ${AWS_KEY}\nk: ${AWS_KEY}\n` },
      { maxFindingsPerNode: 2 },
    );
    expect(security(limited.graph)).toHaveLength(2);
    expect(limited.truncated).toBe(true);
  });

  it("es determinista", async () => {
    const files = {
      ...WEB,
      "web/src/a.ts": 'localStorage.setItem("token", t);\n',
      "web/b.yaml": `k: ${AWS_KEY}\n`,
    };
    const first = await run(files);
    await repo?.cleanup();
    const second = await run(files);
    expect(JSON.stringify(second.graph)).toBe(JSON.stringify(first.graph));
  });

  it("Go: TLS sin verificar y librerías de auth del go.mod (ADR-039)", async () => {
    const { graph } = await run({
      ...GO_API,
      "api/tls.go": [
        "package main",
        "",
        'import "crypto/tls"',
        "",
        "var insecure = &tls.Config{InsecureSkipVerify: true}",
        "var safe = &tls.Config{InsecureSkipVerify: false}",
        "",
      ].join("\n"),
    });
    expect(summary(graph)).toEqual([
      "security/auth-library ok",
      "security/tls-verification-disabled@api/tls.go:5 warn",
    ]);
    expect(security(graph).find((f) => f.ruleId === "security/auth-library")?.message).toContain(
      "golang-jwt",
    );
  });

  it("Java: clave de JWT escrita en el código con java-jwt (ADR-046)", async () => {
    const { graph } = await run({
      "api/pom.xml":
        "<project><groupId>com.example</groupId><artifactId>api</artifactId><dependencies>" +
        "<dependency><groupId>com.auth0</groupId><artifactId>java-jwt</artifactId></dependency>" +
        "</dependencies></project>\n",
      "api/src/main/java/com/example/Auth.java": [
        "package com.example;",
        "import com.auth0.jwt.algorithms.Algorithm;",
        "class Auth {",
        '  Algorithm a = Algorithm.HMAC256("super-secret");',
        '  Algorithm b = Algorithm.HMAC256(System.getenv("JWT_SECRET"));',
        "}",
        "",
      ].join("\n"),
      // Sin el import, `Algorithm` es otra clase.
      "api/src/main/java/com/example/Other.java":
        'class Other { Object a = Algorithm.HMAC256("x"); }\n',
    });
    expect(summary(graph)).toEqual([
      "security/auth-library ok",
      "security/jwt-hardcoded-secret@api/src/main/java/com/example/Auth.java:4 error",
    ]);
  });

  it("C#: clave de JWT en SymmetricSecurityKey y TLS sin verificar (ADR-046)", async () => {
    const { graph } = await run({
      "api/Api.csproj":
        '<Project Sdk="Microsoft.NET.Sdk.Web"><PropertyGroup><TargetFramework>net8.0</TargetFramework>' +
        '</PropertyGroup><ItemGroup><PackageReference Include="RestSharp" Version="112.0.0" />' +
        "</ItemGroup></Project>\n",
      "api/Auth.cs": [
        "public static class Auth",
        "{",
        '    static readonly SymmetricSecurityKey Key = new(Encoding.UTF8.GetBytes("x"));',
        '    static readonly SymmetricSecurityKey Hard = new SymmetricSecurityKey(Encoding.UTF8.GetBytes("super-secret"));',
        '    static readonly SymmetricSecurityKey Safe = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(config["Jwt:Key"]));',
        "    static HttpClientHandler Handler() => new HttpClientHandler",
        "    {",
        "        ServerCertificateCustomValidationCallback = (m, c, ch, e) => true,",
        "    };",
        "    static void Legacy()",
        "    {",
        "        ServicePointManager.ServerCertificateValidationCallback = (s, c, ch, e) => false;",
        "        handler.ServerCertificateCustomValidationCallback = HttpClientHandler.DangerousAcceptAnyServerCertificateValidator;",
        "    }",
        "}",
        "",
      ].join("\n"),
    });
    expect(summary(graph)).toEqual([
      "security/jwt-hardcoded-secret@api/Auth.cs:4 error",
      "security/tls-verification-disabled@api/Auth.cs:13 warn",
      "security/tls-verification-disabled@api/Auth.cs:8 warn",
    ]);
  });

  it("PHP: clave de JWT en el código y TLS sin verificar en cURL y Guzzle (ADR-046)", async () => {
    const { graph } = await run({
      "api/composer.json":
        '{"name":"acme/api","require":{"guzzlehttp/guzzle":"^7.9","firebase/php-jwt":"^6.10"}}\n',
      "api/src/Auth.php": [
        "<?php",
        "use Firebase\\JWT\\JWT;",
        "$a = JWT::encode($payload, 'super-secret', 'HS256');",
        "$b = JWT::encode($payload, getenv('JWT_SECRET'), 'HS256');",
        "curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, false);",
        "curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, true);",
        "$c = new GuzzleHttp\\Client(['verify' => false]);",
        "",
      ].join("\n"),
    });
    expect(summary(graph)).toEqual([
      "security/auth-library ok",
      "security/jwt-hardcoded-secret@api/src/Auth.php:3 error",
      "security/tls-verification-disabled@api/src/Auth.php:5 warn",
      "security/tls-verification-disabled@api/src/Auth.php:7 warn",
    ]);
  });

  it("Ruby: JWT con clave escrita o sin verificar y TLS sin verificar (ADR-046)", async () => {
    const { graph } = await run({
      "api/Gemfile": 'source "https://rubygems.org"\ngem "rails"\ngem "jwt"\ngem "faraday"\n',
      "api/app/auth.rb": [
        'TOKEN = JWT.encode(payload, "super-secret", "HS256")',
        'SAFE = JWT.encode(payload, ENV["JWT_SECRET"], "HS256")',
        "RAW = JWT.decode(token, nil, false)",
        "http.verify_mode = OpenSSL::SSL::VERIFY_NONE",
        'conn = Faraday.new(url: "https://x.example", ssl: { verify: false })',
        "",
      ].join("\n"),
    });
    expect(summary(graph)).toEqual([
      "security/auth-library ok",
      "security/jwt-hardcoded-secret@api/app/auth.rb:1 error",
      "security/jwt-verification-disabled@api/app/auth.rb:3 error",
      "security/tls-verification-disabled@api/app/auth.rb:4 warn",
      "security/tls-verification-disabled@api/app/auth.rb:5 warn",
    ]);
  });

  it("Rust: clave de jsonwebtoken escrita en el código y reqwest sin verificar TLS (ADR-046)", async () => {
    const { graph } = await run({
      "api/Cargo.toml":
        '[package]\nname = "api"\nversion = "0.1.0"\n\n[dependencies]\nreqwest = "0.12"\njsonwebtoken = "9"\n',
      "api/src/auth.rs": [
        'let a = EncodingKey::from_secret(b"super-secret");',
        'let b = DecodingKey::from_secret("super-secret".as_bytes());',
        "let c = EncodingKey::from_secret(secret.as_bytes());",
        "let d = reqwest::Client::builder().danger_accept_invalid_certs(true).build();",
        "let e = reqwest::Client::builder().danger_accept_invalid_hostnames(false).build();",
        "",
      ].join("\n"),
    });
    expect(summary(graph)).toEqual([
      "security/auth-library ok",
      "security/jwt-hardcoded-secret@api/src/auth.rs:1 error",
      "security/jwt-hardcoded-secret@api/src/auth.rs:2 error",
      "security/tls-verification-disabled@api/src/auth.rs:4 warn",
    ]);
  });

  it("Kotlin: clave de JWT escrita en el código con java-jwt (ADR-046)", async () => {
    const { graph } = await run({
      "api/build.gradle.kts":
        'plugins { kotlin("jvm") }\ndependencies {\n  implementation("io.ktor:ktor-client-core:3.0.0")\n  implementation("com.auth0:java-jwt:4.4.0")\n}\n',
      "api/settings.gradle.kts": 'rootProject.name = "api"\n',
      "api/src/main/kotlin/Auth.kt": [
        "import com.auth0.jwt.algorithms.Algorithm",
        'val a = Algorithm.HMAC256("super-secret")',
        'val b = Algorithm.HMAC256(System.getenv("JWT_SECRET"))',
        'val c = Algorithm.HMAC256("secret-$suffix")',
        "",
      ].join("\n"),
    });
    expect(summary(graph)).toEqual([
      "security/auth-library ok",
      "security/jwt-hardcoded-secret@api/src/main/kotlin/Auth.kt:2 error",
    ]);
  });
});
