/**
 * Reglas de la lente de comunicación (ADR-027 C3, ADR-028 L5), como datos.
 *
 * Cada regla dice qué llamadas cuentan (`callees`, con el nombre ya resuelto por los imports del
 * archivo) y qué representa el literal: un endpoint, una URL base o un WebSocket. Las consultas
 * de tree-sitter son pocas y compartidas (`QUERIES`): solo buscan la forma de la llamada. Añadir
 * un cliente nuevo es añadir una entrada aquí.
 *
 * Un nombre se resuelve así (`resolveCallee` en `communication.ts`):
 * - `axios.get` → `axios.get` si `axios` viene de `import axios from "axios"`, de `require` o de
 *   `axios.create()` (instancia). Si el objeto no se importó, la llamada no cuenta.
 * - `AsyncClient` → `httpx.AsyncClient` si viene de `from httpx import AsyncClient`.
 * - Un nombre suelto que no se importó se queda como está: así cuentan los globales `fetch` y
 *   `WebSocket`.
 */
import type { CodeLanguage, Family } from "../../code/languages.ts";

export type RuleRole = "endpoint" | "base-url" | "websocket";

/**
 * Forma de la llamada: literal como primer argumento, como opción con nombre, como segundo o
 * tercer argumento (`http.NewRequest(método, url, …)` de Go), o como primer argumento de un
 * método sobre cualquier valor (`resty.New().SetBaseURL(url)`, ADR-039).
 */
export type RuleShape =
  | "first-arg"
  | "new-first-arg"
  | "option"
  | "second-arg"
  | "third-arg"
  | "method-first-arg";

export interface CommunicationRule {
  /** Va en `ruleId` del hallazgo. */
  id: string;
  role: RuleRole;
  shape: RuleShape;
  /** Nombre visible del cliente (va en el mensaje). */
  client: string;
  /**
   * Nombres resueltos que cuentan. En `method-first-arg` son `<módulo>.<método>` y cuentan si el
   * archivo importa el módulo, sea cual sea el valor sobre el que se llama al método.
   */
  callees: readonly string[];
  /** Para `option`: nombre de la opción (`baseURL`, `base_url`). */
  option?: string;
  languages: readonly CodeLanguage[];
}

const JS: readonly CodeLanguage[] = ["javascript", "typescript", "tsx"];
const PY: readonly CodeLanguage[] = ["python"];
const GO: readonly CodeLanguage[] = ["go"];
/** Java y Kotlin comparten librerías (java.net, Spring, OkHttp, Retrofit). */
const JVM: readonly CodeLanguage[] = ["java", "kotlin"];
const KOTLIN: readonly CodeLanguage[] = ["kotlin"];
const KTOR_CLIENT = "io.ktor.client.HttpClient";
const CSHARP: readonly CodeLanguage[] = ["csharp"];

/** Métodos de `HttpClient` (y sus extensiones JSON) cuyo primer argumento es la URL. */
const HTTP_CLIENT_METHODS = [
  "DeleteAsync",
  "DeleteFromJsonAsync",
  "GetAsync",
  "GetByteArrayAsync",
  "GetFromJsonAsync",
  "GetStreamAsync",
  "GetStringAsync",
  "PatchAsJsonAsync",
  "PatchAsync",
  "PostAsJsonAsync",
  "PostAsync",
  "PutAsJsonAsync",
  "PutAsync",
];
const HTTP_CLIENT = "System.Net.Http.HttpClient";
const PHP: readonly CodeLanguage[] = ["php"];
const GUZZLE = "GuzzleHttp\\Client";
const LARAVEL_HTTP = "Illuminate\\Support\\Facades\\Http";
/** Métodos de Guzzle y del cliente HTTP de Laravel cuyo primer argumento es la URL. */
const PHP_HTTP_METHODS = ["delete", "get", "head", "patch", "post", "put"];
const RUBY: readonly CodeLanguage[] = ["ruby"];
const RUST: readonly CodeLanguage[] = ["rust"];
/** Métodos HTTP de reqwest y ureq en minúscula, como en sus funciones (`reqwest::get`). */
const RUST_HTTP_METHODS = ["delete", "get", "head", "patch", "post", "put"];

