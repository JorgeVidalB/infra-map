import { sameAnalyzer } from "@infra-map/graph-schema/compare";
import { enginesIn } from "@infra-map/graph-schema/databases";
import { reportCard } from "@infra-map/graph-schema/report-cards";

import {
  type DeliveryContent,
  type DeliveryFacts,
  type DeliveryPart,
  MAX_PARTS,
  MAX_PROBLEMS,
} from "./delivery.ts";

// Qué cambió desde otra entrega (ADR-065, E1–E8). Compara lo que dicen los dos informes, no sus mapas: el
// anterior puede haberse borrado. Se guarda con la entrega, así que tampoco depende de la otra.

type Problem = DeliveryFacts["report"]["problems"][number];
type ProblemName = Omit<Problem, "placeCount" | "why">;

export interface PartChanges {
  readonly added: string[];
  readonly removed: string[];
  readonly renamed: { readonly from: string; readonly to: string }[];
}

export interface DeliveryChanges {
  /** Con qué entrega se compara. */
  readonly version: number;
  readonly createdAt: string;
  readonly parts: PartChanges;
  readonly services: PartChanges;
  readonly databases: PartChanges;
  readonly problems: {
    readonly added: ProblemName[];
    /** Nunca «arreglados»: también dejan de salir si se borró el archivo o no se pudo leer (E4). */
    readonly gone: ProblemName[];
    /** Estaban en la otra, y la última revisión los descartó: el mapa los sigue dando (ADR-070). */
    readonly discarded?: ProblemName[];
    /** Siguen, en más o en menos lugares. */
    readonly moved: (ProblemName & {
      readonly from: number;
      readonly to: number;
    })[];
  };
  /** Los títulos de las tareas que ya estaban hechas entonces. */
  readonly doneBefore: string[];
  /** Si los dos mapas se hicieron con las mismas reglas; `null` si no se sabe (E7). */
  readonly sameAnalyzer: boolean | null;
  /** Se pudo comparar todo: ningún análisis se cortó ni hay una lista recortada. */
  readonly complete: boolean;
}

export interface EarlierDelivery {
  readonly version: number;
  readonly createdAt: string;
  readonly content: DeliveryContent;
}

const NO_CHANGES: PartChanges = { added: [], removed: [], renamed: [] };

const twinKey = ({ kind, name }: DeliveryPart) => JSON.stringify([kind, name]);

/** Las de `list` que no están en `other`. Una con el mismo nombre y tipo solo cambió de carpeta. */
function missing(list: readonly DeliveryPart[], other: readonly DeliveryPart[]): DeliveryPart[] {
  const ids = new Set(other.map(({ id }) => id));
  const twins = new Set(other.map(twinKey));
  return list.filter((part) => !ids.has(part.id) && !twins.has(twinKey(part)));
}

function compareParts(before: readonly DeliveryPart[], after: readonly DeliveryPart[]) {
  const names = new Map(before.map(({ id, name }) => [id, name]));
  return {
    added: missing(after, before).map(({ name }) => name),
    removed: missing(before, after).map(({ name }) => name),
    renamed: after.flatMap(({ id, name }) => {
      const from = names.get(id);
      return from === undefined || from === name ? [] : [{ from, to: name }];
    }),
  };
}

const enginesOf = ({ name, tech }: DeliveryPart) => enginesIn([name, ...tech]);

/**
 * Las bases de datos de `list` que seguro que no estaban en `other` (ADR-070). La misma puede salir con otro nombre: dibujada en un
 * mapa y deducida del código en el otro. Ante la duda, no es nueva: se compara qué base de datos es.
 */
function newDatabases(list: DeliveryFacts, other: DeliveryFacts): string[] {
  const missingHere = missing(list.databases, other.databases);
  // Había tablas sin saber de qué base de datos eran.
  if (other.databases.length === 0 && other.tableCount > 0) return [];
  // Una sin nombre conocido que ya no sale puede ser cualquiera de estas.
  const unknown = missing(other.databases, list.databases).some(
    (part) => enginesOf(part).length === 0,
  );
  if (unknown) return [];
  const known = new Set(other.databases.flatMap(enginesOf));
  return missingHere
    .filter((part) => {
      const engines = enginesOf(part);
      return engines.length === 0
        ? other.databases.length === 0
        : !engines.some((engine) => known.has(engine));
    })
    .map((part) =>
      enginesIn([part.name]).length > 0 ? part.name : (enginesOf(part)[0] ?? part.name),
    );
}

const compareDatabases = (before: DeliveryFacts, after: DeliveryFacts): PartChanges => ({
  ...compareParts(before.databases, after.databases),
  added: newDatabases(after, before),
  removed: newDatabases(before, after),
});

const problemKey = ({ ruleId, message }: Problem) =>
  JSON.stringify(ruleId === null ? [null, message] : [ruleId]);

/** Con el título de ese día: una entrega guardada no cambia. */
function describe({ ruleId, level, message, title }: Problem): ProblemName {
  const name = title ?? reportCard(ruleId ?? undefined)?.title;
  return { ruleId, level, message, ...(name !== undefined && { title: name }) };
}

function compareProblems(
  before: readonly Problem[],
  after: readonly Problem[],
  dropped: readonly Problem[],
): DeliveryChanges["problems"] {
  const old = new Map(before.map((problem) => [problemKey(problem), problem]));
  const current = new Set(after.map(problemKey));
  const discarded = new Set(dropped.map(problemKey));
  const missingNow = before.filter((problem) => !current.has(problemKey(problem)));
  return {
    added: after.filter((problem) => !old.has(problemKey(problem))).map(describe),
    gone: missingNow.filter((problem) => !discarded.has(problemKey(problem))).map(describe),
    discarded: missingNow.filter((problem) => discarded.has(problemKey(problem))).map(describe),
    moved: after.flatMap((problem) => {
      const from = old.get(problemKey(problem))?.placeCount ?? problem.placeCount;
      const to = problem.placeCount;
      return from === to ? [] : [Object.assign(describe(problem), { from, to })];
    }),
  };
}

/** Una lista recortada no se compara: lo que falta puede estar fuera de ella. */
const fits = (max: number, ...lists: (readonly unknown[])[]) =>
  lists.every((list) => list.length < max);

export function changesSince(
  { version, createdAt, content }: EarlierDelivery,
  after: DeliveryFacts,
): DeliveryChanges {
  const before = content.facts;
  const compare = (key: "parts" | "services") =>
    fits(MAX_PARTS, before[key], after[key]) ? compareParts(before[key], after[key]) : NO_CHANGES;
  const problemsFit = fits(MAX_PROBLEMS, before.report.problems, after.report.problems);
  return {
    version,
    createdAt,
    parts: compare("parts"),
    services: compare("services"),
    databases: fits(MAX_PARTS, before.databases, after.databases)
      ? compareDatabases(before, after)
      : NO_CHANGES,
    problems: problemsFit
      ? compareProblems(
          before.report.problems,
          after.report.problems,
          after.lastReview?.discarded ?? [],
        )
      : { added: [], gone: [], discarded: [], moved: [] },
    doneBefore: content.tasks.filter(({ state }) => state === "done").map(({ title }) => title),
    sameAnalyzer: sameAnalyzer(before.analyzerVersion, after.analyzerVersion) ?? null,
    complete:
      problemsFit &&
      [before, after].every(
        ({ coverage, parts, services, databases }) =>
          coverage?.complete === true && fits(MAX_PARTS, parts, services, databases),
      ),
  };
}
