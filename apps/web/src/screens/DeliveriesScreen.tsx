/** Las entregas de un proyecto (ADR-065): prepararlas, verlas, imprimirlas y borrarlas. */
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { ApiClient } from "../api/client.ts";
import {
  DELIVERY_NAME_MAX,
  DELIVERY_TEXT_MAX,
  MAX_DELIVERY_SITES,
  MAX_DELIVERY_TASKS,
  type Delivery,
  type DeliveryContent,
  type DeliveryPreview,
  type DeliveryTexts,
} from "../api/parse-deliveries.ts";
import type { Task } from "../api/parse.ts";
import { DeliveryReport } from "../components/DeliveryReport.tsx";
import {
  ConfirmButton,
  ErrorText,
  Field,
  formatDate,
  INPUT,
  Loaded,
  Panel,
  PRIMARY,
  SECONDARY,
  useAction,
  useResource,
} from "../components/ui.tsx";
import { safeUrl } from "../graph/safe-url.ts";
import { TASK_STATE_NAMES } from "./task-states.ts";

interface ProjectProps {
  client: ApiClient;
  workspaceId: string;
  projectId: string;
}

const EMPTY: DeliveryTexts = { intro: "", sites: [], support: "", warranty: "", urgentReason: "" };

/**
 * Las tareas que ya estaban en la última entrega y no salieron en ella: no vuelven a salir solas. Una entrega
 * solo guarda los títulos, así que una tarea con otro título también cuenta; por eso se dice al lado.
 */
function leftOut(
  tasks: readonly Task[],
  last: { createdAt: Date; content: DeliveryContent } | undefined,
): ReadonlySet<string> {
  if (last === undefined) return new Set();
  const shown = new Set(last.content.tasks.map((task) => task.title));
  return new Set(
    tasks
      .filter((task) => task.createdAt <= last.createdAt && !shown.has(task.title))
      .map((task) => task.id),
  );
}

