/**
 * Lente de seguridad (tarea 5.3, ADR-029): librerías de autenticación, manejo de tokens y
 * secretos en el código. Las dependencias vulnerables quedan para la fase 7 (S1).
 *
 * 1. **Librerías de auth** (S4): de las dependencias de ejecución que publican los detectores,
 *    con el catálogo (`type: auth`) y `AUTH_LIBRARIES`. Hallazgo `ok` sobre el contenedor.
 * 2. **Secretos** (S2): búsqueda por texto, línea a línea, con las formas de `SECRET_SHAPES`, en
 *    el código y en la configuración (`isConfigFile`). El hallazgo da el tipo, el archivo y la
 *    línea; nunca el valor, ni un fragmento, ni la columna.
 *    Ruido (ADR-041): un secreto genérico de ejemplo o de desarrollo baja a `info` (`noise.ts`) y
 *    un `.env` local que git ignora no se abre (`gitignore.ts`).
 * 3. **Manejo de tokens** (S3): reglas con AST (`rules.ts`) sobre el código de los contenedores.
 *
 * Severidades según S5 (ver `rules.ts`). Los mensajes son fijos o llevan solo nombres de las
 * listas propias (catálogo, ajustes de Django, formas de secreto).
 */
import type { Finding } from "@infra-map/graph-schema";
import { codeLanguage } from "../../code/files.ts";
import { CODE_LANGUAGES, family, type CodeLanguage } from "../../code/languages.ts";
import type { Capture, CodeParser, CodeQuery, SyntaxNode } from "../../code/parser.ts";
import {
  containers,
  ownerOf,
  scanCode,
  type CodeFile,
  type Container,
  type TextFile,
} from "../../code/scan.ts";
import type { NodeDependencies } from "../../detect/types.ts";
import type { Diagnostics } from "../../diagnostics.ts";
import { DEFAULT_CODE_LIMITS, type CodeLimits } from "../../limits.ts";
import { compare, type RepoFile } from "../../repo/reader.ts";
import { oppositeOf, type Patch } from "@infra-map/override/patches";
import { secretShapesIn, type SecretShape } from "@infra-map/override/secrets";
import { tableKey, type TechCatalog } from "../../tech/catalog.ts";
import { loadStackAnalyserCatalog } from "../../tech/stack-analyser.ts";
import {
  captureNode,
  captureText,
  dottedName,
  isPlainString,
  literalText,
  resolveFileImports,
  unquote,
} from "../syntax.ts";
import type { Lens, LensResult, RuleVerdict } from "../types.ts";
import { isConfigFile, isLocalEnvFile } from "./files.ts";
import { ignoredFiles } from "./gitignore.ts";
import { fileOf, ImportedKeys } from "./imported-keys.ts";
import {
  isDevelopmentFile,
  isInlineTest,
  isSampleFile,
  KeyFinder,
  lineOf,
  type ImportedKey,
  type KeySource,
} from "./keys.ts";
import {
  credentialNoise,
  isFalseKey,
  isGenericShape,
  noiseContext,
  type NoiseContext,
} from "./noise.ts";
import { isSpringConfig, springHits, springKeys, type SpringKey } from "./spring.ts";
import {
  ASSIGNMENT_RULES,
  AUTH_LIBRARIES,
  CALL_RULES,
  DJANGO_INSECURE_SETTINGS,
  DJANGO_RULE,
  DEVELOPMENT_CLASS,
  DEVELOPMENT_KEY,
  FALLBACK_KEY_RULES,
  FALSE_OPTION_RULES,
  isSettingsPath,
  JJWT_IMPORT,
  isTokenName,
  KEY_CAPTURES,
  KEY_MODULES,
  PATTERN_RULES,
  QUERIES,
  TEST_CLASS,
  TRACKED_MODULES,
  TRUE_FIELD_RULES,
  type CallCheck,
  type CallRule,
  type KeyRuleId,
  type QueryName,
} from "./rules.ts";

export const SECURITY_LENS_ID = "security";

/** Secretos que se cuentan como mucho en un archivo (uno por forma y línea). */
export const MAX_SECRETS_PER_FILE = 20;

export interface SecurityLensOptions {
  limits?: Partial<CodeLimits>;
  /** Catálogo de tecnologías; inyectable para tests. */
  loadCatalog?: () => Promise<TechCatalog>;
}

