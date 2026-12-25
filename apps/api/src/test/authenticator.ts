import { createHash, generateKeyPairSync, type KeyObject, randomBytes, sign } from "node:crypto";

import { isoCBOR } from "@simplewebauthn/server/helpers";

// Dispositivo simulado (ADR-054): crea llaves ES256 y firma como lo haría un navegador, para probar
// el login sin huella ni pantalla. Las opciones de cada llamada permiten fabricar respuestas malas.

const FLAG_PRESENT = 0x01;
const FLAG_VERIFIED = 0x04;
const FLAG_BACKUP = 0x08 | 0x10;
const FLAG_KEY_DATA = 0x40;

function b64(value: Uint8Array | string): string {
  return Buffer.from(value).toString("base64url");
}

function sha256(value: Uint8Array | string): Buffer {
  return createHash("sha256").update(value).digest();
}

function uint(value: number, bytes: number): Buffer {
  const buffer = Buffer.alloc(bytes);
  buffer.writeUIntBE(value, 0, bytes);
  return buffer;
}

// Clave pública en COSE: EC2, ES256, P-256, x, y.
function coseKey(publicKey: KeyObject): Uint8Array {
  const { x = "", y = "" } = publicKey.export({ format: "jwk" });
  return isoCBOR.encode(
    new Map<number, number | Uint8Array>([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, new Uint8Array(Buffer.from(x, "base64url"))],
      [-3, new Uint8Array(Buffer.from(y, "base64url"))],
    ]),
  );
}

export interface Tamper {
  readonly origin?: string;
  readonly rpId?: string;
  /** Sin huella, cara ni PIN: solo alguien delante. */
  readonly unverified?: boolean;
  readonly counter?: number;
  /** Declaración con un certificado, que nadie ha pedido. */
  readonly certificate?: Uint8Array;
}

export class Authenticator {
  readonly credentialId = b64(randomBytes(32));
  readonly #keys = generateKeyPairSync("ec", { namedCurve: "P-256" });
  readonly #origin: string;
  #userHandle = "";
  #counter = 0;

  constructor(origin: string) {
    this.#origin = origin;
  }

  #client(type: string, challenge: string, tamper: Tamper): Buffer {
    const origin = tamper.origin ?? this.#origin;
    return Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  }

  #authData(tamper: Tamper, extraFlags: number, extra: Uint8Array): Buffer {
    const rpId = tamper.rpId ?? new URL(this.#origin).hostname;
    const verified = tamper.unverified === true ? 0 : FLAG_VERIFIED;
    const flags = FLAG_PRESENT | FLAG_BACKUP | verified | extraFlags;
    const counter = tamper.counter ?? this.#counter;
    return Buffer.concat([sha256(rpId), uint(flags, 1), uint(counter, 4), extra]);
  }

  #envelope<T>(response: T) {
    return {
      id: this.credentialId,
      rawId: this.credentialId,
      type: "public-key" as const,
      clientExtensionResults: {},
      authenticatorAttachment: "platform" as const,
      response,
    };
  }

  /** `navigator.credentials.create` */
  create(options: { challenge: string; user: { id: string } }, tamper: Tamper = {}) {
    this.#userHandle = options.user.id;
    const id = Buffer.from(this.credentialId, "base64url");
    const keyData = Buffer.concat([
      Buffer.alloc(16),
      uint(id.length, 2),
      id,
      coseKey(this.#keys.publicKey),
    ]);
    const { certificate } = tamper;
    const statement = new Map<string, number | Uint8Array | Uint8Array[]>(
      certificate === undefined
        ? []
        : [
            ["alg", -7],
            ["sig", new Uint8Array(8)],
            ["x5c", [certificate]],
          ],
    );
    const attestation = isoCBOR.encode(
      new Map<string, string | typeof statement | Uint8Array>([
        ["fmt", certificate === undefined ? "none" : "packed"],
        ["attStmt", statement],
        ["authData", new Uint8Array(this.#authData(tamper, FLAG_KEY_DATA, keyData))],
      ]),
    );
    return this.#envelope({
      clientDataJSON: b64(this.#client("webauthn.create", options.challenge, tamper)),
      attestationObject: b64(attestation),
      transports: ["internal", "hybrid"],
    });
  }

  /** `navigator.credentials.get` */
  get(options: { challenge: string }, tamper: Tamper = {}) {
    this.#counter += 1;
    const client = this.#client("webauthn.get", options.challenge, tamper);
    const authData = this.#authData(tamper, 0, new Uint8Array());
    const signed = Buffer.concat([authData, sha256(client)]);
    return this.#envelope({
      clientDataJSON: b64(client),
      authenticatorData: b64(authData),
      signature: b64(sign("sha256", signed, this.#keys.privateKey)),
      userHandle: this.#userHandle,
    });
  }
}
