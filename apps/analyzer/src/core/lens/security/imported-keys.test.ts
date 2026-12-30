import { afterEach, describe, expect, it } from "vitest";
import { makeRepo, type TempRepo } from "../../../test/fixtures.ts";
import { analyze } from "../../analyze.ts";
import { createSecurityLens } from "./security.ts";

/** Se monta al vuelo: escrita entera, la marcaría la búsqueda de secretos del propio repo. */
const KEY = ["clave", "de", "prueba", "9f3b"].join("-");

let repo: TempRepo | undefined;
afterEach(async () => {
  await repo?.cleanup();
  repo = undefined;
});

const MANIFESTS = {
  js: { "package.json": '{"name":"app","dependencies":{"express":"^5.0.0"}}' },
  py: { "requirements.txt": "flask\n", "manage.py": "" },
  go: {
    "go.mod": "module acme.dev/shop\n\ngo 1.24\n",
    "main.go": "package main\nfunc main() {}\n",
  },
  java: {
    "pom.xml":
      "<project><groupId>com.shop</groupId><artifactId>api</artifactId><dependencies>" +
      "<dependency><groupId>io.jsonwebtoken</groupId><artifactId>jjwt</artifactId></dependency>" +
      "</dependencies></project>\n",
  },
};

type Files = Record<string, string>;

/** Avisos de claves: `regla archivo:línea severidad`. `"KEY"` y `<KEY>` se cambian por la clave. */
async function keys(language: keyof typeof MANIFESTS, files: Files): Promise<string[]> {
  const written = Object.entries(files).map(([name, text]) => [
    name,
    text.replaceAll('"KEY"', `"${KEY}"`).replaceAll("<KEY>", KEY),
  ]);
  repo = await makeRepo({ ...MANIFESTS[language], ...Object.fromEntries(written) });
  const { graph, warnings } = await analyze(repo.root, {
    name: "demo",
    lenses: [createSecurityLens()],
  });
  // Nunca se enseña la clave (ADR-009).
  expect(JSON.stringify([graph, warnings])).not.toContain(KEY);
  return graph.findings
    .filter((f) => /jwt-(?:hard|fall)|session-hard|development/.test(f.ruleId ?? ""))
    .map(
      (f) =>
        `${f.ruleId?.split("/")[1] ?? ""} ${f.location?.path ?? ""}:${f.location?.line ?? ""} ${f.severity}`,
    );
}

const fixed = (place: string) => [`jwt-hardcoded-secret ${place} error`];
const fallback = (place: string) => [`jwt-fallback-secret ${place} warn`];
const session = (place: string) => [`session-hardcoded-secret ${place} warn`];
const development = (place: string) => [`development-secret ${place} info`];

const SIGN = 'import jwt from "jsonwebtoken";\n';
const GO = 'package auth\nimport "github.com/golang-jwt/jwt/v5"\n';