/** Métodos de `RestTemplate` de Spring cuyo primer argumento es la URL. */
const REST_TEMPLATE_METHODS = [
  "delete",
  "exchange",
  "getForEntity",
  "getForObject",
  "headForHeaders",
  "optionsForAllow",
  "patchForObject",
  "postForEntity",
  "postForLocation",
  "postForObject",
  "put",
];
const REST_TEMPLATE = "org.springframework.web.client.RestTemplate";
const REST_CLIENT = "org.springframework.web.client.RestClient";
const WEB_CLIENT = "org.springframework.web.reactive.function.client.WebClient";

/** Métodos HTTP que se ven en el nombre de la llamada (`axios.get`, `requests.post`). */
export const HTTP_METHODS: ReadonlySet<string> = new Set([
  "get",
  "post",
  "put",
  "patch",
  "delete",
  "head",
  "options",
]);

function withMethods(base: string): string[] {
  return [...HTTP_METHODS].map((method) => `${base}.${method}`);
}

export const RULES: readonly CommunicationRule[] = [
  {
    id: "communication/fetch",
    role: "endpoint",
    shape: "first-arg",
    client: "fetch",
    callees: ["fetch", "node-fetch", "cross-fetch"],
    languages: JS,
  },
  {
    id: "communication/axios",
    role: "endpoint",
    shape: "first-arg",
    client: "axios",
    callees: ["axios", ...withMethods("axios")],
    languages: JS,
  },
  {
    id: "communication/axios-base-url",
    role: "base-url",
    shape: "option",
    client: "axios",
    callees: ["axios.create"],
    option: "baseURL",
    languages: JS,
  },
  {
    id: "communication/websocket",
    role: "websocket",
    shape: "new-first-arg",
    client: "WebSocket",
    callees: ["WebSocket"],
    languages: JS,
  },
  {
    id: "communication/requests",
    role: "endpoint",
    shape: "first-arg",
    client: "requests",
    callees: withMethods("requests"),
    languages: PY,
  },
  {
    id: "communication/httpx",
    role: "endpoint",
    shape: "first-arg",
    client: "httpx",
    callees: withMethods("httpx"),
    languages: PY,
  },
  {
    id: "communication/httpx-base-url",
    role: "base-url",
    shape: "option",
    client: "httpx",
    callees: ["httpx.Client", "httpx.AsyncClient"],
    option: "base_url",
    languages: PY,
  },
  {
    id: "communication/aiohttp-base-url",
    role: "base-url",
    shape: "option",
    client: "aiohttp",
    callees: ["aiohttp.ClientSession"],
    option: "base_url",
    languages: PY,
  },
  // Go (tarea 6A.2, ADR-039, G4).
  {
    id: "communication/go-http",
    role: "endpoint",
    shape: "first-arg",
    client: "net/http",
    callees: ["net/http.Get", "net/http.Post", "net/http.Head", "net/http.PostForm"],
    languages: GO,
  },
  {
    id: "communication/go-http-request",
    role: "endpoint",
    shape: "second-arg",
    client: "net/http",
    callees: ["net/http.NewRequest"],
    languages: GO,
  },
  {
    id: "communication/go-http-request",
    role: "endpoint",
    shape: "third-arg",
    client: "net/http",
    callees: ["net/http.NewRequestWithContext"],
    languages: GO,
  },
  {
    id: "communication/resty-base-url",
    role: "base-url",
    shape: "method-first-arg",
    client: "resty",
    callees: ["github.com/go-resty/resty.SetBaseURL"],
    languages: GO,
  },
  // Java (tarea 6A.6, ADR-046). Los nombres son clases importadas (`resolveJavaImports`).
  {
    id: "communication/java-net",
    role: "endpoint",
    shape: "first-arg",
    client: "java.net",
    // `URI(…)` y `URL(…)` son la forma de Kotlin de `new URI(…)`.
    callees: ["java.net.URI.create", "java.net.URI", "java.net.URL"],
    languages: JVM,
  },
  {
    id: "communication/java-net",
    role: "endpoint",
    shape: "new-first-arg",
    client: "java.net",
    callees: ["java.net.URI", "java.net.URL"],
    languages: JVM,
  },
  {
    id: "communication/spring-rest-template",
    role: "endpoint",
    shape: "method-first-arg",
    client: "RestTemplate",
    callees: REST_TEMPLATE_METHODS.map((method) => `${REST_TEMPLATE}.${method}`),
    languages: JVM,
  },
  {
    id: "communication/spring-base-url",
    role: "base-url",
    shape: "first-arg",
    client: "Spring",
    callees: [`${WEB_CLIENT}.create`, `${REST_CLIENT}.create`],
    languages: JVM,
  },
  {
    id: "communication/spring-base-url",
    role: "base-url",
    shape: "method-first-arg",
    client: "Spring",
    callees: [`${WEB_CLIENT}.baseUrl`, `${REST_CLIENT}.baseUrl`],
    languages: JVM,
  },
  {
    id: "communication/okhttp",
    role: "endpoint",
    shape: "method-first-arg",
    client: "OkHttp",
    callees: ["okhttp3.Request.url"],
    languages: JVM,
  },
  {
    id: "communication/retrofit-base-url",
    role: "base-url",
    shape: "method-first-arg",
    client: "Retrofit",
    callees: ["retrofit2.Retrofit.baseUrl"],
    languages: JVM,
  },
  {
    id: "communication/ktor",
    role: "endpoint",
    shape: "method-first-arg",
    client: "Ktor",
    callees: RUST_HTTP_METHODS.map((method) => `${KTOR_CLIENT}.${method}`),
    languages: KOTLIN,
  },
  // C# (tarea 6A.6, ADR-046). Los nombres son clases de un `using` (`resolveCSharpImports`).
  {
    id: "communication/dotnet-uri",
    role: "endpoint",
    shape: "new-first-arg",
    client: "System.Uri",
    callees: ["System.Uri"],
    languages: CSHARP,
  },
  {
    id: "communication/dotnet-http-client",
    role: "endpoint",
    shape: "method-first-arg",
    client: "HttpClient",
    callees: HTTP_CLIENT_METHODS.map((method) => `${HTTP_CLIENT}.${method}`),
    languages: CSHARP,
  },
  {
    id: "communication/restsharp-base-url",
    role: "base-url",
    shape: "new-first-arg",
    client: "RestSharp",
    callees: ["RestSharp.RestClient"],
    languages: CSHARP,
  },
  {
    id: "communication/refit-base-url",
    role: "base-url",
    shape: "method-first-arg",
    client: "Refit",
    callees: ["Refit.RestService.For"],
    languages: CSHARP,
  },
  // PHP (tarea 6A.6, ADR-046). Los nombres son clases de un `use` (`resolvePhpImports`).
  {
    id: "communication/curl",
    role: "endpoint",
    shape: "first-arg",
    client: "cURL",
    callees: ["curl_init"],
    languages: PHP,
  },
  {
    id: "communication/laravel-http",
    role: "endpoint",
    shape: "first-arg",
    client: "Laravel HTTP",
    callees: PHP_HTTP_METHODS.map((method) => `${LARAVEL_HTTP}.${method}`),
    languages: PHP,
  },
  // Guzzle antes que Laravel: si el receptor no nombra la clase (`$client->post(…)`), gana la
  // primera regla, y las cadenas de Laravel empiezan siempre por `Http::`.
  {
    id: "communication/guzzle",
    role: "endpoint",
    shape: "method-first-arg",
    client: "Guzzle",
    callees: PHP_HTTP_METHODS.flatMap((method) => [
      `${GUZZLE}.${method}`,
      `${GUZZLE}.${method}Async`,
    ]),
    languages: PHP,
  },
  {
    id: "communication/laravel-http",
    role: "endpoint",
    shape: "method-first-arg",
    client: "Laravel HTTP",
    callees: PHP_HTTP_METHODS.map((method) => `${LARAVEL_HTTP}.${method}`),
    languages: PHP,
  },
  {
    id: "communication/guzzle-base-url",
    role: "base-url",
    shape: "option",
    client: "Guzzle",
    // Con la ruta completa (`new \GuzzleHttp\Client`) no hace falta el `use`.
    callees: [GUZZLE, `\\${GUZZLE}`],
    option: "base_uri",
    languages: PHP,
  },
  // Ruby (tarea 6A.6, ADR-046): constantes globales de las gemas.
  {
    id: "communication/ruby-uri",
    role: "endpoint",
    shape: "first-arg",
    client: "URI",
    callees: ["URI", "URI.parse"],
    languages: RUBY,
  },
  {
    id: "communication/httparty",
    role: "endpoint",
    shape: "first-arg",
    client: "HTTParty",
    callees: withMethods("HTTParty"),
    languages: RUBY,
  },
  {
    id: "communication/rest-client",
    role: "endpoint",
    shape: "first-arg",
    client: "rest-client",
    callees: withMethods("RestClient"),
    languages: RUBY,
  },
  {
    id: "communication/faraday-base-url",
    role: "base-url",
    shape: "first-arg",
    client: "Faraday",
    callees: ["Faraday.new"],
    languages: RUBY,
  },
  {
    id: "communication/faraday-base-url",
    role: "base-url",
    shape: "option",
    client: "Faraday",
    callees: ["Faraday.new"],
    option: "url",
    languages: RUBY,
  },
  // Rust (tarea 6A.6, ADR-046): rutas de los crates, con su `use` o completas.
  {
    id: "communication/reqwest",
    role: "endpoint",
    shape: "first-arg",
    client: "reqwest",
    callees: ["reqwest::get", "reqwest::blocking::get"],
    languages: RUST,
  },
  {
    id: "communication/reqwest",
    role: "endpoint",
    shape: "method-first-arg",
    client: "reqwest",
    callees: RUST_HTTP_METHODS.map((method) => `reqwest.${method}`),
    languages: RUST,
  },
  {
    id: "communication/ureq",
    role: "endpoint",
    shape: "first-arg",
    client: "ureq",
    callees: RUST_HTTP_METHODS.map((method) => `ureq::${method}`),
    languages: RUST,
  },
];

