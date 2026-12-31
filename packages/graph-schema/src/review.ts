/**
 * Qué dice el informe de lo que se revisó y de lo que no (ADR-067). Lo comparten el informe de la web y la API,
 * que guarda estos textos con cada entrega: cambiarlos aquí no cambia una entrega ya guardada.
 *
 * Sin avisos no se dice «sin problemas»: solo que las reglas actuales no encontraron nada.
 */
import { SCRIPT_LANGUAGE, type HealthSummary, type Light, type Pending } from "./problems.ts";
import { scopeOf } from "./scope.ts";

export const LOOKS_FOR_TITLE = "Qué busca Infra Map";
const LOOKS_FOR_NOTE = "Solo aplica a lo que use el proyecto.";
const LOOKS_FOR_UNKNOWN =
  "No consta qué se buscó: el mapa es de antes de que se guardara ese dato.";

export const NOT_REVIEWED_TITLE = "Qué no se revisó";
const NOT_REVIEWED: readonly string[] = [
  "Dependencias con fallos conocidos",
  "Inyección SQL",
  "Permisos: qué puede ver o hacer cada usuario",
  "Lógica de negocio: si la aplicación hace lo que debe",
  "Claves escritas en otro archivo en PHP, Ruby, Rust, Java, Kotlin y C#",
  "Otras claves y contraseñas escritas sin un formato conocido",
];
/** Lo mismo en una frase, para la pantalla Resumen (ADR-069): si se empieza a revisar algo de aquí, se quita. */
export const NOT_REVIEWED_SHORT =
  "Infra Map no revisa las dependencias con fallos conocidos ni los permisos, entre otras cosas.";
const NOT_REVIEWED_NOTE = "Esta lista no incluye todo.";

export interface ReviewScope {
  /** Lo que se buscó al hacer el mapa, que puede no ser todo lo que Infra Map busca ahora (ADR-070). */
  readonly looksFor: string[];
  readonly looksForNote: string;
  readonly notReviewed: string[];
  readonly notReviewedNote: string;
}

/** Qué se buscó y qué no en un mapa, según sus reglas (`analysis.rules`). */
export function reviewScope(rules: readonly string[] | undefined): ReviewScope {
  const { looksFor, missing } = scopeOf(rules);
  return {
    looksFor,
    looksForNote: rules === undefined ? LOOKS_FOR_UNKNOWN : LOOKS_FOR_NOTE,
    // Sin saber qué se buscó, tampoco se dice que no se buscó.
    notReviewed: [...(rules === undefined ? [] : missing), ...NOT_REVIEWED],
    notReviewedNote: NOT_REVIEWED_NOTE,
  };
}

/** Para quien puede analizarlo otra vez. */
export const OUTDATED_NOTE =
  "A este mapa no se le aplicaron todas las reglas de ahora: puede haber problemas que no salen. Analízalo de nuevo.";

export const UNANALYZED_TITLE = "Código sin analizar";

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

const NO_ALERTS = "Sin avisos";
/** Una mejora también es un aviso, aunque no quite el verde. */
const NO_MAJOR_ALERTS = "Sin avisos importantes";

/** Título del informe sin problemas urgentes ni importantes. */
export function quietTitle({
  pending,
  scriptCount,
  improvementCount,
}: Pick<HealthSummary, "pending" | "scriptCount" | "improvementCount">): string {
  const start = improvementCount === 0 ? NO_ALERTS : NO_MAJOR_ALERTS;
  if (pending === "code") return `${start}, pero queda código sin analizar`;
  if (pending === "unfinished") return `${start}, pero el análisis no terminó`;
  if (pending === "rules") return `${start}, pero falta buscar con las reglas actuales`;
  if (pending === "unknown") return `${start}, pero no sabemos qué se revisó`;
  const scripts =
    scriptCount === 0 ? "" : ` · ${plural(scriptCount, "script", "scripts")} sin analizar`;
  return `${start} con las reglas actuales${scripts}`;
}

const QUIET_DETAILS: Readonly<Record<Pending, string>> = {
  none: "No significa que el proyecto sea seguro. Mira abajo qué busca Infra Map y qué no se revisó.",
  code: "No podemos decir que esté bien. Mira abajo qué partes faltan.",
  unfinished: "No podemos decir que esté bien: puede haber problemas que no aparecen aquí.",
  rules:
    "No podemos decir que esté bien: a este mapa no se le aplicaron todas las reglas de ahora. Analízalo de nuevo.",
  unknown: "No podemos decir que esté bien: el mapa no dice qué partes se revisaron.",
};