describe("claves de otro archivo en JavaScript y TypeScript (ADR-067)", () => {
  it.each<[string, Files, string[]]>([
    [
      "una constante",
      {
        "src/a.ts": `${SIGN}import { SECRET } from "./keys";\njwt.sign({}, SECRET);`,
        "src/keys.ts": '\nexport const SECRET = "KEY";',
      },
      fixed("src/keys.ts:2"),
    ],
    [
      "dentro de un objeto",
      {
        "src/a.ts": `${SIGN}import config from "./config";\njwt.sign({}, config.jwt.secret);`,
        "src/config/index.ts":
          'const config = {\n  jwt: { secret: "KEY" },\n};\nexport default config;',
      },
      fixed("src/config/index.ts:2"),
    ],
    [
      "de reserva dentro de un objeto",
      {
        "src/a.ts": `${SIGN}import { config } from "./config.js";\njwt.sign({}, config.jwt.secret);`,
        "src/config.ts":
          'export const config = {\n  jwt: { secret: process.env.S || "KEY" },\n} as const;',
      },
      fallback("src/config.ts:2"),
    ],
    [
      "con require y module.exports",
      {
        "a.js":
          'const jwt = require("jsonwebtoken");\nconst c = require("./c");\njwt.sign({}, c.s);',
        "c.js": 'module.exports = {\n  s: "KEY" };',
      },
      fixed("c.js:2"),
    ],
    [
      "con require desarmado y exports.x",
      {
        "a.js":
          'const jwt = require("jsonwebtoken");\nconst { s: k } = require("./c");\njwt.sign({}, k);',
        "c.js": '\nexports.s = "KEY";',
      },
      fixed("c.js:2"),
    ],
    [
      "module.exports es la clave",
      {
        "a.js": 'const jwt = require("jsonwebtoken");\njwt.sign({}, require("./c"));',
        "c.js": 'module.exports = "KEY";',
      },
      fixed("c.js:1"),
    ],
    [
      "en un JSON",
      {
        "a.js":
          'const jwt = require("jsonwebtoken");\nconst c = require("./c.json");\njwt.sign({}, c.jwt.secret);',
        "c.json": '{\n  "jwt": {\n    "secret": "KEY" } }',
      },
      fixed("c.json:3"),
    ],
    [
      "por un archivo que reexporta",
      {
        "src/a.ts": `${SIGN}import * as c from "@/lib";\njwt.sign({}, c.TOKEN);`,
        "src/lib/index.ts": 'export * from "./other";\nexport { S as TOKEN } from "./keys";',
        "src/lib/other.ts": "export const X = 1;",
        "src/lib/keys.ts": 'const S = "KEY";\nexport { S };',
      },
      fixed("src/lib/keys.ts:1"),
    ],
    [
      "la clave de sesión de Express",
      {
        "a.js":
          'import session from "express-session";\nimport { S } from "./c.js";\nsession({ secret: S });',
        "c.js": 'export const S = "KEY";',
      },
      session("c.js:1"),
    ],
    [
      "un aviso aunque se use en dos archivos",
      {
        "a.js": `${SIGN}import { S } from "./c.js";\njwt.sign({}, S);`,
        "b.js": `${SIGN}import { S } from "./c.js";\njwt.verify(t, S);`,
        "c.js": 'export const S = "KEY";',
      },
      fixed("c.js:1"),
    ],
    [
      "de reserva en el archivo que la usa",
      {
        "a.js": `${SIGN}import c from "./c.js";\njwt.sign({}, c.s || "KEY");`,
        "c.js": "export default { s: process.env.S };",
      },
      fallback("a.js:3"),
    ],
    [
      "en una configuración de desarrollo",
      {
        "a.js": `${SIGN}import c from "./config.dev.js";\njwt.sign({}, c.s);`,
        "config.dev.js": 'export default { s: "KEY" };',
      },
      development("config.dev.js:1"),
    ],
  ])("%s", async (_name, files, expected) => {
    expect(await keys("js", files)).toEqual(expected);
  });
});

describe("claves de otro archivo en Python (ADR-067)", () => {
  it.each<[string, Files, string[]]>([
    [
      "una constante",
      {
        "app/a.py": "import jwt\nfrom .keys import SECRET as S\njwt.encode({}, S)",
        "app/keys.py": '\nSECRET = "KEY"',
      },
      fixed("app/keys.py:2"),
    ],
    [
      "un módulo del paquete",
      {
        "app/api/a.py": "import jwt\nfrom app import config\njwt.encode({}, config.SECRET)",
        "app/config.py": 'SECRET = "KEY"',
      },
      fixed("app/config.py:1"),
    ],
    [
      "un diccionario",
      {
        "app/a.py":
          'import jwt\nfrom app.config import CONFIG\njwt.encode({}, CONFIG["jwt"]["secret"])',
        "app/config.py": 'CONFIG = {\n  "jwt": {"secret": "KEY"},\n}',
      },
      fixed("app/config.py:2"),
    ],
    [
      "los ajustes de pydantic son una reserva",
      {
        "app/a.py": "import jwt\nfrom app.config import settings\njwt.encode({}, settings.SECRET)",
        "app/config.py":
          'class Settings(BaseSettings):\n    SECRET: str = "KEY"\n\nsettings = Settings()',
      },
      fallback("app/config.py:2"),
    ],
    [
      "una clase",
      {
        "app/a.py": "import jwt\nimport app.config\njwt.encode({}, app.config.Config.SECRET)",
        "app/config.py": 'class Config:\n    SECRET = "KEY"',
      },
      fixed("app/config.py:2"),
    ],
  ])("%s", async (_name, files, expected) => {
    expect(await keys("py", files)).toEqual(expected);
  });
});

