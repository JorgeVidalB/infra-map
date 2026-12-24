import type { Role } from "../api/parse.ts";

export const ROLE_NAMES: Record<Role, string> = {
  owner: "Dueño",
  editor: "Editor",
  viewer: "Lector",
};