/** Algo encontrado, antes de convertirlo en hallazgo. */
type Hit = RuleVerdict & {
  owner: string;
  message: string;
  path?: string | undefined;
  line?: number | undefined;
  /** Solo lo usa `fixes.ts`: nunca llega al grafo. */
  patch?: Patch | undefined;
  /** `SECRET_KEY` de unos ajustes: otro archivo de la carpeta puede reemplazarla. */
  isSetting?: boolean | undefined;
};

type KeyRule = Pick<CallRule, "severity" | "message"> & { id: KeyRuleId };

/** Una clave que viene de otro archivo: se sigue cuando termina el recorrido. */
interface PendingKey {
  file: CodeFile;
  rule: KeyRule;
  key: ImportedKey;
  isDevelopment: boolean;
}

/** Claves de otro archivo que se siguen en un análisis. */
const MAX_PENDING_KEYS = 500;

export function createSecurityLens(options: SecurityLensOptions = {}): Lens {
  const limits: CodeLimits = { ...DEFAULT_CODE_LIMITS, ...options.limits };
  const loadCatalog = options.loadCatalog ?? loadStackAnalyserCatalog;
  return {
    id: SECURITY_LENS_ID,
    priority: 1,
    async analyze(ctx) {
      const hits = authLibraries(ctx.dependencies, await loadCatalog());
      const queries: Compiled = new Map();
      const system = ctx.nodes.find((n) => n.kind === "system" && n.parentId === undefined);
      // R5: un `.env` local que git ignora ni se abre; solo queda un hallazgo `info`.
      const files = ctx.repo.files();
      const localEnvs = files.filter((f) => isLocalEnvFile(f.name) && isConfigFile(f));
      const ignored = await ignoredFiles(ctx.repo, localEnvs);
      const owners = containers(ctx.nodes, ctx.source);
      hits.push(...ignoredEnvHits(files, ignored, owners, system?.id));
      let truncated = false;
      const pending: PendingKey[] = [];
      const spring: SpringKey[] = [];
      const stopped = await scanCode(
        {
          ...ctx,
          limits,
          prepare: (language) => compileQueries(ctx.code, language, queries),
          text: {
            include: (file) => isConfigFile(file) && !ignored.has(file.path),
            fallbackOwner: system?.id,
            visit(file) {
              if (isSpringConfig(file.file)) spring.push(...springKeys(file));
              const found = textHits(file);
              if (found.length > MAX_SECRETS_PER_FILE) {
                const message = `máximo ${MAX_SECRETS_PER_FILE} secretos por archivo`;
                ctx.diagnostics.warn("code-limit", message, file.file.path);
                truncated = true;
              }
              hits.push(...found.slice(0, MAX_SECRETS_PER_FILE));
            },
          },
        },
        (file, root) => {
          const found = codeHits(file, root, queries, ctx.code, pending);
          if (found.length > limits.maxMatchesPerFile) {
            const message = `máximo ${limits.maxMatchesPerFile} coincidencias por archivo`;
            ctx.diagnostics.warn("code-limit", message, file.file.path);
            truncated = true;
          }
          hits.push(...found.slice(0, limits.maxMatchesPerFile));
        },
      );
      if (pending.length > MAX_PENDING_KEYS) {
        ctx.diagnostics.warn("code-limit", `máximo ${MAX_PENDING_KEYS} claves de otro archivo`);
        truncated = true;
      }
      hits.push(...springHits(spring));
      const keys = new ImportedKeys({ ...ctx, limits });
      const checked = await withOtherFiles(hits, pending, keys, owners);
      const result = toResult(checked, ctx.source, limits, ctx.diagnostics);
      return { ...result, truncated: stopped || truncated || result.truncated === true };
    },
  };
}

export const securityLens: Lens = createSecurityLens();