describe("claves de otro archivo en Go (ADR-067)", () => {
  it.each<[string, Files, string[]]>([
    [
      "otro paquete",
      {
        "auth/a.go": `${GO}import "acme.dev/shop/config"\nfunc f() { t.SignedString([]byte(config.Secret)) }`,
        "config/config.go": 'package config\nconst Secret = "KEY"',
      },
      fixed("config/config.go:2"),
    ],
    [
      "otro archivo del mismo paquete",
      {
        "auth/a.go": `${GO}func f() { t.SignedString(secret) }`,
        "auth/b.go": 'package auth\nvar secret = []byte("KEY")',
      },
      fixed("auth/b.go:2"),
    ],
    [
      "una estructura",
      {
        "auth/a.go": `${GO}import c "acme.dev/shop/config"\nfunc f() { t.SignedString([]byte(c.Cfg.JWT.Secret)) }`,
        "config/config.go": 'package config\nvar Cfg = &Config{\n\tJWT: JWT{Secret: "KEY"},\n}',
      },
      fixed("config/config.go:3"),
    ],
  ])("%s", async (_name, files, expected) => {
    expect(await keys("go", files)).toEqual(expected);
  });
});

describe("claves de otro archivo: no avisa", () => {
  it.each<[string, keyof typeof MANIFESTS, Files]>([
    [
      "del entorno",
      "js",
      {
        "a.js": `${SIGN}import c from "./c.js";\njwt.sign({}, c.jwt.secret);`,
        "c.js": "export default { jwt: { secret: process.env.S } };",
      },
    ],
    [
      "un archivo de ejemplo",
      "js",
      {
        "a.js": `${SIGN}import c from "./c.example.js";\njwt.sign({}, c.s);`,
        "c.example.js": 'export default { s: "KEY" };',
      },
    ],
    [
      "una prueba que usa la clave",
      "js",
      {
        "a.test.js": `${SIGN}import { S } from "./c.js";\njwt.sign({}, S);`,
        "c.js": 'export const S = "KEY";',
      },
    ],
    [
      "un objeto que se amplía después",
      "js",
      {
        "a.js": `${SIGN}import c from "./c.js";\njwt.sign({}, c.s);`,
        "c.js": 'export default { s: "KEY", ...load() };',
      },
    ],
    [
      "un paquete instalado",
      "js",
      {
        "a.js": `${SIGN}import { S } from "keys";\njwt.sign({}, S);`,
        "keys.js": 'export const S = "KEY";',
      },
    ],
    [
      "dos archivos que se importan entre sí",
      "js",
      {
        "a.js": `${SIGN}export { S } from "./b.js";\nimport { S as K } from "./b.js";\njwt.sign({}, K);`,
        "b.js": 'export { S } from "./a.js";',
      },
    ],
    [
      "una ruta fuera del repo",
      "js",
      { "a.js": `${SIGN}import { S } from "../../../etc/c.js";\njwt.sign({}, S);` },
    ],
    [
      "Go, que cambia en otro archivo del paquete",
      "go",
      {
        "auth/a.go": `${GO}func f() { t.SignedString(secret) }`,
        "auth/b.go": 'package auth\nvar secret = []byte("KEY")',
        "auth/c.go": "package auth\nfunc init() { secret = load() }",
      },
    ],
    [
      "Go, un campo del receptor",
      "go",
      {
        "auth/a.go": `${GO}func (s *S) f() { t.SignedString(s.key) }`,
        "auth/b.go": 'package auth\nvar s = S{key: "KEY"}',
      },
    ],
    [
      "Python, del entorno",
      "py",
      {
        "app/a.py": "import jwt\nfrom app.config import SECRET\njwt.encode({}, SECRET)",
        "app/config.py": 'import os\nSECRET = os.environ["S"]',
      },
    ],
  ])("%s", async (_name, language, files) => {
    expect(await keys(language, files)).toEqual([]);
  });
});

describe("ajustes de Django que otro archivo reemplaza (ADR-067)", () => {
  const base = { "shop/settings/base.py": 'INSTALLED_APPS = []\nSECRET_KEY = "KEY"' };
  const star = "from .base import *\nimport os\n";

  it.each<[string, Files, string[]]>([
    [
      "producción la reemplaza siempre",
      { "shop/settings/production.py": `${star}SECRET_KEY = os.environ["K"]` },
      development("shop/settings/base.py:2"),
    ],
    [
      "también si lo hace en las dos ramas de un `if`",
      {
        "shop/settings/production.py": `${star}if "K" in os.environ:\n    SECRET_KEY = os.environ["K"]\nelse:\n    print("x")\n    SECRET_KEY = make()`,
        "shop/settings/dev.py": star,
      },
      development("shop/settings/base.py:2"),
    ],
    [
      "si solo la cambia a veces, avisa",
      {
        "shop/settings/production.py": `${star}if "K" in os.environ:\n    SECRET_KEY = os.environ["K"]`,
      },
      session("shop/settings/base.py:2"),
    ],
    [
      "si otra configuración no la cambia, avisa",
      {
        "shop/settings/production.py": `${star}SECRET_KEY = os.environ["K"]`,
        "shop/settings/staging.py": star,
      },
      session("shop/settings/base.py:2"),
    ],
    ["sin otra configuración, avisa", {}, session("shop/settings/base.py:2")],
  ])("%s", async (_name, files, expected) => {
    expect(await keys("py", { ...base, ...files })).toEqual(expected);
  });
});

