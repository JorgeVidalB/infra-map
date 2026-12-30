/**
 * Reglas de la lente de seguridad (ADR-027 C3, ADR-029), como datos.
 *
 * - `CALL_RULES`: llamadas (con el nombre resuelto por los imports del archivo) y qué se mira en
 *   sus argumentos.
 * - `ASSIGNMENT_RULES` y `FALSE_OPTION_RULES`: asignaciones y opciones `clave: false` de JS.
 * - `TRUE_FIELD_RULES`: campos `Clave: true` de un literal compuesto de Go (ADR-039, G5).
 * - `PATTERN_RULES`: patrones completos en la consulta `patterns`, una regla por captura
 *   (ADR-046).
 * - `DJANGO_INSECURE_SETTINGS`: ajustes de Django que, a `False`, quitan una protección.
 * - `AUTH_LIBRARIES`: librerías de autenticación que no están en el catálogo de stack-analyser.
 *
 * Severidad (S5): `error` si la regla por sí sola demuestra el problema; `warn` si es una
 * práctica arriesgada que puede estar justificada. Ante la duda, `warn`.
 *
 * Los mensajes son fijos: nunca citan el código ni un valor del repo.
 */
import type { AlertRuleId } from "@infra-map/graph-schema/alert-rules";
import type { CodeLanguage, Family } from "../../code/languages.ts";
import type { DependencyEcosystem } from "../../tech/catalog.ts";

export type SecuritySeverity = "warn" | "error";

const JS: readonly CodeLanguage[] = ["javascript", "typescript", "tsx"];
const PY: readonly CodeLanguage[] = ["python"];
const JVM: readonly CodeLanguage[] = ["java", "kotlin"];
const PHP: readonly CodeLanguage[] = ["php"];
const RUBY: readonly CodeLanguage[] = ["ruby"];

/** Qué se mira en los argumentos de una llamada. Los índices cuentan desde 0. */
export type CallCheck =
  /** El argumento es una cadena con nombre de token (`setItem("token", …)`). */
  | { kind: "token-key"; arg: number }
  /** El argumento (o, en Python, el que se llama `keyword`) es la clave de firma (`keys.ts`). */
  | { kind: "signing-key"; arg: number; keyword?: string }
  /** El primer argumento es un objeto con la clave de sesión en `option`. */
  | { kind: "session-option"; option: string }
  /**
   * Cookie con nombre de token (argumento 0) cuyas opciones (argumento 2, un objeto literal)
   * ponen `flag: false`, o no lo ponen si `whenMissing`.
   */
  | { kind: "cookie-flag"; flag: string; whenMissing: boolean }
  /** Python: argumento con nombre a `False` (`verify=False`). */
  | { kind: "keyword-false"; keyword: string }
  /** Python: argumento con nombre que es un diccionario con `key: False`. */
  | { kind: "keyword-dict-false"; keyword: string; key: string }
  /** `algorithm`/`algorithms` con el valor `"none"` (JWT sin firma). */
  | { kind: "none-algorithm" };

export interface CallRule {
  /** Va en `ruleId` del hallazgo. */
  id: AlertRuleId;
  severity: SecuritySeverity;
  message: string;
  /** Nombres resueltos que cuentan. */
  callees: readonly string[];
  check: CallCheck;
  languages: readonly CodeLanguage[];
}

const STORAGE_SET_ITEM = ["localStorage", "sessionStorage"].flatMap((storage) => [
  `${storage}.setItem`,
  `window.${storage}.setItem`,
]);
const COOKIE_CALLS = ["res.cookie", "response.cookie", "reply.setCookie"];
const HTTP_METHODS = ["get", "post", "put", "patch", "delete", "head", "options", "request"];
const PY_HTTP_CALLS = [
  ...HTTP_METHODS.flatMap((method) => [`requests.${method}`, `httpx.${method}`]),
  "httpx.Client",
  "httpx.AsyncClient",
];
const PY_JWT_DECODE = ["jwt.decode", "jose.jwt.decode"];
/** `Algorithm` de java-jwt (Auth0): sus HMAC reciben la clave. */
const JAVA_JWT_ALGORITHM = "com.auth0.jwt.algorithms.Algorithm";
/** jjwt con la forma antigua: la clave va como texto en `signWith` y `setSigningKey`. */
export const JJWT_IMPORT = /^\s*import\s+(?:static\s+)?io\.jsonwebtoken\./m;
/** `Keys` de jjwt. */
const JJWT_KEYS = "io.jsonwebtoken.security.Keys";
/** `JWT` y `Key` de firebase/php-jwt. */
const PHP_JWT = "Firebase\\JWT\\JWT";
const PHP_JWT_KEY = "Firebase\\JWT\\Key";
/** golang-jwt y su nombre anterior, sin versión mayor. */
const GO_JWT = ["github.com/golang-jwt/jwt", "github.com/dgrijalva/jwt-go"];

