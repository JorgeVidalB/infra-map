import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { beforeAll, describe, expect, it } from "vitest";

import { googleIdentity, type VerifyIdentity } from "./identity.ts";

const AUDIENCE = "https://web.example.com";
const ACCOUNT = "analyze-runtime@proyecto-dev.iam.gserviceaccount.com";

type Key = Awaited<ReturnType<typeof generateKeyPair>>["privateKey"];

let google: Key;
let stranger: Key;
let verify: VerifyIdentity;

beforeAll(async () => {
  const pair = await generateKeyPair("RS256");
  google = pair.privateKey;
  stranger = (await generateKeyPair("RS256")).privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: "k1", alg: "RS256" };
  verify = googleIdentity({
    audience: AUDIENCE,
    account: ACCOUNT,
    keys: createLocalJWKSet({ keys: [jwk] }),
  });
});

const now = () => Math.floor(Date.now() / 1000);

function token(claims: Record<string, unknown> = {}, key = google): Promise<string> {
  return new SignJWT({
    iss: "https://accounts.google.com",
    aud: AUDIENCE,
    email: ACCOUNT,
    email_verified: true,
    iat: now(),
    exp: now() + 3600,
    ...claims,
  })
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .sign(key);
}

describe("identidad de los contenedores de análisis", () => {
  it("acepta la cuenta esperada, para este entorno", async () => {
    expect(await verify(await token())).toBe(true);
  });

  it.each<[string, Record<string, unknown>]>([
    ["otra cuenta", { email: "otra@proyecto-dev.iam.gserviceaccount.com" }],
    ["un correo sin verificar", { email_verified: false }],
    ["otro entorno", { aud: "https://otra.example.com" }],
    ["otro emisor", { iss: "https://malo.example" }],
    ["un token caducado", { exp: 1 }],
    ["un token sin caducidad", { exp: undefined }],
  ])("rechaza %s", async (_name, claims) => {
    expect(await verify(await token(claims))).toBe(false);
  });

  it("rechaza otra firma, sin firma y lo que no es un token", async () => {
    expect(await verify(await token({}, stranger))).toBe(false);
    const [, payload] = (await token()).split(".");
    const none = Buffer.from(JSON.stringify({ alg: "none" })).toString("base64url");
    expect(await verify(`${none}.${payload}.`)).toBe(false);
    expect(await verify("nada")).toBe(false);
  });
});