/** Añade las claves que vienen de otro archivo y quita el aviso de las que otro archivo reemplaza. */
async function withOtherFiles(
  hits: readonly Hit[],
  pending: readonly PendingKey[],
  keys: ImportedKeys,
  owners: readonly Container[],
): Promise<Hit[]> {
  const all: Hit[] = [];
  for (const hit of hits) {
    const isReplaced =
      hit.isSetting === true &&
      hit.path !== undefined &&
      hit.severity !== "info" &&
      // oxlint-disable-next-line no-await-in-loop -- en serie: un parser compartido
      (await keys.isReplacedSetting(fileOf(hit.path)));
    all.push(isReplaced ? { ...hit, ...REPLACED_KEY } : hit);
  }
  for (const { file, rule, key, isDevelopment } of pending.slice(0, MAX_PENDING_KEYS)) {
    // oxlint-disable-next-line no-await-in-loop -- en serie: un parser compartido
    const found = await keys.locate(file.file, key);
    if (!found) continue;
    const target = fileOf(found.path);
    if (isSampleFile(target)) continue;
    const verdict = found.isFallback ? FALLBACK_KEY_RULES[rule.id] : rule;
    const { id: ruleId, severity, message } = verdict;
    all.push({
      owner: ownerOf(found.path, owners) ?? file.owner,
      ...(isDevelopment || isDevelopmentFile(target)
        ? DEVELOPMENT_KEY
        : { ruleId, severity, message }),
      path: found.path,
      line: found.line,
    });
  }
  return withoutRepeatedKeys(all);
}

const REPLACED_KEY = {
  ...DEVELOPMENT_KEY,
  message: "Clave que la configuración de producción reemplaza",
} as const;

/** Con la misma clave para los pases y las sesiones, basta el aviso más grave. */
function withoutRepeatedKeys(hits: readonly Hit[]): Hit[] {
  const place = (hit: Hit) => `${hit.path ?? ""}:${hit.line ?? 0}`;
  const signing = new Set(hits.filter((h) => h.ruleId.startsWith("security/jwt-")).map(place));
  return hits.filter(
    (h) => h.ruleId !== "security/session-hardcoded-secret" || !signing.has(place(h)),
  );
}

// ---------------------------------------------------------------------------
// Librerías de autenticación (S4)
// ---------------------------------------------------------------------------

function authLibraries(dependencies: readonly NodeDependencies[], catalog: TechCatalog): Hit[] {
  const byNode = new Map<string, Set<string>>();
  for (const { nodeId, ecosystem, names } of dependencies) {
    const found = byNode.get(nodeId) ?? new Set<string>();
    for (const match of catalog.fromDependencies(ecosystem, names)) {
      if (match.type === "auth") found.add(match.name);
    }
    const own = AUTH_LIBRARIES[ecosystem];
    for (const name of names) {
      const label = own.get(tableKey(ecosystem, name));
      if (label !== undefined) found.add(label);
    }
    byNode.set(nodeId, found);
  }
  const hits: Hit[] = [];
  for (const [owner, names] of byNode) {
    for (const name of [...names].toSorted(compare)) {
      hits.push({
        owner,
        ruleId: "security/auth-library",
        severity: "ok",
        message: `Autenticación: ${name}`,
      });
    }
  }
  return hits;
}

// ---------------------------------------------------------------------------
// Secretos (S2)
// ---------------------------------------------------------------------------

const ENV_FILE_MESSAGE = "Archivo .env en el repo: compruebe que no esté versionado";

const IGNORED_ENV_MESSAGE = "Archivo .env local ignorado por git: no se lee";

function ignoredEnvHits(
  files: readonly RepoFile[],
  ignored: ReadonlySet<string>,
  owners: readonly Container[],
  fallbackOwner: string | undefined,
): Hit[] {
  const hits: Hit[] = [];
  for (const file of files) {
    if (!ignored.has(file.path)) continue;
    const owner = ownerOf(file.path, owners) ?? fallbackOwner;
    if (owner === undefined) continue;
    hits.push({
      owner,
      ruleId: "security/env-file-ignored",
      severity: "info",
      message: IGNORED_ENV_MESSAGE,
      path: file.path,
    });
  }
  return hits;
}

function textHits({ file, owner, text }: TextFile): Hit[] {
  const localEnv = isLocalEnvFile(file.name);
  const context = noiseContext(file);
  const code = codeLanguage(file.path) !== undefined;
  const hits: Hit[] = [];
  if (localEnv) {
    hits.push({
      owner,
      ruleId: "security/env-file",
      severity: "warn",
      message: ENV_FILE_MESSAGE,
      path: file.path,
    });
  }
  const lines = text.split("\n");
  for (const [index, content] of lines.entries()) {
    for (const shape of secretShapesIn(content)) {
      hits.push({
        owner,
        ruleId: `security/secret-${shape.id}` as const,
        ...secretVerdict(shape, lines, index, { localEnv, context, code }),
        path: file.path,
        line: index + 1,
      });
    }
    if (hits.length > MAX_SECRETS_PER_FILE) break;
  }
  return hits;
}