const MESSAGES = {
  webStorage: "Token en localStorage o sessionStorage: lo puede leer cualquier script de la página",
  jwtSecret: "Clave de firma de JWT escrita en el código",
  jwtFallback: "Clave de firma de JWT de reserva escrita en el código",
  sessionSecret: "Clave de las sesiones escrita en el código",
  sessionFallback: "Clave de reserva de las sesiones escrita en el código",
  jwtUnverified: "JWT decodificado sin verificar la firma",
  jwtNone: "JWT que acepta el algoritmo none (sin firma)",
  tls: "Verificación de certificados TLS desactivada",
  httpOnly: "Cookie de sesión sin httpOnly: la puede leer JavaScript",
  secure: "Cookie de sesión con secure: false: puede viajar sin TLS",
  cookieFromJs: "Cookie de sesión creada desde JavaScript: no puede ser httpOnly",
} as const;

export const CALL_RULES: readonly CallRule[] = [
  {
    id: "security/jwt-hardcoded-secret",
    severity: "error",
    message: MESSAGES.jwtSecret,
    callees: [
      ...["HMAC256", "HMAC384", "HMAC512"].map((m) => `${JAVA_JWT_ALGORITHM}.${m}`),
      `${JJWT_KEYS}.hmacShaKeyFor`,
    ],
    check: { kind: "signing-key", arg: 0 },
    languages: JVM,
  },
  {
    id: "security/jwt-hardcoded-secret",
    severity: "error",
    message: MESSAGES.jwtSecret,
    callees: [`${PHP_JWT}.encode`],
    check: { kind: "signing-key", arg: 1 },
    languages: PHP,
  },
  {
    id: "security/jwt-hardcoded-secret",
    severity: "error",
    message: MESSAGES.jwtSecret,
    callees: ["JWT.encode", "JWT.decode"],
    check: { kind: "signing-key", arg: 1 },
    languages: RUBY,
  },
  {
    id: "security/token-in-web-storage",
    severity: "warn",
    message: MESSAGES.webStorage,
    callees: STORAGE_SET_ITEM,
    check: { kind: "token-key", arg: 0 },
    languages: JS,
  },
  {
    id: "security/jwt-hardcoded-secret",
    severity: "error",
    message: MESSAGES.jwtSecret,
    callees: ["jsonwebtoken.sign", "jsonwebtoken.verify", "jose.jwtVerify"],
    check: { kind: "signing-key", arg: 1 },
    languages: JS,
  },
  {
    id: "security/session-hardcoded-secret",
    severity: "warn",
    message: MESSAGES.sessionSecret,
    callees: ["express-session", "cookie-session"],
    check: { kind: "session-option", option: "secret" },
    languages: JS,
  },
  {
    id: "security/jwt-hardcoded-secret",
    severity: "error",
    message: MESSAGES.jwtSecret,
    callees: ["jwt.encode", "jose.jwt.encode", ...PY_JWT_DECODE],
    check: { kind: "signing-key", arg: 1, keyword: "key" },
    languages: PY,
  },
  {
    id: "security/jwt-verification-disabled",
    severity: "error",
    message: MESSAGES.jwtUnverified,
    callees: PY_JWT_DECODE,
    check: {
      kind: "keyword-dict-false",
      keyword: "options",
      key: "verify_signature",
    },
    languages: PY,
  },
  {
    // PyJWT 1.x: `jwt.decode(token, verify=False)`.
    id: "security/jwt-verification-disabled",
    severity: "error",
    message: MESSAGES.jwtUnverified,
    callees: PY_JWT_DECODE,
    check: { kind: "keyword-false", keyword: "verify" },
    languages: PY,
  },
  {
    id: "security/jwt-none-algorithm",
    severity: "error",
    message: MESSAGES.jwtNone,
    callees: ["jsonwebtoken.sign", "jsonwebtoken.verify"],
    check: { kind: "none-algorithm" },
    languages: JS,
  },
  {
    id: "security/jwt-none-algorithm",
    severity: "error",
    message: MESSAGES.jwtNone,
    callees: ["jwt.encode", "jose.jwt.encode", ...PY_JWT_DECODE],
    check: { kind: "none-algorithm" },
    languages: PY,
  },
  {
    id: "security/tls-verification-disabled",
    severity: "warn",
    message: MESSAGES.tls,
    callees: PY_HTTP_CALLS,
    check: { kind: "keyword-false", keyword: "verify" },
    languages: PY,
  },
  {
    id: "security/cookie-without-httponly",
    severity: "warn",
    message: MESSAGES.httpOnly,
    callees: COOKIE_CALLS,
    check: { kind: "cookie-flag", flag: "httpOnly", whenMissing: true },
    languages: JS,
  },
  {
    id: "security/cookie-without-secure",
    severity: "warn",
    message: MESSAGES.secure,
    callees: COOKIE_CALLS,
    check: { kind: "cookie-flag", flag: "secure", whenMissing: false },
    languages: JS,
  },
];

