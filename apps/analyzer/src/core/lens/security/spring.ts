/**
 * Claves de JWT escritas en la configuración de Spring (ADR-067): `application.properties` y
 * `application.yml`, y sus perfiles. Solo cuentan los nombres que dicen que son la clave de un JWT, y nunca
 * un valor que viene de fuera (`${JWT_SECRET}`). El valor no sale de aquí.
 */
import { yamlEntries } from "@infra-map/override/yaml";
import type { TextFile } from "../../code/scan.ts";
import type { RepoFile } from "../../repo/reader.ts";
import { isSampleFile } from "./keys.ts";
import { DEVELOPMENT_KEY, FALLBACK_KEY_RULES, JWT_KEY_RULE } from "./rules.ts";

const CONFIG_NAME = /^(?:application|bootstrap)(?:-([\w-]+))?\.(?:properties|ya?ml)$/;

/** Perfiles, en el nombre del archivo o en `spring.config.activate.on-profile`. */
const PRODUCTION = /^(?:prod|production|prd|live)\b/i;
const DEVELOPMENT = /^(?:dev|development|local)\b/i;
const TEST = /^(?:test|testing|it|e2e|example|sample|mock)\b/i;

/** Formas de dejar una clave fuera: cifrada, en un archivo o puesta al construir. */
const ELSEWHERE = /^(?:ENC\(|\{cipher\}|classpath:|file:|@[\w.-]+@$|-----BEGIN (?:RSA )?PUBLIC)/;

/** Un valor anidado de reserva se mira hasta aquí: `${A:${B:x}}`. */
const MAX_NESTING = 5;

export interface SpringKey {
  owner: string;
  path: string;
  dir: string;
  line: number;
  /** Nombre sin separadores: `jwt.secret-key` y `jwt.secretKey` son el mismo para Spring. */
  name: string;
  profile: string;
  /** `none`: el valor viene de fuera. */
  kind: "fixed" | "fallback" | "none";
}

export const isSpringConfig = (file: RepoFile): boolean =>
  CONFIG_NAME.test(file.name) && !isSampleFile(file);

interface Property {
  name: string;
  value: string;
  line: number;
  document: number;
}

export function springKeys({ file, owner, text }: TextFile): SpringKey[] {
  const properties = file.name.endsWith(".properties") ? readProperties(text) : readYaml(text);
  const profiles = new Map<number, string>();
  for (const { name, value, document } of properties) {
    if (/^spring\.(?:config\.activate\.on-profile|profiles)$/.test(name)) {
      profiles.set(document, value);
    }
  }
  const fileProfile = CONFIG_NAME.exec(file.name)?.[1] ?? "";
  return properties
    .filter(({ name }) => isKeyName(name))
    .map(({ name, value, line, document }) => ({
      owner,
      path: file.path,
      dir: file.dir,
      line,
      name: plain(name),
      profile: profiles.get(document) ?? fileProfile,
      kind: kindOf(value),
    }));
}

/** Los avisos. Una clave que el perfil de producción toma de fuera solo queda para desarrollar. */
export function springHits(keys: readonly SpringKey[]) {
  const place = (key: SpringKey) => `${key.dir}\0${key.name}`;
  const replaced = new Set(
    keys.filter((key) => key.kind === "none" && PRODUCTION.test(key.profile)).map(place),
  );
  return keys
    .filter((key) => key.kind !== "none" && !TEST.test(key.profile))
    .map((key) => {
      const { owner, path, line } = key;
      const isProduction = PRODUCTION.test(key.profile);
      if (DEVELOPMENT.test(key.profile) || (!isProduction && replaced.has(place(key)))) {
        return Object.assign({ owner, path, line }, DEVELOPMENT_KEY);
      }
      const { id, severity, message } =
        key.kind === "fixed" ? JWT_KEY_RULE : FALLBACK_KEY_RULES[JWT_KEY_RULE.id];
      return { owner, path, line, ruleId: id, severity, message };
    });
}

const plain = (name: string) => name.replaceAll(/[-_]/g, "").toLowerCase();

/** `jwt.secret`, `app.jwtSecret`, `security.jwt.token.secret-key`, `jwt.signing-key`. */
function isKeyName(name: string): boolean {
  const text = plain(name);
  if (!/jwt|jws/.test(text) || text.includes("public")) return false;
  return /(?:secret|signingkey|signkey|privatekey|secretkey|jwtkey|\.key|base64key)$/.test(text);
}

/** `${A}` viene de fuera, `${A:x}` trae una de reserva y lo demás está escrito. */
function kindOf(value: string, nesting = 0): SpringKey["kind"] {
  const text = value.trim();
  if (text === "" || ELSEWHERE.test(text) || nesting > MAX_NESTING) return "none";
  const start = text.indexOf("${");
  if (start === -1) return "fixed";
  // Mezclado con otro texto, no se sabe cuál es la clave.
  if (start > 0 || !text.endsWith("}")) return "none";
  const colon = text.indexOf(":");
  if (colon === -1) return "none";
  return kindOf(text.slice(colon + 1, -1), nesting + 1) === "none" ? "none" : "fallback";
}

function readProperties(text: string): Property[] {
  const properties: Property[] = [];
  let document = 0;
  for (const [i, raw] of text.split("\n").entries()) {
    const line = raw.trim();
    if (/^[#!]---$/.test(line)) document++;
    if (line === "" || line.startsWith("#") || line.startsWith("!")) continue;
    const separator = line.search(/[=:]/);
    if (separator === -1) continue;
    const name = line.slice(0, separator).trim();
    properties.push({ name, value: line.slice(separator + 1), line: i + 1, document });
  }
  return properties;
}

function readYaml(text: string): Property[] {
  let line = 1;
  let read = 0;
  return yamlEntries(text).map(({ path, value, offset, document }) => {
    for (; read < offset; read++) if (text[read] === "\n") line++;
    return { name: path.join("."), value, line, document };
  });
}
