/**
 * Qué dice el informe de lo que se revisó y de lo que no (ADR-067). Lo comparten el informe de la web y la API,
 * que guarda estos textos con cada entrega: cambiarlos aquí no cambia una entrega ya guardada.
 *
 * Sin avisos no se dice «sin problemas»: solo que las reglas actuales no encontraron nada.
 */
import { SCRIPT_LANGUAGE, type HealthSummary, type Light, type Pending } from "./problems.ts";

export const LOOKS_FOR_TITLE = "Qué busca Infra Map";
export const LOOKS_FOR_NOTE = "Solo aplica a lo que use el proyecto.";
export const LOOKS_FOR: readonly string[] = [
  "Claves y contraseñas con formatos conocidos",
  "Pases de acceso (JWT) y cookies de sesión",
  "Claves de JWT escritas en el código o en la configuración de Spring",
  "Claves de sesión de Django, Flask y Express escritas en el código",
  "Conexiones que no comprueban el certificado",
  "Docker, GitHub Actions y migraciones de Django",
];

export const NOT_REVIEWED_TITLE = "Qué no se revisó";
export const NOT_REVIEWED: readonly string[] = [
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
export const NOT_REVIEWED_NOTE = "Esta lista no incluye todo.";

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
  if (pending === "unknown") return `${start}, pero no sabemos qué se revisó`;
  const scripts =
    scriptCount === 0 ? "" : ` · ${plural(scriptCount, "script", "scripts")} sin analizar`;
  return `${start} con las reglas actuales${scripts}`;
}

const QUIET_DETAILS: Readonly<Record<Pending, string>> = {
  none: "No significa que el proyecto sea seguro. Mira abajo qué busca Infra Map y qué no se revisó.",
  code: "No podemos decir que esté bien. Mira abajo qué partes faltan.",
  unfinished: "No podemos decir que esté bien: puede haber problemas que no aparecen aquí.",
  unknown: "No podemos decir que esté bien: el mapa no dice qué partes se revisaron.",
};

export const quietDetail = (pending: Pending): string => QUIET_DETAILS[pending];

/** Lo que dice de la revisión un informe de entrega. */
export interface DeliveryReview {
  /** La frase que va junto a la luz. */
  readonly summary: string;
  readonly looksFor: string[];
  readonly looksForNote: string;
  readonly notReviewed: string[];
  readonly notReviewedNote: string;
  /** El código que falta por analizar. */
  readonly unanalyzed: string[];
}

export interface DeliveryReviewInput {
  readonly light: Light;
  readonly problemCount: number;
  readonly urgentCount: number;
  readonly improvementCount: number;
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

function deliverySummary(input: DeliveryReviewInput): string {
  const { light, problemCount, urgentCount, improvementCount, coverage } = input;
  if (light === "red" || light === "amber") {
    const problems = plural(problemCount, "problema sin resolver", "problemas sin resolver");
    return urgentCount === 0
      ? `Hay ${problems}, ninguno urgente.`
      : `Hay ${problems}, ${plural(urgentCount, "urgente", "urgentes")}.`;
  }
  if (light === "green") {
    const scriptCount = coverage?.scriptCount ?? 0;
    return `${quietTitle({ pending: "none", scriptCount, improvementCount })}. No es una garantía de seguridad.`;
  }
  if (coverage?.complete === true) {
    const start = improvementCount === 0 ? NO_ALERTS : NO_MAJOR_ALERTS;
    return `${start}, pero falta código por analizar.`;
  }
  const pending = coverage === undefined ? "unknown" : "unfinished";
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
    looksFor: [...LOOKS_FOR],
    looksForNote: LOOKS_FOR_NOTE,
    notReviewed: [...NOT_REVIEWED],
    notReviewedNote: NOT_REVIEWED_NOTE,
    unanalyzed: unanalyzed(input.coverage),
  };
}