/** Asignación en JS: `objetivo = literal`. */
export interface AssignmentRule {
  id: AlertRuleId;
  severity: SecuritySeverity;
  message: string;
  /** Lo que se asigna, con puntos (`document.cookie`). */
  target: string;
  /** `token-cookie`: el literal empieza por un nombre de token (`token=…`). */
  check: { kind: "token-cookie" } | { kind: "value"; values: readonly string[] };
}

export const ASSIGNMENT_RULES: readonly AssignmentRule[] = [
  {
    id: "security/token-cookie-from-js",
    severity: "warn",
    message: MESSAGES.cookieFromJs,
    target: "document.cookie",
    check: { kind: "token-cookie" },
  },
  {
    id: "security/tls-verification-disabled",
    severity: "warn",
    message: MESSAGES.tls,
    target: "process.env.NODE_TLS_REJECT_UNAUTHORIZED",
    check: { kind: "value", values: ["0"] },
  },
];

/** Opción `clave: false` en un objeto literal de JS, en cualquier sitio. */
export interface FalseOptionRule {
  id: AlertRuleId;
  severity: SecuritySeverity;
  message: string;
  key: string;
}

export const FALSE_OPTION_RULES: readonly FalseOptionRule[] = [
  {
    id: "security/tls-verification-disabled",
    severity: "warn",
    message: MESSAGES.tls,
    key: "rejectUnauthorized",
  },
];

/**
 * Campo `Clave: true` en un literal compuesto de Go (`tls.Config{InsecureSkipVerify: true}`), en
 * cualquier sitio (tarea 6A.2, ADR-039, G5). El nombre del campo es propio de `crypto/tls`.
 */
export const TRUE_FIELD_RULES: readonly FalseOptionRule[] = [
  {
    id: "security/tls-verification-disabled",
    severity: "warn",
    message: MESSAGES.tls,
    key: "InsecureSkipVerify",
  },
];

/** Regla de una clave de firma o de sesión que solo se usa si falta la variable de entorno (ADR-067). */
export const FALLBACK_KEY_RULES = {
  "security/jwt-hardcoded-secret": {
    id: "security/jwt-fallback-secret",
    severity: "warn",
    message: MESSAGES.jwtFallback,
  },
  "security/session-hardcoded-secret": {
    id: "security/session-hardcoded-secret",
    severity: "warn",
    message: MESSAGES.sessionFallback,
  },
} as const satisfies Partial<Record<AlertRuleId, Pick<CallRule, "id" | "severity" | "message">>>;

export type KeyRuleId = keyof typeof FALLBACK_KEY_RULES;

export const JWT_KEY_RULE = {
  id: "security/jwt-hardcoded-secret",
  severity: "error",
  message: MESSAGES.jwtSecret,
} as const;

/** Una clave de desarrollo: solo un dato. */
export const DEVELOPMENT_KEY = {
  ruleId: "security/development-secret",
  severity: "info",
  message: "Clave escrita en una configuración de desarrollo",
} as const;

/** Capturas de `patterns` que son una clave: avisan si `keys.ts` la encuentra escrita. */
export const KEY_CAPTURES: Readonly<
  Record<string, { id: KeyRuleId; severity: SecuritySeverity; message: string }>
