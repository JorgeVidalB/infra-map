/** Los informes de revisión de un proyecto (ADR-068): prepararlos, cerrarlos, imprimirlos y borrarlos. */
import {
  buildReviewReport,
  isComplete,
  MAX_REVIEW_ALERTS,
  MAX_REVIEW_FINDINGS,
  missingIn,
  withAlerts,
  type ReviewDraft,
  type ReviewFinding,
} from "@infra-map/graph-schema/review-report";
import { useCallback, useState, type ReactNode } from "react";
import type { ApiClient } from "../api/client.ts";
import type { Review, ReviewWork } from "../api/parse-reviews.ts";
import { plural } from "../components/plural.ts";
import { PrintBar } from "../components/PrintBar.tsx";
import { ReviewSheet } from "../components/ReviewSheet.tsx";
import {
  ConfirmButton,
  ErrorText,
  formatDate,
  Loaded,
  Panel,
  PRIMARY,
  SECONDARY,
  useAction,
  useResource,
} from "../components/ui.tsx";
import { useDraftSaver, type SaveState } from "./review-draft.ts";
import { ChecksEditor, FindingEditor, LineField, TextField } from "./review-fields.tsx";

interface ProjectProps {
  client: ApiClient;
  workspaceId: string;
  projectId: string;
}

