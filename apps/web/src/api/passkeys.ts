/**
 * Llaves de acceso con la API nativa del navegador (ADR-054): crear una y usarla. La huella, la cara
 * o el PIN no salen del dispositivo; aquí solo llega la respuesta firmada.
 */
import { failed, type ApiResult } from "./errors.ts";

type Options = Record<string, unknown>;

function isSupported(): boolean {
  return (
    typeof PublicKeyCredential === "function" &&
    typeof PublicKeyCredential.parseCreationOptionsFromJSON === "function" &&
    typeof PublicKeyCredential.parseRequestOptionsFromJSON === "function"
  );
}

async function run(ask: () => Promise<Credential | null>): Promise<ApiResult<unknown>> {
  if (!isSupported()) return failed("unsupported");
  try {
    const credential = await ask();
    if (!(credential instanceof PublicKeyCredential)) return failed("cancelled");
    return { ok: true, value: credential.toJSON() };
  } catch (error) {
    // El navegador da el mismo error si la persona cancela o si no hay ninguna llave.
    const name = error instanceof Error ? error.name : "";
    if (name === "InvalidStateError") return failed("already_here");
    return failed(name === "NotSupportedError" ? "unsupported" : "cancelled");
  }
}

export function createPasskey(options: Options): Promise<ApiResult<unknown>> {
  return run(() =>
    navigator.credentials.create({
      publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(
        options as unknown as PublicKeyCredentialCreationOptionsJSON,
      ),
    }),
  );
}

export function askPasskey(options: Options): Promise<ApiResult<unknown>> {
  return run(() =>
    navigator.credentials.get({
      publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(
        options as unknown as PublicKeyCredentialRequestOptionsJSON,
      ),
    }),
  );
}

const SYSTEMS: readonly [RegExp, string][] = [
  [/iPhone/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/Macintosh/, "Mac"],
  [/Windows/, "Windows"],
  [/Linux|CrOS/, "Linux"],
];

/** Nombre que se propone para la llave de este dispositivo. */
export function deviceName(userAgent = navigator.userAgent): string {
  const system = SYSTEMS.find(([pattern]) => pattern.test(userAgent))?.[1];
  return system === undefined ? "Mi dispositivo" : `Mi ${system}`;
}