> = {
  jwt_key: JWT_KEY_RULE,
  session_key: {
    id: "security/session-hardcoded-secret",
    severity: "warn",
    message: MESSAGES.sessionSecret,
  },
};

/** Una captura `@_import` tiene que ser un nombre importado de uno de estos módulos. */
export const KEY_MODULES: ReadonlySet<string> = new Set([...GO_JWT, PHP_JWT_KEY]);

/** Archivos en los que un `SECRET_KEY` suelto es el de Django o Flask. */
export const isSettingsPath = (path: string): boolean =>
  /(?:^|\/)(?:settings|config)(?:\/|[\w.-]*\.py$)/i.test(path);

/** Clases de configuración que no son de verdad: `TestingConfig` y `DevelopmentConfig`. */
export const TEST_CLASS = /^Test/i;
export const DEVELOPMENT_CLASS = /^(?:Dev|Local)/i;

/** Reglas de la consulta `patterns`, por nombre de captura (las que empiezan por `_` no cuentan). */
export const PATTERN_RULES: Readonly<
  Record<string, { id: AlertRuleId; severity: SecuritySeverity; message: string }>
> = {
  tls: { id: "security/tls-verification-disabled", severity: "warn", message: MESSAGES.tls },
  jwt_unverified: {
    id: "security/jwt-verification-disabled",
    severity: "error",
    message: MESSAGES.jwtUnverified,
  },
};

/** Ajustes de Django que quitan una protección de las cookies si valen `False` (en un módulo). */
export const DJANGO_INSECURE_SETTINGS: ReadonlySet<string> = new Set([
  "CSRF_COOKIE_SECURE",
  "SESSION_COOKIE_HTTPONLY",
  "SESSION_COOKIE_SECURE",
]);

export const DJANGO_RULE = {
  id: "security/django-insecure-cookie",
  severity: "warn",
} as const satisfies Pick<CallRule, "id" | "severity">;

/**
 * Palabras que hacen que un nombre (clave de almacenamiento o de cookie) sea de un token. Se
 * comparan palabras enteras: `authToken` y `access_token` cuentan; `author` no.
 */
const TOKEN_WORDS: ReadonlySet<string> = new Set([
  "auth",
  "authorization",
  "bearer",
  "credential",
  "credentials",
  "jwt",
  "password",
  "secret",
  "session",
  "sessionid",
  "sid",
  "token",
  "tokens",
]);

/** `true` si el nombre tiene una palabra de token (en camelCase, snake_case o kebab-case). */
export function isTokenName(name: string): boolean {
  if (name.length === 0 || name.length > MAX_TOKEN_NAME) return false;
  const words = name
    .replaceAll(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/);
  return words.some((word) => TOKEN_WORDS.has(word));
}

const MAX_TOKEN_NAME = 100;

/** Módulos cuyos imports se siguen (para `jsonwebtoken.sign`, `jwt.decode`, `requests.get`). */
export const TRACKED_MODULES: ReadonlySet<string> = new Set([
  "httpx",
  "jose",
  "jsonwebtoken",
  "jwt",
  "requests",
  "express-session",
  "cookie-session",
  "flask",
  ...GO_JWT,
  JAVA_JWT_ALGORITHM,
  JJWT_KEYS,
  PHP_JWT,
  PHP_JWT_KEY,
  // Ruby: la constante de ruby-jwt.
  "JWT",
]);

/**
 * Librerías de autenticación que no trae el catálogo (ADR-029, S4): nombre de la dependencia →
 * nombre visible. En Python, nombres normalizados (PEP 503). Las del catálogo (Auth0, Clerk,
 * Better Auth, Cognito…) salen de él.
 */