interface SecretPlace {
  localEnv: boolean;
  context: NoiseContext | undefined;
  code: boolean;
}

/** Severidad y mensaje de un secreto según su forma, su texto y dónde está (S5, ADR-041 y 048). */
function secretVerdict(
  shape: SecretShape,
  lines: readonly string[],
  index: number,
  { localEnv, context, code }: SecretPlace,
): Pick<Hit, "severity" | "message"> {
  // Lo que por su texto no es un riesgo no lo es en ningún archivo, tampoco en un `.env`.
  if (shape.id === "url-credentials") {
    const noise = credentialNoise(lines[index] ?? "");
    if (noise === "relleno") {
      return { severity: "info", message: `Credencial de relleno: ${shape.label}` };
    }
    if (noise === "local") {
      return { severity: "info", message: `Credencial local o de ejemplo: ${shape.label}` };
    }
  } else if (isFalseKey(shape, lines, index)) {
    return { severity: "info", message: `Parece un ejemplo, no una clave real: ${shape.label}` };
  }
  // En un `.env` local, un secreto es lo esperable: el riesgo es que esté versionado (S5).
  if (localEnv) {
    return { severity: "warn", message: `Posible secreto en un archivo .env: ${shape.label}` };
  }
  // R2: genérico en un sitio de ejemplo.
  if (isGenericShape(shape) && context !== undefined) {
    return {
      severity: "info",
      message: `Credencial de ejemplo o de desarrollo (${context}): ${shape.label}`,
    };
  }
  // R4: en el código suele ser un valor por defecto, que también se despliega.
  const where = code ? " en el código" : "";
  return { severity: shape.severity, message: `Posible secreto${where}: ${shape.label}` };
}

// ---------------------------------------------------------------------------
// Manejo de tokens (S3)
// ---------------------------------------------------------------------------

export type Compiled = Map<CodeLanguage, Map<QueryName, CodeQuery>>;

/** Compila las consultas de un lenguaje (una vez, al ver su primer archivo). */
export async function compileQueries(
  code: CodeParser,
  language: CodeLanguage,
  compiled: Compiled,
): Promise<void> {
  const byName = new Map<QueryName, CodeQuery>();
  for (const [name, source] of Object.entries(QUERIES[family(language)])) {
    if (source === "") continue;
    // oxlint-disable-next-line no-await-in-loop -- se compilan una vez, en orden fijo
    byName.set(name as QueryName, await code.query(language, source));
  }
  compiled.set(language, byName);
}

/** Reglas de llamadas por lenguaje y nombre resuelto. */
const CALLS_BY_LANGUAGE: ReadonlyMap<CodeLanguage, ReadonlyMap<string, CallRule[]>> = new Map(
  CODE_LANGUAGES.map((language) => {
    const byCallee = new Map<string, CallRule[]>();
    for (const rule of CALL_RULES.filter((r) => r.languages.includes(language))) {
      for (const callee of rule.callees)
        byCallee.set(callee, [...(byCallee.get(callee) ?? []), rule]);
    }
    return [language, byCallee];
  }),
);