const sign = (key: string, more = "") =>
  `import io.jsonwebtoken.*;\nclass Tokens {\n  ${more}\n  Object f() { return Jwts.builder().setSubject("a").signWith(SignatureAlgorithm.HS256, ${key}).compact(); }\n}`;

describe("Java y Spring (ADR-067)", () => {
  const JAVA = "src/main/java/com/shop/Tokens.java";
  const RESOURCES = "src/main/resources";

  it.each<[string, Files, string[]]>([
    ["jjwt antiguo, con texto", { [JAVA]: sign('"KEY"') }, fixed(`${JAVA}:4`)],
    [
      "jjwt antiguo, con una constante",
      { [JAVA]: sign("S.getBytes()", 'static final String S = "KEY";') },
      fixed(`${JAVA}:3`),
    ],
    [
      "jjwt antiguo, al comprobar",
      {
        [JAVA]:
          'import io.jsonwebtoken.Jwts;\nclass T { Object f() { return Jwts.parser().setSigningKey("KEY").parseClaimsJws(t); } }',
      },
      fixed(`${JAVA}:2`),
    ],
    ["jjwt antiguo, del entorno", { [JAVA]: sign('System.getenv("S")') }, []],
    [
      "jjwt antiguo, de la configuración",
      { [JAVA]: sign("secret", '@Value("${jwt.secret}") private String secret;') },
      [],
    ],
    [
      "otra librería con el mismo método",
      { [JAVA]: 'class T { void f() { x.setSigningKey("KEY"); } }' },
      [],
    ],
    [
      "application.properties",
      { [`${RESOURCES}/application.properties`]: "a=b\napp.jwtSecret = <KEY>\njwt.expiration=1" },
      fixed(`${RESOURCES}/application.properties:2`),
    ],
    [
      "application.yml",
      { [`${RESOURCES}/application.yml`]: "app:\n  jwt:\n    secret-key: <KEY>\n    issuer: x\n" },
      fixed(`${RESOURCES}/application.yml:3`),
    ],
    [
      "de reserva",
      { [`${RESOURCES}/application.yml`]: "jwt:\n  secret: ${JWT_SECRET:<KEY>}\n" },
      fallback(`${RESOURCES}/application.yml:2`),
    ],
    [
      "de una variable",
      {
        [`${RESOURCES}/application.yml`]: "jwt:\n  secret: ${JWT_SECRET}\n",
        [`${RESOURCES}/application.properties`]:
          "jwt.secret=${JWT_SECRET}\njwt.signing-key=${A:${B:}}\njwt.key=ENC(abc)\njwt.public-key=<KEY>",
      },
      [],
    ],
    [
      "en el perfil de desarrollo y en el de pruebas",
      {
        [`${RESOURCES}/application-dev.yml`]: "jwt:\n  secret: <KEY>\n",
        [`${RESOURCES}/application-test.yml`]: "jwt:\n  secret: <KEY>\n",
        "src/test/resources/application.yml": "jwt:\n  secret: <KEY>\n",
      },
      development(`${RESOURCES}/application-dev.yml:2`),
    ],
    [
      "producción la toma de una variable",
      {
        [`${RESOURCES}/application.yml`]:
          "jwt:\n  secret: <KEY>\n---\nspring.config.activate.on-profile: prod\njwt.secretKey: x\n",
        [`${RESOURCES}/application-prod.yml`]: "jwt:\n  secret: ${JWT_SECRET}\n",
      },
      [
        ...development(`${RESOURCES}/application.yml:2`),
        ...fixed(`${RESOURCES}/application.yml:5`),
      ],
    ],
  ])("%s", async (_name, files, expected) => {
    expect((await keys("java", files)).toSorted()).toEqual(expected.toSorted());
  });
});