export const AUTH_LIBRARIES: Readonly<Record<DependencyEcosystem, ReadonlyMap<string, string>>> = {
  npm: new Map([
    ["@auth/core", "Auth.js"],
    ["@fastify/jwt", "JWT de Fastify"],
    ["@nestjs/jwt", "JWT de NestJS"],
    ["@nestjs/passport", "Passport"],
    ["argon2", "Argon2"],
    ["bcrypt", "bcrypt"],
    ["bcryptjs", "bcrypt"],
    ["express-session", "express-session"],
    ["jose", "jose (JWT)"],
    ["jsonwebtoken", "jsonwebtoken (JWT)"],
    ["lucia", "Lucia"],
    ["next-auth", "Auth.js"],
    ["passport", "Passport"],
  ]),
  python: new Map([
    ["argon2-cffi", "Argon2"],
    ["authlib", "Authlib"],
    ["bcrypt", "bcrypt"],
    ["django-allauth", "django-allauth"],
    ["django-oauth-toolkit", "Django OAuth Toolkit"],
    ["djangorestframework-simplejwt", "Simple JWT (DRF)"],
    ["fastapi-users", "FastAPI Users"],
    ["flask-jwt-extended", "Flask-JWT-Extended"],
    ["flask-login", "Flask-Login"],
    ["passlib", "Passlib"],
    ["pyjwt", "PyJWT"],
    ["python-jose", "python-jose (JWT)"],
    ["social-auth-app-django", "Python Social Auth"],
  ]),
  // Go (tarea 6A.2, ADR-039, G5): ruta del módulo sin versión mayor.
  golang: new Map([
    ["github.com/auth0/go-jwt-middleware", "go-jwt-middleware (Auth0)"],
    ["github.com/coreos/go-oidc", "go-oidc"],
    ["github.com/golang-jwt/jwt", "golang-jwt (JWT)"],
    ["github.com/lestrrat-go/jwx", "jwx (JWT)"],
    ["golang.org/x/crypto", "golang.org/x/crypto"],
    ["golang.org/x/oauth2", "golang.org/x/oauth2"],
  ]),
  // PHP, Ruby y Rust (tarea 6A.3b, ADR-044, M4).
  php: new Map([
    ["firebase/php-jwt", "php-jwt (JWT)"],
    ["laravel/fortify", "Laravel Fortify"],
    ["laravel/passport", "Laravel Passport"],
    ["laravel/sanctum", "Laravel Sanctum"],
    ["lcobucci/jwt", "lcobucci/jwt (JWT)"],
    ["league/oauth2-server", "OAuth 2.0 Server (League)"],
    ["symfony/security-bundle", "Symfony Security"],
    ["tymon/jwt-auth", "jwt-auth (JWT)"],
  ]),
  ruby: new Map([
    ["bcrypt", "bcrypt"],
    ["devise", "Devise"],
    ["doorkeeper", "Doorkeeper"],
    ["jwt", "ruby-jwt (JWT)"],
    ["omniauth", "OmniAuth"],
    ["rodauth", "Rodauth"],
  ]),
  rust: new Map([
    ["argon2", "Argon2"],
    ["axum-login", "axum-login"],
    ["bcrypt", "bcrypt"],
    ["jsonwebtoken", "jsonwebtoken (JWT)"],
    ["oauth2", "oauth2"],
    ["openidconnect", "openidconnect"],
  ]),
  maven: new Map([
    ["com.auth0:java-jwt", "java-jwt (JWT)"],
    ["com.nimbusds:nimbus-jose-jwt", "Nimbus JOSE + JWT"],
    ["io.jsonwebtoken:jjwt-api", "jjwt (JWT)"],
    ["io.quarkus:quarkus-oidc", "Quarkus OIDC"],
    [
      "org.springframework.boot:spring-boot-starter-oauth2-resource-server",
      "Spring Security OAuth2",
    ],
    ["org.springframework.boot:spring-boot-starter-security", "Spring Security"],
    ["org.springframework.security:spring-security-core", "Spring Security"],
  ]),
  nuget: new Map([
    ["bcrypt.net-next", "BCrypt.Net"],
    ["duende.identityserver", "Duende IdentityServer"],
    ["microsoft.aspnetcore.authentication.jwtbearer", "JWT Bearer de ASP.NET Core"],
    ["microsoft.aspnetcore.identity.entityframeworkcore", "ASP.NET Core Identity"],
    ["microsoft.identity.web", "Microsoft Identity Web"],
    ["system.identitymodel.tokens.jwt", "System.IdentityModel (JWT)"],
  ]),
};

export type QueryName =
  | "calls"
  | "assignments"
  | "false-options"
  | "true-fields"
  | "patterns"
  | "imports";

/**
 * Consultas de tree-sitter por familia. Capturas: `@function` (o `@object` + `@method` en Java)
 * y `@args` (llamadas), `@left` y
 * `@value` (asignaciones), `@key` y `@value` (opciones a `false`), y las de imports de
 * `syntax.ts` (`@module`, `@local`, `@name`).
 */