/** Avisos de un archivo ya parseado, en orden de línea. */
export function codeHits(
  file: CodeFile,
  root: SyntaxNode,
  queries: Compiled,
  code: CodeParser,
  /** Aquí van las claves que vienen de otro archivo. */
  pending: PendingKey[] = [],
): Hit[] {
  const byName = queries.get(file.language);
  if (!byName) return [];
  const run = (name: QueryName): Capture[][] => {
    const query = byName.get(name);
    return query ? code.matches(query, root, file.deadline) : [];
  };
  const bindings = resolveFileImports(family(file.language), run("imports"), {
    modules: TRACKED_MODULES,
  });
  const python = family(file.language) === "python";
  const hits: Hit[] = [];
  const hit = (
    rule: Pick<CallRule, "id" | "severity" | "message">,
    node: SyntaxNode,
    value?: SyntaxNode,
  ) =>
    hits.push({
      owner: file.owner,
      ruleId: rule.id,
      severity: rule.severity,
      message: rule.message,
      path: file.file.path,
      line: node.startPosition.row + 1,
      patch: value && patchFor(value),
    });

  const keys = new KeyFinder(root, family(file.language));
  const isSample = isSampleFile(file.file);
  const keyHit = (
    rule: KeyRule,
    key: KeySource | undefined,
    { isDevelopment = isDevelopmentFile(file.file), isSetting = false } = {},
  ) => {
    if (key === undefined || isSample) return;
    if (key.kind === "imported") {
      pending.push({ file, rule, key, isDevelopment });
      return;
    }
    if (isInlineTest(key.node)) return;
    const {
      id: ruleId,
      severity,
      message,
    } = key.kind === "fixed" ? rule : FALLBACK_KEY_RULES[rule.id];
    hits.push({
      owner: file.owner,
      ...(isDevelopment ? DEVELOPMENT_KEY : { ruleId, severity, message }),
      path: file.file.path,
      line: lineOf(key.node),
      isSetting,
    });
  };

  const callRules = CALLS_BY_LANGUAGE.get(file.language);
  for (const match of run("calls")) {
    const fn = captureNode(match, "function") ?? captureNode(match, "method");
    const args = captureNode(match, "args");
    if (!fn || !args || !callRules) continue;
    const callee = resolveName(calledName(match), bindings);
    if (callee === undefined) continue;
    for (const rule of callRules.get(callee) ?? []) {
      if (isKeyRule(rule)) {
        if (!isInlineTest(fn)) keyHit(rule, keyOf(rule.check, args, keys));
      } else if (checkCall(rule.check, args, python)) hit(rule, fn, flagValue(rule.check, args));
    }
  }

  for (const match of run("assignments")) {
    const left = captureNode(match, "left");
    const value = captureNode(match, "value");
    if (!left || !value) continue;
    if (python) {
      if (DJANGO_INSECURE_SETTINGS.has(left.text)) {
        // El nombre viene de la lista propia: no es texto libre del repo.
        hit(
          { ...DJANGO_RULE, message: `Cookie de Django sin protección: ${left.text} = False` },
          left,
          value,
        );
      }
      continue;
    }
    const target = dottedName(left);
    for (const rule of ASSIGNMENT_RULES.filter((r) => r.target === target)) {
      if (checkAssignment(rule.check, value)) hit(rule, left, value);
    }
  }

  for (const match of run("false-options")) {
    const key = captureText(match, "key");
    const node = captureNode(match, "key");
    if (key === undefined || !node) continue;
    for (const rule of FALSE_OPTION_RULES.filter((r) => r.key === unquote(key))) {
      hit(rule, node, captureNode(match, "value"));
    }
  }

  for (const match of run("true-fields")) {
    const key = captureText(match, "key");
    const node = captureNode(match, "key");
    if (key === undefined || !node) continue;
    for (const rule of TRUE_FIELD_RULES.filter((r) => r.key === key)) {
      hit(rule, node, captureNode(match, "value"));
    }
  }

  const usesJjwt = file.language === "java" && JJWT_IMPORT.test(root.text);
  for (const match of run("patterns")) {
    if (captureNode(match, "_jjwt") && !usesJjwt) continue;
    const imported = captureText(match, "_import");
    if (imported !== undefined && !KEY_MODULES.has(bindings.get(imported) ?? "")) continue;
    for (const { name, node } of match) {
      const keyRule = Object.hasOwn(KEY_CAPTURES, name) ? KEY_CAPTURES[name] : undefined;
      if (keyRule) {
        const owner = captureText(match, "_class") ?? "";
        if (!isSessionKey(captureText(match, "_name"), file, root, bindings)) continue;
        if (TEST_CLASS.test(owner) || isInlineTest(node)) continue;
        const isDevelopment = DEVELOPMENT_CLASS.test(owner) || isDevelopmentFile(file.file);
        const isSetting = python && node.parent?.parent?.parent?.type === "module";
        keyHit(keyRule, keys.find(node), { isDevelopment, isSetting });
        continue;
      }
      const rule = Object.hasOwn(PATTERN_RULES, name) ? PATTERN_RULES[name] : undefined;
      if (rule) hit(rule, node);
    }
  }

  return withoutRepeatedKeys(hits).toSorted(
    (a, b) => (a.line ?? 0) - (b.line ?? 0) || compare(a.ruleId, b.ruleId),
  );
}

/** Un nombre tan común solo cuenta en su sitio: `SECRET_KEY` en unos ajustes, `secret_key` con Flask. */
function isSessionKey(
  name: string | undefined,
  { file }: CodeFile,
  root: SyntaxNode,
  bindings: ReadonlyMap<string, string>,
): boolean {
  if (name === "SECRET_KEY") {
    return isSettingsPath(file.path) || /^(?:INSTALLED_APPS|ROOT_URLCONF)\b/m.test(root.text);
  }
  return name !== "secret_key" || [...bindings.values()].some((v) => v.split(".")[0] === "flask");
}