/** La lista y, para un dueño, el botón de preparar otro. */
export function ReviewsScreen({
  client,
  workspaceId,
  projectId,
  projectName,
  canReview,
  renderLink,
  onClosed,
}: ProjectProps & {
  projectName: string;
  canReview: boolean;
  renderLink: (review: Review, content: ReactNode) => ReactNode;
  onClosed: (reviewId: string) => void;
}) {
  const load = useCallback(
    () => client.reviews(workspaceId, projectId),
    [client, workspaceId, projectId],
  );
  const { result, reload } = useResource(load);
  const { busy, error, run } = useAction();
  const [preparing, setPreparing] = useState(false);
  const project = { client, workspaceId, projectId };
  const remove = async (id: string) => {
    if (await run(() => client.deleteReview(workspaceId, projectId, id))) reload();
  };
  if (preparing) {
    return (
      <PrepareReview
        {...project}
        projectName={projectName}
        onClosed={onClosed}
        onLeave={() => setPreparing(false)}
      />
    );
  }
  return (
    <Panel title={`Revisiones de ${projectName}`}>
      <p className="text-sm text-muted">
        Un informe para el cliente con los hallazgos: qué riesgo tienen, dónde se ven, cuánto cuesta
        arreglarlos y en qué orden. Junta los avisos de Infra Map con los que encuentres tú.
      </p>
      <Loaded result={result}>
        {(reviews) =>
          reviews.length === 0 ? (
            <p className="text-sm">Todavía no hay ninguna.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {reviews.map((review) => (
                <li
                  key={review.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line p-3 text-sm"
                >
                  <span className="min-w-0 break-words">
                    {renderLink(review, `Versión ${review.version}`)}
                    <span className="block text-xs text-muted">
                      {[formatDate(review.createdAt), review.author].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  {canReview && (
                    <ConfirmButton
                      label="Borrar"
                      target={`la versión ${review.version}`}
                      disabled={busy}
                      onConfirm={() => void remove(review.id)}
                    />
                  )}
                </li>
              ))}
            </ul>
          )
        }
      </Loaded>
      <ErrorText error={error} />
      {canReview && (
        <button
          type="button"
          className={`${PRIMARY} self-start`}
          onClick={() => setPreparing(true)}
        >
          Preparar informe
        </button>
      )}
    </Panel>
  );
}

/** Carga el borrador y lo que dice el mapa, y abre el formulario. */
function PrepareReview({
  onLeave,
  ...props
}: ProjectProps & {
  projectName: string;
  onClosed: (reviewId: string) => void;
  onLeave: () => void;
}) {
  const { client, workspaceId, projectId } = props;
  const load = useCallback(
    () => client.reviewDraft(workspaceId, projectId),
    [client, workspaceId, projectId],
  );
  const { result, reload } = useResource(load);
  const back = (
    <button type="button" className={`${SECONDARY} self-start`} onClick={onLeave}>
      Volver a la lista
    </button>
  );
  if (!result?.ok) {
    return (
      <Panel title="Preparar informe de revisión">
        {result && result.error === "not_found" ? (
          <p className="text-sm">
            Este proyecto todavía no tiene mapa. Analízalo primero: el informe parte de sus avisos.
          </p>
        ) : (
          <Loaded result={result}>{() => null}</Loaded>
        )}
        {back}
      </Panel>
    );
  }
  const { analysisId, draft } = result.value;
  return (
    <ReviewForm
      key={`${analysisId}/${draft?.revision ?? 0}`}
      {...props}
      work={result.value}
      onReload={reload}
      back={back}
    />
  );
}

const SAVE_TEXTS: Readonly<Record<SaveState["status"], string>> = {
  idle: "El borrador se guarda solo: puedes seguir otro día.",
  waiting: "Guardando…",
  saving: "Guardando…",
  saved: "Borrador guardado.",
  failed: "El borrador no se ha guardado.",
};

const newFinding = (): ReviewFinding => ({
  id: crypto.randomUUID(),
  manual: true,
  title: "",
  risk: "medium",
  why: "",
  evidence: "",
  todo: "",
  effort: null,
  priority: "soon",
  discarded: false,
  discardReason: "",
});

/** Qué falta para poder cerrarlo. */
function pendingText({ findings, checked, projectName }: ReviewDraft): string | undefined {
  const unfinished = findings.filter((finding) => missingIn(finding).length > 0).length;
  if (projectName.trim() === "") return "Falta el nombre del proyecto.";
  if (unfinished > 0) {
    return `${plural(unfinished, "hallazgo tiene", "hallazgos tienen")} algo sin rellenar.`;
  }
  return checked.some(({ how }) => how.trim() === "")
    ? "Falta decir cómo revisaste algo de lo que marcaste."
    : undefined;
}

function ReviewForm({
  client,
  workspaceId,
  projectId,
  projectName,
  work: { analysisId, map, draft: saved },
  onReload,
  onClosed,
  back,
}: ProjectProps & {
  projectName: string;
  work: ReviewWork;
  onReload: () => void;
  onClosed: (reviewId: string) => void;
  back: ReactNode;
}) {
  const [start] = useState(() =>
    withAlerts(
      saved?.content ?? { projectName, conclusion: "", findings: [], checked: [] },
      map.alerts,
    ),
  );
  const [draft, setDraft] = useState(start.draft);
  const [addedId, setAddedId] = useState<string | undefined>(undefined);
  const save = useCallback(
    (revision: number, content: ReviewDraft) =>
      client.saveReviewDraft(workspaceId, projectId, revision, content),
    [client, workspaceId, projectId],
  );
  const { state, change, flush } = useDraftSaver(save, saved?.revision ?? 0);
  const { busy, error, run } = useAction();
  const update = (changes: Partial<ReviewDraft>) => {
    const next = { ...draft, ...changes };
    setDraft(next);
    change(next);
  };
  const replace = (finding: ReviewFinding) =>
    update({ findings: draft.findings.map((item) => (item.id === finding.id ? finding : item)) });
  const alerts = new Map(map.alerts.map((alert) => [alert.id, alert]));
  const missing = pendingText(draft);
  const manualCount = draft.findings.filter(({ manual }) => manual).length;
  const isFull = manualCount >= MAX_REVIEW_FINDINGS - MAX_REVIEW_ALERTS;
  const close = async () => {
    // Se cierra lo guardado: sin tocar nada, los avisos nuevos del mapa aún no lo están.
    change(draft);
    const revision = await flush();
    if (revision === undefined) return;
    const closed = await run(() =>
      client.closeReview(workspaceId, projectId, { analysisId, revision }),
    );
    if (closed) onClosed(closed.id);
  };
  const isChanged =
    error === "draft_changed" || (state.status === "failed" && state.error === "draft_changed");
  return (
    <>
      <Panel title="Preparar informe de revisión">
        {start.gone.length > 0 && (
          <div role="status" className="rounded-lg bg-sunken p-3 text-sm">
            <p>El último mapa ya no da estos avisos, y salen del informe:</p>
            <ul className="list-disc pl-5">
              {[...new Set(start.gone)].map((title) => (
                <li key={title} className="wrap-anywhere">
                  {title}
                </li>
              ))}
            </ul>
          </div>
        )}
        <LineField
          label="Nombre del proyecto en el informe"
          value={draft.projectName}
          onChange={(name) => update({ projectName: name })}
        />
        <TextField
          label="Conclusión (opcional)"
          hint="En pocas frases: cómo está el proyecto y qué harías primero."
          rows={3}
          value={draft.conclusion}
          onChange={(conclusion) => update({ conclusion })}
        />
        <section aria-label="Hallazgos" className="flex flex-col gap-3">
          <h3 className="text-sm font-medium">Hallazgos</h3>
          {draft.findings.length === 0 && (
            <p className="text-sm text-muted">Infra Map no dio ningún aviso en este proyecto.</p>
          )}
          {draft.findings.map((finding) => (
            <FindingEditor
              key={finding.id}
              finding={finding}
              alert={finding.manual ? undefined : alerts.get(finding.id)}
              startOpen={finding.id === addedId}
              onChange={replace}
              onRemove={() =>
                update({ findings: draft.findings.filter(({ id }) => id !== finding.id) })
              }
            />
          ))}
          <button
            type="button"
            className={`${SECONDARY} self-start`}
            disabled={isFull}
            onClick={() => {
              const finding = newFinding();
              setAddedId(finding.id);
              update({ findings: [...draft.findings, finding] });
            }}
          >
            Añadir un hallazgo
          </button>
        </section>
        <ChecksEditor
          notReviewed={map.notReviewed}
          checked={draft.checked}
          onChange={(checked) => update({ checked })}
        />
        <p className="text-sm text-muted">
          No escribas contraseñas ni claves: solo se reconocen algunas. Al cerrar el informe, esa
          versión ya no se puede cambiar.
        </p>
        <p role="status" className="text-sm">
          {SAVE_TEXTS[state.status]}
        </p>
        <ErrorText error={state.status === "failed" ? state.error : undefined} />
        <span className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className={PRIMARY}
            disabled={busy || !isComplete(draft, map)}
            onClick={() => void close()}
          >
            Cerrar informe
          </button>
          {back}
          {missing !== undefined && <span className="text-sm text-muted">{missing}</span>}
        </span>
        <ErrorText
          error={error}
          messages={{
            map_outdated: "hay un mapa más nuevo; cárgalo y revisa otra vez el informe",
            quota_exceeded: "este proyecto ya tiene 20 informes; borra alguno antes",
          }}
        />
        {error === "map_outdated" && (
          <button
            type="button"
            className={`${SECONDARY} self-start`}
            onClick={() => void flush().then((revision) => revision !== undefined && onReload())}
          >
            Cargar el mapa nuevo
          </button>
        )}
        {isChanged && (
          <button type="button" className={`${SECONDARY} self-start`} onClick={onReload}>
            Cargar el otro borrador
          </button>
        )}
      </Panel>
      <ReviewSheet content={buildReviewReport(draft, map)} />
    </>
  );
}

/** Un informe cerrado, para leerlo o imprimirlo. */
export function ReviewScreen({
  client,
  workspaceId,
  projectId,
  reviewId,
}: ProjectProps & { reviewId: string }) {
  const load = useCallback(
    () => client.review(workspaceId, projectId, reviewId),
    [client, workspaceId, projectId, reviewId],
  );
  const { result } = useResource(load);
  return (
    <Loaded result={result}>
      {(review) => (
        <>
          <PrintBar fileName={`Revisión ${review.version} - ${review.content.projectName}`} />
          <ReviewSheet {...review} />
        </>
      )}
    </Loaded>
  );
}
