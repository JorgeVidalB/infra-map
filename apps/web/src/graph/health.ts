/**
 * La salud de un proyecto en la lista (ADR-064, T9): qué decir de su informe, de sus comprobaciones y de sus
 * tareas, y cuál va antes. Sin una nota: siempre se dice qué falta.
 */
import type { Light } from "@infra-map/graph-schema/problems";

export interface Health {
  projectId: string;
  /** El informe de su último mapa, si se conoce. */
  report: { light: Light; problemCount: number; urgentCount: number } | undefined;
  /** Hay reglas que su último mapa no tuvo (ADR-070). */
  newRules: boolean;
  /** Sin cerrar; las de prioridad alta y las que esperan a que alguien las compruebe. */
  tasks: { open: number; high: number; review: number };
}

export const count = (total: number, one: string, many: string) =>
  `${total} ${total === 1 ? one : many}`;

export const NEW_RULES_TEXT = "Hay reglas nuevas: analízalo de nuevo";

export function reportText({ light, problemCount, urgentCount }: NonNullable<Health["report"]>) {
  if (light === "green") return "Sin avisos con las reglas actuales";
  if (light === "gray") return "Sin avisos, pero falta algo por revisar";
  const problems = count(problemCount, "problema", "problemas");
  return urgentCount === 0
    ? `${problems}, sin urgencia`
    : `${problems}, ${count(urgentCount, "urgente", "urgentes")}`;
}

/** Lo mismo en dos palabras, para una tabla. */
export function shortReportText({
  light,
  problemCount,
  urgentCount,
}: NonNullable<Health["report"]>) {
  if (light === "green") return "Sin avisos";
  if (light === "gray") return "Falta revisar";
  return urgentCount === 0
    ? count(problemCount, "problema", "problemas")
    : count(urgentCount, "urgente", "urgentes");
}

/** Nada si no hay ninguna sin cerrar. */
export function tasksText({ open, high, review }: Health["tasks"]): string | undefined {
  if (open === 0) return undefined;
  if (open === 1) {
    const state = review === 0 ? "sin cerrar" : "por comprobar";
    return `1 tarea ${state}${high === 0 ? "" : ", de prioridad alta"}`;
  }
  // Entre paréntesis, porque son parte del total.
  const some = [
    ...(high === 0 ? [] : [`${high} de prioridad alta`]),
    ...(review === 0 ? [] : [`${review} por comprobar`]),
  ].join(", ");
  return `${open} tareas sin cerrar${some === "" ? "" : ` (${some})`}`;
}

/**
 * Cuánto urge, de más a menos: 0, algo está mal; 1, conviene mirarlo; 2, nada pendiente. `failing`: falla una
 * comprobación, o el mapa no se puede actualizar.
 */
export function urgency(health: Health | undefined, failing: boolean): 0 | 1 | 2 {
  if (failing) return 0;
  if (health === undefined) return 2;
  const { report, tasks } = health;
  if (report?.light === "red" || tasks.high > 0) return 0;
  return report?.light === "amber" || tasks.open > 0 ? 1 : 2;
}