/** La lista y, para un dueño, el botón de preparar otra. */
export function DeliveriesScreen({
  client,
  workspaceId,
  projectId,
  projectName,
  canDeliver,
  renderLink,
  onSaved,
  children,
}: ProjectProps & {
  projectName: string;
  canDeliver: boolean;
  renderLink: (delivery: Delivery, content: ReactNode) => ReactNode;
  onSaved: (deliveryId: string) => void;
  /** Lo que va debajo de la lista; no sale mientras se prepara una. */
  children?: ReactNode;
}) {
  const load = useCallback(
    () => client.deliveries(workspaceId, projectId),
    [client, workspaceId, projectId],
  );
  const { result, reload } = useResource(load);
  const { busy, error, run } = useAction();
  const [preparing, setPreparing] = useState(false);
  const project = { client, workspaceId, projectId };
  const remove = async (id: string) => {
    if (await run(() => client.deleteDelivery(workspaceId, projectId, id))) reload();
  };
  if (preparing && result?.ok) {
    return (
      <PrepareDelivery
        {...project}
        projectName={projectName}
        last={result.value[0]}
        onSaved={onSaved}
        onCancel={() => setPreparing(false)}
      />
    );
  }
  return (
    <>
      <Panel title={`Entregas de ${projectName}`}>
        <p className="text-sm text-muted">
          Un informe para el cliente con lo que se entrega, qué servicios usa y qué queda pendiente.
          Cada entrega se guarda como está ese día y no cambia después.
        </p>
        <Loaded result={result}>
          {(deliveries) =>
            deliveries.length === 0 ? (
              <p className="text-sm">Todavía no hay ninguna.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {deliveries.map((delivery) => (
                  <li
                    key={delivery.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line p-3 text-sm"
                  >
                    <span className="min-w-0 break-words">
                      {renderLink(delivery, `Versión ${delivery.version}`)}
                      <span className="block text-xs text-muted">
                        {[formatDate(delivery.createdAt), delivery.author]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    {canDeliver && (
                      <ConfirmButton
                        label="Borrar"
                        target={`la versión ${delivery.version}`}
                        disabled={busy}
                        onConfirm={() => void remove(delivery.id)}
                      />
                    )}
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
        <ErrorText error={error} />
        {canDeliver && result?.ok && (
          <button
            type="button"
            className={`${PRIMARY} self-start`}
            onClick={() => setPreparing(true)}
          >
            Preparar entrega
          </button>
        )}
      </Panel>
      {children}
    </>
  );
}

/** Carga lo que dice el mapa, las tareas y los textos de la última entrega, y abre el formulario. */
function PrepareDelivery({
  last,
  onCancel,
  ...props
}: ProjectProps & {
  projectName: string;
  last: Delivery | undefined;
  onSaved: (deliveryId: string) => void;
  onCancel: () => void;
}) {
  const { client, workspaceId, projectId } = props;
  const lastId = last?.id;
  const load = useCallback(async () => {
    const [tasks, previous] = await Promise.all([
      client.tasks(workspaceId, projectId),
      lastId === undefined ? undefined : client.delivery(workspaceId, projectId, lastId),
    ]);
    if (!tasks.ok) return tasks;
    if (previous && !previous.ok) return previous;
    // El motivo era de los problemas de entonces.
    const texts = previous ? { ...previous.value.content.texts, urgentReason: "" } : EMPTY;
    const offered = tasks.value.filter((task) => task.state !== "discarded");
    const value = {
      tasks: offered,
      texts,
      name: previous?.value.content.projectName,
      skipped: leftOut(offered, previous?.value),
    };
    return { ok: true as const, value };
  }, [client, workspaceId, projectId, lastId]);
  const { result } = useResource(load);
  const loadFacts = useCallback(
    () => client.previewDelivery(workspaceId, projectId),
    [client, workspaceId, projectId],
  );
  const { result: preview, refresh } = useResource(loadFacts);
  const back = (
    <button type="button" className={`${SECONDARY} self-start`} onClick={onCancel}>
      Cancelar
    </button>
  );
  if (!result?.ok || !preview?.ok) {
    return (
      <Panel title="Preparar entrega">
        {preview && !preview.ok && preview.error === "not_found" ? (
          <p className="text-sm">
            Este proyecto todavía no tiene mapa. Analízalo primero: el informe sale de ahí.
          </p>
        ) : (
          <Loaded result={result?.ok ? preview : result}>{() => null}</Loaded>
        )}
        {back}
      </Panel>
    );
  }
  return (
    <DeliveryForm
      {...props}
      {...preview.value}
      tasks={result.value.tasks}
      initial={result.value.texts}
      initialName={result.value.name ?? props.projectName}
      skipped={result.value.skipped}
      onReloadMap={refresh}
      cancel={back}
    />
  );
}

/** Una dirección por línea. */
const splitSites = (value: string) => [
  ...new Set(
    value
      .split("\n")
      .map((site) => site.trim())
      .filter((site) => site !== ""),
  ),
];

function LongField({
  label,
  hint,
  value,
  required = false,
  onChange,
}: {
  label: string;
  hint: string;
  value: string;
  required?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <Field label={label}>
      <textarea
        rows={3}
        maxLength={DELIVERY_TEXT_MAX}
        placeholder={hint}
        required={required}
        className={INPUT}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </Field>
  );
}

function DeliveryForm({
  client,
  workspaceId,
  projectId,
  analysisId,
  facts,
  comparisons,
  tasks,
  initial,
  initialName,
  skipped,
  onReloadMap,
  onSaved,
  cancel,
}: ProjectProps &
  DeliveryPreview & {
    tasks: Task[];
    initial: DeliveryTexts;
    initialName: string;
    /** Las que no salieron en la última entrega. */
    skipped: ReadonlySet<string>;
    onReloadMap: () => void;
    onSaved: (deliveryId: string) => void;
    cancel: ReactNode;
  }) {
  const { busy, error, run } = useAction();
  const [texts, setTexts] = useState(initial);
  /** El mapa con el que se intentó guardar: al cargar otro, su aviso ya no vale. */
  const [triedMap, setTriedMap] = useState<string | undefined>(undefined);
  const [name, setName] = useState(initialName);
  // La última, de entrada; vacío, con ninguna.
  const [sinceId, setSinceId] = useState(comparisons[0]?.id ?? "");
  const [siteText, setSiteText] = useState(initial.sites.join("\n"));
  const [chosen, setChosen] = useState<ReadonlySet<string>>(
    () =>
      new Set(
        tasks
          .map((task) => task.id)
          .filter((id) => !skipped.has(id))
          .slice(0, MAX_DELIVERY_TASKS),
      ),
  );
  const set = (key: keyof DeliveryTexts) => (value: string) =>
    setTexts((now) => ({ ...now, [key]: value }));
  const sites = splitSites(siteText);
  const wrongSite = sites.find((site) => safeUrl(site) === undefined);
  const since = comparisons.find(({ id }) => id === sinceId);
  const isOutdated = error === "map_outdated" && triedMap === analysisId;
  const isUrgent = facts.report.urgentCount > 0;
  const chosenTasks = tasks.filter((task) => chosen.has(task.id));
  const projectName = name.trim();
  const ready =
    projectName !== "" &&
    wrongSite === undefined &&
    sites.length <= MAX_DELIVERY_SITES &&
    chosenTasks.length <= MAX_DELIVERY_TASKS &&
    (!isUrgent || texts.urgentReason.trim() !== "");
  const complete = { ...texts, sites };
  const toggle = (id: string) =>
    setChosen((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!ready) return;
    setTriedMap(analysisId);
    const taskIds = chosenTasks.map((task) => task.id);
    const saved = await run(() =>
      client.createDelivery(workspaceId, projectId, {
        analysisId,
        projectName,
        texts: complete,
        taskIds,
        sinceId: since?.id,
      }),
    );
    if (saved) onSaved(saved.id);
  };
  return (
    <>
      <Panel title="Preparar entrega">
        <form onSubmit={(event) => void save(event)} className="flex flex-col gap-4">
          <Field label="Nombre del proyecto en el informe">
            <input
              required
              maxLength={DELIVERY_NAME_MAX}
              autoComplete="off"
              className={INPUT}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <LongField
            label="Qué se entrega"
            hint="Para qué sirve y qué incluye, en pocas frases."
            value={texts.intro}
            onChange={set("intro")}
          />
          <Field label="Direcciones, una por línea">
            <textarea
              rows={2}
              placeholder="https://"
              className={INPUT}
              value={siteText}
              onChange={(event) => setSiteText(event.target.value)}
            />
          </Field>
          {wrongSite !== undefined && (
            <p role="alert" className="text-sm break-all text-err">
              «{wrongSite}» no es una dirección completa: tiene que empezar por https://
            </p>
          )}
          {sites.length > MAX_DELIVERY_SITES && (
            <p role="alert" className="text-sm text-err">
              Como mucho {MAX_DELIVERY_SITES} direcciones.
            </p>
          )}
          {comparisons.length > 0 && (
            <Field label="Decir qué cambió desde">
              <select
                className={INPUT}
                value={sinceId}
                onChange={(event) => setSinceId(event.target.value)}
              >
                {comparisons.map(({ id, changes }) => (
                  <option key={id} value={id}>
                    La versión {changes.version} ({formatDate(changes.createdAt)})
                  </option>
                ))}
                <option value="">Ninguna: no comparar</option>
              </select>
            </Field>
          )}
          <LongField
            label="Soporte"
            hint="A quién escribir y en cuánto tiempo respondes."
            value={texts.support}
            onChange={set("support")}
          />
          <LongField
            label="Garantía"
            hint="Qué cubre y hasta cuándo."
            value={texts.warranty}
            onChange={set("warranty")}
          />
          {isUrgent && (
            <LongField
              label="Por qué se entrega con problemas urgentes (el cliente lo leerá)"
              hint="Qué se ha acordado y cuándo se arreglan."
              value={texts.urgentReason}
              required
              onChange={set("urgentReason")}
            />
          )}
          {tasks.length > 0 && (
            <fieldset className="flex flex-col gap-2 text-sm">
              <legend className="mb-1 font-medium">
                Tareas que salen en el informe (solo su título)
              </legend>
              {tasks.map((task) => (
                <label key={task.id} className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={chosen.has(task.id)}
                    onChange={() => toggle(task.id)}
                  />
                  <span className="min-w-0 break-words">
                    {task.title}
                    <span className="text-muted">
                      {` · ${TASK_STATE_NAMES[task.state].toLowerCase()}`}
                      {skipped.has(task.id) && " · no salió en la entrega anterior"}
                    </span>
                  </span>
                </label>
              ))}
              {chosenTasks.length > MAX_DELIVERY_TASKS && (
                <p role="alert" className="text-err">
                  Como mucho {MAX_DELIVERY_TASKS} tareas.
                </p>
              )}
            </fieldset>
          )}
          <p className="text-sm text-muted">
            No escribas contraseñas ni claves: solo se reconocen algunas. Al guardar, esta entrega
            ya no se puede cambiar.
          </p>
          <span className="flex flex-wrap gap-3">
            <button type="submit" className={PRIMARY} disabled={busy || !ready}>
              Guardar entrega
            </button>
            {cancel}
          </span>
          <ErrorText
            error={error === "map_outdated" && !isOutdated ? undefined : error}
            messages={{
              map_outdated: "hay un mapa más nuevo; cárgalo y revisa otra vez el informe",
              quota_exceeded: "este proyecto ya tiene 20 entregas; borra alguna antes",
            }}
          />
          {isOutdated && (
            <button type="button" className={`${SECONDARY} self-start`} onClick={onReloadMap}>
              Cargar el mapa nuevo
            </button>
          )}
        </form>
      </Panel>
      <DeliveryReport
        content={{
          projectName,
          facts,
          texts: complete,
          tasks: chosenTasks,
          changes: since?.changes,
        }}
      />
    </>
  );
}

/** Una entrega guardada, para leerla o imprimirla. */
export function DeliveryScreen({
  client,
  workspaceId,
  projectId,
  deliveryId,
}: ProjectProps & { deliveryId: string }) {
  const load = useCallback(
    () => client.delivery(workspaceId, projectId, deliveryId),
    [client, workspaceId, projectId, deliveryId],
  );
  const { result } = useResource(load);
  const title = result?.ok
    ? `Entrega ${result.value.version} - ${result.value.content.projectName}`
    : undefined;
  // El navegador propone el título de la página como nombre del PDF.
  useEffect(() => {
    if (title === undefined) return undefined;
    const before = document.title;
    document.title = title;
    return () => {
      document.title = before;
    };
  }, [title]);
  return (
    <Loaded result={result}>
      {(delivery) => (
        <>
          <div className="flex w-full max-w-3xl flex-wrap items-center gap-3 print:hidden">
            <button type="button" className={PRIMARY} onClick={() => window.print()}>
              Imprimir o guardar en PDF
            </button>
            <p className="text-sm text-muted">
              En la ventana de imprimir, elige «Guardar como PDF». Si salen la fecha o la dirección
              de esta página, desmarca «Encabezados y pies de página».
            </p>
          </div>
          <DeliveryReport {...delivery} />
        </>
      )}
    </Loaded>
  );
}
