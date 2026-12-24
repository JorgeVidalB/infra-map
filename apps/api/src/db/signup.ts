import type { VerifiedKey } from "../auth/webauthn.ts";
import { DomainError } from "../domain/errors.ts";
import { type Db, violatedConstraint } from "./database.ts";
import { readInvitation, redeemInvitation } from "./invitations.ts";
import { insertPasskey } from "./passkeys.ts";
import { replaceCodes } from "./recovery.ts";
import { appUser } from "./schema.ts";
import { withScope } from "./scope.ts";

// Alta con una invitación (ADR-054, P1): persona, llave, códigos y acceso, o nada.

export async function signUp(
  db: Db,
  request: {
    userId: string;
    name: string | undefined;
    invitationSecret: string;
    keyName: string;
    key: VerifiedKey;
  },
): Promise<{ workspaceId: string; recoveryCodes: string[] }> {
  const { userId, name, key, keyName } = request;
  const received = await readInvitation(db, request.invitationSecret);
  const workspaceId = received.workspace.id;
  try {
    const recoveryCodes = await withScope(db, { userId, workspaceId }, async (tx) => {
      await tx.insert(appUser).values({ id: userId, email: received.email, name: name ?? null });
      await insertPasskey(tx, userId, keyName, key);
      await redeemInvitation(tx, received, userId);
      return replaceCodes(tx, userId);
    });
    return { workspaceId, recoveryCodes };
  } catch (error) {
    if (violatedConstraint(error) === "passkey_credential_id_key") {
      throw new DomainError("already_exists");
    }
    throw error;
  }
}