type KeyCheck = Extract<CallCheck, { kind: "signing-key" | "session-option" }>;

const isKeyRule = (rule: CallRule): rule is CallRule & { id: KeyRuleId; check: KeyCheck } =>
  rule.check.kind === "signing-key" || rule.check.kind === "session-option";

function keyOf(check: KeyCheck, args: SyntaxNode, keys: KeyFinder): KeySource | undefined {
  const positional = positionalArgs(args);
  if (check.kind === "session-option") {
    return positional[0] && keys.option(positional[0], check.option);
  }
  const node =
    positional[check.arg] ??
    (check.keyword === undefined ? undefined : keywordArg(args, check.keyword));
  return node && keys.find(node);
}

/** Valor que da el aviso en una llamada, si está escrito. Si la opción falta, no hay qué cambiar. */
function flagValue(check: CallCheck, args: SyntaxNode): SyntaxNode | undefined {
  if (check.kind === "keyword-false") return keywordArg(args, check.keyword);
  if (check.kind !== "cookie-flag") return undefined;
  const options = positionalArgs(args)[2];
  return options && pairs(options).find(([key]) => objectKey(key) === check.flag)?.[1];
}

function patchFor(value: SyntaxNode): Patch | undefined {
  const text = oppositeOf(value.text);
  return text === undefined ? undefined : { start: value.startIndex, end: value.endIndex, text };
}

/** `a.b.c` de la llamada: `@function`, o `@object.@method` (Java, donde no es un solo nodo). */
function calledName(match: readonly Capture[]): string | undefined {
  const fn = captureNode(match, "function");
  if (fn) return dottedName(fn);
  const object = captureText(match, "object");
  const method = captureText(match, "method");
  return object === undefined || method === undefined ? undefined : `${object}.${method}`;
}

/**
 * Nombre resuelto de `a.b.c`: la primera parte se cambia por lo que dicen los imports. Un nombre
 * importado de otro módulo no cuenta, y un módulo que se sigue (`jsonwebtoken`, `requests`) tiene
 * que venir de un import. El resto (`localStorage`, `res`, `document`) se queda como está.
 */
function resolveName(
  dotted: string | undefined,
  bindings: ReadonlyMap<string, string>,
): string | undefined {
  if (dotted === undefined) return undefined;
  const dot = dotted.indexOf(".");
  const head = dot === -1 ? dotted : dotted.slice(0, dot);
  const rest = dot === -1 ? "" : dotted.slice(dot);
  const bound = bindings.get(head);
  if (bound === "") return undefined;
  if (bound !== undefined) return `${bound}${rest}`;
  return TRACKED_MODULES.has(head) ? undefined : dotted;
}

function checkCall(check: CallCheck, args: SyntaxNode, python: boolean): boolean {
  const positional = positionalArgs(args);
  switch (check.kind) {
    case "token-key": {
      const node = positional[check.arg];
      const text = node ? literalText(node) : undefined;
      return text !== undefined && isTokenName(text);
    }
    // Las lleva `keyOf`.
    case "signing-key":
    case "session-option":
      return false;
    case "cookie-flag":
      return cookieFlagMissing(positional, check.flag, check.whenMissing);
    case "keyword-false":
      return keywordArg(args, check.keyword)?.type === "false";
    case "keyword-dict-false": {
      const value = keywordArg(args, check.keyword);
      return (
        value?.type === "dictionary" &&
        pairs(value).some(([key, v]) => literalText(key) === check.key && v.type === "false")
      );
    }
    case "none-algorithm":
      return python
        ? ["algorithm", "algorithms"].some((k) => allowsNone(keywordArg(args, k)))
        : positional.some(
            (arg) =>
              arg.type === "object" &&
              pairs(arg).some(([key, v]) => isAlgorithmKey(key) && allowsNone(v)),
          );
  }
}

function checkAssignment(
  check: (typeof ASSIGNMENT_RULES)[number]["check"],
  value: SyntaxNode,
): boolean {
  if (check.kind === "token-cookie") {
    const text = literalText(value);
    return text !== undefined && isTokenName(text.split("=")[0] ?? "");
  }
  const text = value.type === "number" ? value.text : literalText(value);
  return text !== undefined && check.values.includes(text);
}