export const QUERIES: Readonly<Record<Family, Readonly<Record<QueryName, string>>>> = {
  js: {
    calls: `(call_expression
      function: [(identifier) (member_expression)] @function
      arguments: (arguments) @args)`,
    assignments: `(assignment_expression
      left: (member_expression) @left
      right: [(string) (template_string) (number)] @value)`,
    "false-options": `(pair key: [(property_identifier) (string)] @key value: (false) @value)`,
    "true-fields": "",
    patterns: "",
    imports: `
      (import_statement (import_clause (identifier) @local) source: (string (string_fragment) @module))
      (import_statement (import_clause (namespace_import (identifier) @local))
                        source: (string (string_fragment) @module))
      (import_statement
        (import_clause (named_imports (import_specifier name: (identifier) @name alias: (identifier)? @local)))
        source: (string (string_fragment) @module))
      (variable_declarator
        name: (identifier) @local
        value: (call_expression function: (identifier) @require
                                arguments: (arguments . (string (string_fragment) @module)))
        (#eq? @require "require"))`,
  },
  python: {
    calls: `(call
      function: [(identifier) (attribute)] @function
      arguments: (argument_list) @args)`,
    assignments: `(module (expression_statement (assignment left: (identifier) @left right: (false) @value)))`,
    "false-options": "",
    "true-fields": "",
    // `SECRET_KEY` de Django y Flask: suelta, en `app.secret_key`, en `app.config` o en una clase `Config`.
    patterns: `
      (module (expression_statement (assignment left: (identifier) @_name right: (_) @session_key))
        (#eq? @_name "SECRET_KEY"))
      (assignment
        left: (attribute attribute: (identifier) @_name)
        right: (_) @session_key
        (#eq? @_name "secret_key"))
      (assignment
        left: (subscript
          value: (attribute attribute: (identifier) @_config)
          subscript: (string (string_content) @_key))
        right: (_) @session_key
        (#eq? @_config "config")
        (#eq? @_key "SECRET_KEY"))
      (call
        function: (attribute
          object: (attribute attribute: (identifier) @_config)
          attribute: (identifier) @_method)
        arguments: (argument_list (keyword_argument name: (identifier) @_key value: (_) @session_key))
        (#eq? @_config "config")
        (#match? @_method "^(update|from_mapping)$")
        (#eq? @_key "SECRET_KEY"))
      (class_definition
        name: (identifier) @_class
        body: (block (expression_statement (assignment left: (identifier) @_key right: (_) @session_key)))
        (#match? @_class "Config$")
        (#eq? @_key "SECRET_KEY"))`,
    imports: `
      (import_statement name: (dotted_name) @module)
      (import_statement name: (aliased_import name: (dotted_name) @module alias: (identifier) @local))
      (import_from_statement module_name: (dotted_name) @module name: (dotted_name) @name)
      (import_from_statement module_name: (dotted_name) @module
                             name: (aliased_import name: (dotted_name) @name alias: (identifier) @local))`,
  },
  go: {
    calls: "",
    assignments: "",
    "false-options": "",
    "true-fields": `(keyed_element
      key: (literal_element (identifier) @key)
      value: (literal_element (true) @value))`,
    // La clave con la que se firma, y la que devuelve la función que la da al comprobar un pase.
    patterns: `
      (call_expression
        function: (selector_expression field: (field_identifier) @_method)
        arguments: (argument_list . (_) @jwt_key)
        (#eq? @_method "SignedString"))
      (_
        parameters: (parameter_list (parameter_declaration type: (pointer_type (qualified_type
          package: (package_identifier) @_import
          name: (type_identifier) @_type))))
        body: (block (statement_list (return_statement (expression_list . (_) @jwt_key))))
        (#eq? @_type "Token"))`,
    imports: `
      (import_spec name: (package_identifier) @local
                   path: (interpreted_string_literal (interpreted_string_literal_content) @module))
      (import_spec !name
                   path: (interpreted_string_literal (interpreted_string_literal_content) @module))`,
  },
  java: {
    calls: `(method_invocation
      object: (identifier) @object
      name: (identifier) @method
      arguments: (argument_list) @args)`,
    assignments: "",
    "false-options": "",
    "true-fields": "",
    patterns: `
      (method_invocation
        name: (identifier) @_jjwt
        arguments: (argument_list . (_) @_algorithm . (_) @jwt_key .)
        (#eq? @_jjwt "signWith")
        (#match? @_algorithm "(^|\\\\.)HS(256|384|512)$"))
      (method_invocation
        name: (identifier) @_jjwt
        arguments: (argument_list . (_) @jwt_key .)
        (#eq? @_jjwt "setSigningKey"))`,
    imports: "(import_declaration (scoped_identifier) @module)",
  },
  csharp: {
    calls: "",
    assignments: "",
    "false-options": "",
    "true-fields": "",
    patterns: `
      (object_creation_expression
        type: (_) @_type
        arguments: (argument_list . (argument (_) @jwt_key .))
        (#match? @_type "(^|\\\\.)SymmetricSecurityKey$"))
      (assignment_expression
        left: [(identifier) @_left (member_access_expression name: (identifier) @_left)]
        right: [(lambda_expression body: (boolean_literal) @_value)
                (member_access_expression name: (identifier) @_value)] @tls
        (#match? @_left "^ServerCertificate(Custom)?ValidationCallback$")
        (#match? @_value "^(true|DangerousAcceptAnyServerCertificateValidator)$"))`,
    imports: "",
  },
  php: {
    calls: `(scoped_call_expression
      scope: (name) @object
      name: (name) @method
      arguments: (arguments) @args)`,
    assignments: "",
    "false-options": "",
    "true-fields": "",
    // cURL sin verificar el certificado o el host, y la opción `verify => false` de Guzzle.
    patterns: `
      (object_creation_expression
        (name) @_import
        (arguments . (argument (_) @jwt_key)))
      (function_call_expression
        function: (name) @_function
        arguments: (arguments . (argument) . (argument (name) @_option) . (argument [(boolean) (integer)] @_value))
        (#eq? @_function "curl_setopt")
        (#match? @_option "^CURLOPT_SSL_VERIFY(PEER|HOST)$")
        (#match? @_value "^([Ff][Aa][Ll][Ss][Ee]|0)$")) @tls
      (array_element_initializer
        [(string) (encapsed_string)] @_key
        (boolean) @_value
        (#match? @_key "^.verify.$")
        (#match? @_value "^[Ff][Aa][Ll][Ss][Ee]$")) @tls`,
    imports: `
      (namespace_use_clause [(qualified_name) (name)] @module alias: (name) @local)
      (namespace_use_clause [(qualified_name) (name)] @module !alias)`,
  },
  ruby: {
    calls: `(call
      receiver: (constant) @object
      method: (identifier) @method
      arguments: (argument_list) @args)`,
    assignments: "",
    "false-options": "",
    "true-fields": "",
    // `JWT.decode(token, key, false)`, `OpenSSL::SSL::VERIFY_NONE` y `ssl: { verify: false }`.
    patterns: `
      (call
        receiver: (constant) @_receiver
        method: (identifier) @_method
        arguments: (argument_list . (_) . (_) . (false) @jwt_unverified)
        (#eq? @_receiver "JWT")
        (#eq? @_method "decode"))
      (scope_resolution name: (constant) @_name (#eq? @_name "VERIFY_NONE")) @tls
      (pair key: (hash_key_symbol) @_key value: (false) (#eq? @_key "verify")) @tls`,
    imports: "",
  },
  rust: {
    calls: "",
    assignments: "",
    "false-options": "",
    "true-fields": "",
    // Clave de jsonwebtoken escrita en el código y reqwest sin verificar certificados o hosts.
    patterns: `
      (call_expression
        function: (scoped_identifier path: (_) @_type name: (identifier) @_function)
        arguments: (arguments . (_) @jwt_key)
        (#match? @_type "(^|::)(Encoding|Decoding)Key$")
        (#eq? @_function "from_secret"))
      (call_expression
        function: (field_expression field: (field_identifier) @_method)
        arguments: (arguments . (boolean_literal) @_value)
        (#match? @_method "^danger_accept_invalid_(certs|hostnames)$")
        (#eq? @_value "true")) @tls`,
    imports: "",
  },
  kotlin: {
    calls: `(call_expression
      (navigation_expression (identifier) @object . (identifier) @method)
      (value_arguments) @args)`,
    assignments: "",
    "false-options": "",
    "true-fields": "",
    patterns: "",
    imports: `
      (import (qualified_identifier) @module . (identifier) @local)
      (import (qualified_identifier) @module .)`,
  },
};