export const quietDetail = (pending: Pending): string => QUIET_DETAILS[pending];

/** Lo que dice de la revisión un informe de entrega. */
export interface DeliveryReview extends ReviewScope {
  /** La frase que va junto a la luz. */
  readonly summary: string;
  /** El código que falta por analizar. */
  readonly unanalyzed: string[];
}

export interface DeliveryReviewInput {
  readonly light: Light;
  readonly problemCount: number;
  readonly urgentCount: number;
  readonly improvementCount: number;
  /** Las reglas del mapa. Las entregas antiguas no las llevan. */
  readonly rules?: readonly string[] | undefined;
  /** Qué falta por analizar. Las entregas antiguas no lo dicen: se deduce de `coverage`. */
  readonly pending?: Pending | undefined;
  /** Sin él, el mapa no dice qué partes se revisaron. */
  readonly coverage:
    | {
        readonly complete: boolean;
        /** Lenguajes que no se leen del todo. */
        readonly languages: readonly string[];
        /** Archivos que no se entendieron. */
        readonly fileCount: number;
        /** Las entregas antiguas no lo saben. */
        readonly scriptCount?: number | undefined;
      }
    | undefined;
}

/** La frase de una luz roja o amarilla. */
export function problemsText(problemCount: number, urgentCount: number): string {
  const problems = plural(problemCount, "problema sin resolver", "problemas sin resolver");
  return urgentCount === 0
    ? `Hay ${problems}, ninguno urgente.`
    : `Hay ${problems}, ${plural(urgentCount, "urgente", "urgentes")}.`;
}

function deliverySummary(input: DeliveryReviewInput): string {
  const { light, problemCount, urgentCount, improvementCount, coverage } = input;
  if (light === "red" || light === "amber") {
    return problemsText(problemCount, urgentCount);
  }
  if (light === "green") {
    const scriptCount = coverage?.scriptCount ?? 0;
    if (input.rules === undefined) {
      const start = improvementCount === 0 ? NO_ALERTS : NO_MAJOR_ALERTS;
      return `${start} con las reglas de ese día. No es una garantía de seguridad.`;
    }
    return `${quietTitle({ pending: "none", scriptCount, improvementCount })}. No es una garantía de seguridad.`;
  }
  const pending =
    input.pending ??
    (coverage === undefined ? "unknown" : coverage.complete ? "code" : "unfinished");
  if (pending === "code") {
    const start = improvementCount === 0 ? NO_ALERTS : NO_MAJOR_ALERTS;
    return `${start}, pero falta código por analizar.`;
  }
  return `${quietTitle({ pending, scriptCount: 0, improvementCount })}.`;
}

/** Así llama el analizador a los archivos que preparan la base de datos. */
const MIGRATIONS = "SQL (migraciones)";

function unanalyzed(coverage: DeliveryReviewInput["coverage"]): string[] {
  if (coverage === undefined) return ["El análisis no dice qué partes se revisaron."];
  const { complete, languages, fileCount, scriptCount } = coverage;
  const others = languages.filter((name) => name !== MIGRATIONS && name !== SCRIPT_LANGUAGE);
  const scripts =
    scriptCount === undefined
      ? "Scripts auxiliares (.sh) sin analizar."
      : `${plural(scriptCount, "script auxiliar", "scripts auxiliares")} (.sh) sin analizar.`;
  return [
    ...(complete ? [] : ["El análisis se cortó antes de terminar."]),
    ...(languages.includes(MIGRATIONS)
      ? ["No revisamos a fondo los archivos que preparan la base de datos."]
      : []),
    ...(others.length > 0
      ? [
          `No revisamos a fondo ${plural(others.length, "lenguaje", "lenguajes")} de programación. Está en el anexo técnico.`,
        ]
      : []),
    ...(languages.includes(SCRIPT_LANGUAGE) ? [scripts] : []),
    ...(fileCount > 0
      ? [`${plural(fileCount, "archivo", "archivos")} que no pudimos entender.`]
      : []),
  ];
}

export function deliveryReview(input: DeliveryReviewInput): DeliveryReview {
  return {
    summary: deliverySummary(input),
    ...reviewScope(input.rules),
    unanalyzed: unanalyzed(input.coverage),
  };
}