/**
 * Cookie con nombre de token cuyo argumento de opciones (el tercero) pone `flag: false`, o no lo
 * pone (si `whenMissing`). Unas opciones que no son un objeto literal, o con `...`, no se juzgan.
 */
function cookieFlagMissing(
  positional: readonly SyntaxNode[],
  flag: string,
  whenMissing: boolean,
): boolean {
  const name = positional[0] ? literalText(positional[0]) : undefined;
  if (name === undefined || !isTokenName(name)) return false;
  const options = positional[2];
  if (options === undefined) return whenMissing;
  if (options.type !== "object") return false;
  const value = pairs(options).find(([key]) => objectKey(key) === flag)?.[1];
  if (value !== undefined) return value.type === "false";
  const spread = options.namedChildren.some((c) => c?.type === "spread_element");
  return whenMissing && !spread;
}

/** Argumentos por posición (sin comentarios ni argumentos con nombre de Python). */
function positionalArgs(args: SyntaxNode): SyntaxNode[] {
  return args.namedChildren
    .filter(
      (c): c is SyntaxNode => c !== null && c.type !== "comment" && c.type !== "keyword_argument",
    )
    .map(unwrapArgument);
}

/** PHP, C# (`argument`) y Kotlin (`value_argument`) envuelven cada argumento; se mira su valor. */
function unwrapArgument(node: SyntaxNode): SyntaxNode {
  return node.type === "argument" || node.type === "value_argument"
    ? (node.firstNamedChild ?? node)
    : node;
}

/** Valor del argumento con nombre de Python (`verify=False`). */
function keywordArg(args: SyntaxNode, keyword: string): SyntaxNode | undefined {
  for (const child of args.namedChildren) {
    if (child?.type !== "keyword_argument") continue;
    if (child.childForFieldName("name")?.text === keyword) {
      return child.childForFieldName("value") ?? undefined;
    }
  }
  return undefined;
}

/** Pares clave-valor de un objeto de JS o un diccionario de Python. */
function pairs(node: SyntaxNode): [SyntaxNode, SyntaxNode][] {
  const out: [SyntaxNode, SyntaxNode][] = [];
  for (const child of node.namedChildren) {
    if (child?.type !== "pair") continue;
    const key = child.childForFieldName("key");
    const value = child.childForFieldName("value");
    if (key && value) out.push([key, value]);
  }
  return out;
}

function objectKey(key: SyntaxNode): string | undefined {
  if (key.type === "property_identifier") return key.text;
  return literalText(key);
}

function isAlgorithmKey(key: SyntaxNode): boolean {
  const name = objectKey(key);
  return name === "algorithm" || name === "algorithms";
}

/** `"none"`, o una lista que lo contiene. */
function allowsNone(node: SyntaxNode | undefined): boolean {
  if (!node) return false;
  if (node.type === "array" || node.type === "list") {
    return node.namedChildren.some((c) => c !== null && isNone(c));
  }
  return isNone(node);
}

function isNone(node: SyntaxNode): boolean {
  return isPlainString(node) && literalText(node)?.toLowerCase() === "none";
}

// ---------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------

function toResult(
  hits: readonly Hit[],
  source: string,
  limits: CodeLimits,
  diagnostics: Pick<Diagnostics, "warn">,
): LensResult {
  let truncated = false;
  const findings: Finding[] = [];
  const seen = new Set<string>();
  const perNode = new Map<string, number>();
  for (const hit of hits) {
    const key = [hit.owner, hit.ruleId, hit.path ?? "", hit.line ?? 0, hit.message].join("\0");
    if (seen.has(key)) continue;
    seen.add(key);
    const count = perNode.get(hit.owner) ?? 0;
    perNode.set(hit.owner, count + 1);
    if (count === limits.maxFindingsPerNode) {
      diagnostics.warn("code-limit", `${hit.owner}: máximo ${limits.maxFindingsPerNode} hallazgos`);
      truncated = true;
    }
    if (count >= limits.maxFindingsPerNode) continue;
    findings.push({
      nodeId: hit.owner,
      lens: "security",
      severity: hit.severity,
      message: hit.message,
      ruleId: hit.ruleId,
      ...(hit.path === undefined
        ? {}
        : {
            location: {
              repo: source,
              path: hit.path,
              ...(hit.line === undefined ? {} : { line: hit.line }),
            },
          }),
    });
  }
  return { findings, truncated };
}