/** Módulos cuyos imports se siguen; el resto no cambia el nombre de nada. */
export const TRACKED_MODULES: ReadonlySet<string> = new Set([
  "aiohttp",
  "axios",
  "cross-fetch",
  "httpx",
  "node-fetch",
  "requests",
  // Go: rutas de módulo sin versión mayor.
  "net/http",
  "github.com/go-resty/resty",
  // Java: clases.
  "java.net.URI",
  "java.net.URL",
  "okhttp3.Request",
  "retrofit2.Retrofit",
  REST_CLIENT,
  REST_TEMPLATE,
  WEB_CLIENT,
  // C#: clases.
  HTTP_CLIENT,
  "Refit.RestService",
  "RestSharp.RestClient",
  "System.Uri",
  // PHP: clases.
  GUZZLE,
  LARAVEL_HTTP,
  // Ruby: constantes.
  "Faraday",
  "HTTParty",
  "RestClient",
  "URI",
  // Kotlin: clases.
  KTOR_CLIENT,
  // Rust: crates.
  "reqwest",
  "ureq",
]);

/** Llamada que devuelve una instancia que se usa como el propio módulo (`axios.create()`). */
export const INSTANCE_FACTORIES: ReadonlySet<string> = new Set(["axios.create"]);

/** `import` de Kotlin, con alias (`resolveJavaImports`). */
const KOTLIN_IMPORTS = `
  (import (qualified_identifier) @module . (identifier) @local)
  (import (qualified_identifier) @module .)`;

