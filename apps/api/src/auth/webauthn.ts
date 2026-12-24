import {
  type AuthenticationResponseJSON,
  generateAuthenticationOptions,
  generateRegistrationOptions,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from "@simplewebauthn/server";
import {
  decodeAttestationObject,
  isoBase64URL,
  isoUint8Array,
} from "@simplewebauthn/server/helpers";

import { CHALLENGE_MINUTES } from "../domain/limits.ts";

// Llaves de acceso (ADR-054). El único sitio que importa `@simplewebauthn/server`. Toda respuesta
// que no se pueda verificar da `undefined`: el motivo no sale de aquí.

const RP_NAME = "Infra Map";
const TIMEOUT_MS = CHALLENGE_MINUTES * 60_000;
// EdDSA, ES256 y RS256: lo que firman los dispositivos actuales.
const ALGORITHMS = [-8, -7, -257];

/** Una llave guardada: el identificador y la clave pública van en base64url. */
export interface StoredKey {
  readonly credentialId: string;
  readonly publicKey: string;
  readonly counter: number;
  readonly transports: readonly string[];
}

export interface VerifiedKey extends StoredKey {
  readonly backedUp: boolean;
}

function rpId(webOrigin: string): string {
  return new URL(webOrigin).hostname;
}

// La respuesta trae la persona como los bytes de su id.
function userHandle(userId: string): string {
  return isoBase64URL.fromUTF8String(userId);
}

/** Lo que pide el navegador para crear una llave que sirva para entrar sin escribir nada. */
export function creationOptions(
  webOrigin: string,
  request: { challenge: string; userId: string; email: string; existing: readonly StoredKey[] },
): Promise<PublicKeyCredentialCreationOptionsJSON> {
  return generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: rpId(webOrigin),
    userID: isoUint8Array.fromUTF8String(request.userId),
    userName: request.email,
    challenge: isoBase64URL.toBuffer(request.challenge),
    timeout: TIMEOUT_MS,
    attestationType: "none",
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
    supportedAlgorithmIDs: ALGORITHMS,
    excludeCredentials: request.existing.map((key) => ({
      id: key.credentialId,
      transports: [...key.transports],
    })),
  });
}

/** Lo que pide el navegador para entrar. Sin lista de llaves: elige la persona en su dispositivo. */
export function requestOptions(
  webOrigin: string,
  challenge: string,
): Promise<PublicKeyCredentialRequestOptionsJSON> {
  return generateAuthenticationOptions({
    rpID: rpId(webOrigin),
    challenge: isoBase64URL.toBuffer(challenge),
    timeout: TIMEOUT_MS,
    userVerification: "required",
  });
}

// La librería descarga la lista de revocación que diga el certificado de la llave, y ese certificado
// lo manda quien llama: podría hacer que la API abra cualquier dirección (SSRF). No pedimos
// certificados, así que se rechazan antes de verificar.
function hasCertificate(response: RegistrationResponseJSON): boolean {
  const attestation = decodeAttestationObject(
    isoBase64URL.toBuffer(response.response.attestationObject),
  );
  const format = attestation.get("fmt");
  if (format === "none") return false;
  return format !== "packed" || attestation.get("attStmt").get("x5c") !== undefined;
}

export async function verifyCreation(
  webOrigin: string,
  challenge: string,
  response: RegistrationResponseJSON,
): Promise<VerifiedKey | undefined> {
  try {
    if (hasCertificate(response)) return undefined;
    const { verified, registrationInfo } = await verifyRegistrationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: webOrigin,
      expectedRPID: rpId(webOrigin),
      requireUserVerification: true,
      supportedAlgorithmIDs: ALGORITHMS,
    });
    if (!verified) return undefined;
    const { credential, credentialBackedUp } = registrationInfo;
    return {
      credentialId: credential.id,
      publicKey: isoBase64URL.fromBuffer(credential.publicKey),
      counter: credential.counter,
      transports: response.response.transports ?? [],
      backedUp: credentialBackedUp,
    };
  } catch {
    return undefined;
  }
}

/** Comprueba la firma con la llave guardada. Devuelve lo que hay que anotar en ella. */
export async function verifyRequest(
  webOrigin: string,
  challenge: string,
  response: AuthenticationResponseJSON,
  key: StoredKey & { readonly userId: string },
): Promise<{ counter: number; backedUp: boolean } | undefined> {
  if (response.response.userHandle !== userHandle(key.userId)) return undefined;
  try {
    const { verified, authenticationInfo } = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: webOrigin,
      expectedRPID: rpId(webOrigin),
      requireUserVerification: true,
      credential: {
        id: key.credentialId,
        publicKey: isoBase64URL.toBuffer(key.publicKey),
        counter: key.counter,
      },
    });
    if (!verified) return undefined;
    return {
      counter: authenticationInfo.newCounter,
      backedUp: authenticationInfo.credentialBackedUp,
    };
  } catch {
    return undefined;
  }
}
