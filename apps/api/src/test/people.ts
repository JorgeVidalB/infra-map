import { randomUUID } from "node:crypto";

import { appUser } from "../db/schema.ts";
import { createSession } from "../db/sessions.ts";
import type { TestDatabase } from "./db.ts";

export interface Person {
  readonly userId: string;
  readonly email: string;
  /** Secreto de su cookie de sesión. */
  readonly secret: string;
}

/** Una persona con la sesión abierta, sin pasar por el alta. */
export async function newPerson(
  database: TestDatabase,
  email = `${randomUUID()}@example.com`,
): Promise<Person> {
  const userId = randomUUID();
  await database.asOwner((owner) =>
    owner.insert(appUser).values({ id: userId, email, name: "Persona" }),
  );
  return { userId, email, secret: await createSession(database.db, userId) };
}