/** `use` de Rust y raíces de las rutas del código (`resolveRustImports`). */
const RUST_IMPORTS = `
  (use_declaration argument: (scoped_identifier) @module)
  (use_declaration argument: (use_as_clause path: (scoped_identifier) @module alias: (identifier) @local))
  (use_declaration argument: (scoped_use_list path: (_) @path list: (use_list (identifier) @name)))
  (scoped_identifier path: (identifier) @crate)`;

/**
 * Consultas de tree-sitter por familia de gramáticas. Capturas: `@callee` (nombre suelto) u
 * `@object` + `@property` (miembro), `@url` (el literal), `@key` (nombre de la opción),
 * `@local` y `@module` (imports) y `@name` (lo importado con `from`).
 */
export const QUERIES: Readonly<Record<Family, Readonly<Record<RuleShape | "imports", string>>>> = {
  js: {
    "first-arg": `(call_expression
      function: [(identifier) @callee
                 (member_expression object: (identifier) @object property: (property_identifier) @property)]
      arguments: (arguments . [(string) (template_string)] @url))`,
    "new-first-arg": `(new_expression
      constructor: (identifier) @callee
      arguments: (arguments . [(string) (template_string)] @url))`,
    option: `(call_expression
      function: [(identifier) @callee
                 (member_expression object: (identifier) @object property: (property_identifier) @property)]
      arguments: (arguments (object (pair key: [(property_identifier) (string)] @key
                                          value: [(string) (template_string)] @url))))`,
    imports: `
      (import_statement (import_clause (identifier) @local) source: (string (string_fragment) @module))
      (import_statement (import_clause (namespace_import (identifier) @local))
                        source: (string (string_fragment) @module))
      (variable_declarator
        name: (identifier) @local
        value: (call_expression function: (identifier) @require
                                arguments: (arguments . (string (string_fragment) @module)))
        (#eq? @require "require"))
      (variable_declarator
        name: (identifier) @local
        value: (call_expression
          function: (member_expression object: (identifier) @object property: (property_identifier) @property)))`,
    "second-arg": "",
    "third-arg": "",
    "method-first-arg": "",
  },
  python: {
    "first-arg": `(call
      function: [(identifier) @callee
                 (attribute object: (identifier) @object attribute: (identifier) @property)]
      arguments: (argument_list . (string) @url))`,
    "new-first-arg": "",
    option: `(call
      function: [(identifier) @callee
                 (attribute object: (identifier) @object attribute: (identifier) @property)]
      arguments: (argument_list (keyword_argument name: (identifier) @key value: (string) @url)))`,
    imports: `
      (import_statement name: (dotted_name) @module)
      (import_statement name: (aliased_import name: (dotted_name) @module alias: (identifier) @local))
      (import_from_statement module_name: (dotted_name) @module name: (dotted_name) @name)
      (import_from_statement module_name: (dotted_name) @module
                             name: (aliased_import name: (dotted_name) @name alias: (identifier) @local))`,
    "second-arg": "",
    "third-arg": "",
    "method-first-arg": "",
  },
  go: {
    "first-arg": `(call_expression
      function: [(identifier) @callee
                 (selector_expression operand: (identifier) @object field: (field_identifier) @property)]
      arguments: (argument_list . [(interpreted_string_literal) (raw_string_literal)] @url))`,
    "new-first-arg": "",
    option: "",
    "second-arg": `(call_expression
      function: (selector_expression operand: (identifier) @object field: (field_identifier) @property)
      arguments: (argument_list . (_) . [(interpreted_string_literal) (raw_string_literal)] @url))`,
    "third-arg": `(call_expression
      function: (selector_expression operand: (identifier) @object field: (field_identifier) @property)
      arguments: (argument_list . (_) . (_) . [(interpreted_string_literal) (raw_string_literal)] @url))`,
    "method-first-arg": `(call_expression
      function: (selector_expression field: (field_identifier) @method)
      arguments: (argument_list . [(interpreted_string_literal) (raw_string_literal)] @url))`,
    imports: `
      (import_spec name: (package_identifier) @local
                   path: (interpreted_string_literal (interpreted_string_literal_content) @module))
      (import_spec !name
                   path: (interpreted_string_literal (interpreted_string_literal_content) @module))`,
  },
  java: {
    "first-arg": `(method_invocation
      object: (identifier) @object
      name: (identifier) @property
      arguments: (argument_list . (string_literal) @url))`,
    "new-first-arg": `(object_creation_expression
      type: (type_identifier) @callee
      arguments: (argument_list . (string_literal) @url))`,
    option: "",
    "second-arg": "",
    "third-arg": "",
    "method-first-arg": `(method_invocation
      name: (identifier) @method
      arguments: (argument_list . (string_literal) @url))`,
    imports: "(import_declaration (scoped_identifier) @module)",
  },
  csharp: {
    "first-arg": "",
    "new-first-arg": `(object_creation_expression
      type: (identifier) @callee
      arguments: (argument_list . (argument [(string_literal) (verbatim_string_literal) (raw_string_literal)] @url)))`,
    option: "",
    "second-arg": "",
    "third-arg": "",
    "method-first-arg": `(invocation_expression
      function: (member_access_expression
        name: [(identifier) @method (generic_name (identifier) @method)])
      arguments: (argument_list . (argument [(string_literal) (verbatim_string_literal) (raw_string_literal)] @url)))`,
    imports: `
      (using_directive name: (identifier) @local [(qualified_name) (identifier)] @module)
      (using_directive !name [(qualified_name) (identifier)] @module)`,
  },
  php: {
    "first-arg": `
      (function_call_expression
        function: (name) @callee
        arguments: (arguments . (argument [(string) (encapsed_string)] @url)))
      (scoped_call_expression
        scope: (name) @object
        name: (name) @property
        arguments: (arguments . (argument [(string) (encapsed_string)] @url)))`,
    "new-first-arg": "",
    option: `(object_creation_expression
      [(name) (qualified_name)] @callee
      (arguments . (argument (array_creation_expression
        (array_element_initializer [(string) (encapsed_string)] @key [(string) (encapsed_string)] @url)))))`,
    "second-arg": "",
    "third-arg": "",
    "method-first-arg": `(member_call_expression
      name: (name) @method
      arguments: (arguments . (argument [(string) (encapsed_string)] @url)))`,
    imports: `
      (namespace_use_clause [(qualified_name) (name)] @module alias: (name) @local)
      (namespace_use_clause [(qualified_name) (name)] @module !alias)`,
  },
  ruby: {
    "first-arg": `
      (call
        receiver: (constant) @object
        method: (identifier) @property
        arguments: (argument_list . (string) @url))
      (call
        !receiver
        method: (constant) @callee
        arguments: (argument_list . (string) @url))`,
    "new-first-arg": "",
    option: `(call
      receiver: (constant) @object
      method: (identifier) @property
      arguments: (argument_list (pair key: (hash_key_symbol) @key value: (string) @url)))`,
    "second-arg": "",
    "third-arg": "",
    "method-first-arg": "",
    imports: "",
  },
  rust: {
    "first-arg": `(call_expression
      function: [(identifier) (scoped_identifier)] @callee
      arguments: (arguments . [(string_literal) (raw_string_literal)] @url))`,
    "new-first-arg": "",
    option: "",
    "second-arg": "",
    "third-arg": "",
    "method-first-arg": `(call_expression
      function: (field_expression field: (field_identifier) @method)
      arguments: (arguments . [(string_literal) (raw_string_literal)] @url))`,
    imports: RUST_IMPORTS,
  },
  kotlin: {
    "first-arg": `
      (call_expression
        (navigation_expression (identifier) @object . (identifier) @property)
        (value_arguments . (value_argument [(string_literal) (multiline_string_literal)] @url)))
      (call_expression
        (identifier) @callee
        (value_arguments . (value_argument [(string_literal) (multiline_string_literal)] @url)))`,
    "new-first-arg": "",
    option: "",
    "second-arg": "",
    "third-arg": "",
    "method-first-arg": `(call_expression
      (navigation_expression (_) . (identifier) @method)
      (value_arguments . (value_argument [(string_literal) (multiline_string_literal)] @url)))`,
    imports: KOTLIN_IMPORTS,
  },
};
