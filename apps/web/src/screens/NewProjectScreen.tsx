/**
 * Crear un proyecto desde cero (ADR-063): se elige nombre y piezas, la persona crea el repositorio vacío en
 * GitHub, da acceso a las dos apps y la API escribe los archivos.
 *
 * El paso en que está sale de lo que dice la API; solo lo elegido se guarda en la pestaña.
 */
import { useCallback, useState, type ReactNode } from "react";
import type { ApiClient } from "../api/client.ts";
import type { ApiErrorCode } from "../api/errors.ts";
import type { GithubConnection, GithubOffer, StartPieces } from "../api/parse.ts";
import {
  ErrorText,
  Field,
  INPUT,
  Loaded,
  Panel,
  PRIMARY,
  SECONDARY,
  SMALL,
  useAction,
  useResource,
} from "../components/ui.tsx";
import { leaveTo } from "../navigation/external.ts";
import {
  newRepositoryUrl,
  readNewProject,
  REPOSITORY_NAME,
  saveNewProject,
  type NewProject,
} from "./new-project.ts";
import { GITHUB_PROBLEMS } from "./RepositoriesScreen.tsx";

const APIS: readonly { id: StartPieces["api"]; label: string; what: string }[] = [
  { id: null, label: "Sin API", what: "Solo la web." },
  { id: "api-python", label: "API en Python", what: "Con FastAPI." },
  { id: "api-go", label: "API en Go", what: "Con Gin." },
];

const PIECE_NAMES = { "api-python": "una API en Python", "api-go": "una API en Go" } as const;

function describePieces({ web, api }: StartPieces): string {
  return [web ? "una web en React" : "", api === null ? "" : PIECE_NAMES[api]]
    .filter((text) => text !== "")
    .join(" y ");
}

export interface NewProjectProps {
  client: ApiClient;
  workspaceId: string;
  /** Cómo acabó la vuelta de GitHub: `?github=` y `?cambios=` (entrada no confiable). */
  outcome: string | undefined;
  editingOutcome: string | undefined;
  /** El proyecto ya tiene sus archivos: su mapa se está creando. */
  onCreated: (projectId: string) => void;
  renderProject: (project: GithubConnection["project"]) => ReactNode;
}

export function NewProjectScreen(props: NewProjectProps) {
  const { client, workspaceId } = props;
  const [project, setProject] = useState(() => readNewProject(workspaceId));
  const change = (next: NewProject | undefined) => {
    saveNewProject(workspaceId, next);
    setProject(next);
  };
  if (project === undefined) {
    return (
      <Choose
        client={client}
        workspaceId={workspaceId}
        onChosen={(name, pieces) => change({ name, pieces, created: false })}
      />
    );
  }
  return <Steps {...props} project={project} onChange={change} />;
}

function Choose({
  client,
  workspaceId,
  onChosen,
}: {
  client: ApiClient;
  workspaceId: string;
  onChosen: (name: string, pieces: StartPieces) => void;
}) {
  const [name, setName] = useState("");
  const [web, setWeb] = useState(true);
  const [api, setApi] = useState<StartPieces["api"]>(null);
  const [files, setFiles] = useState<string[] | undefined>(undefined);
  const { busy, error, run } = useAction();
  const pieces = { web, api };

  if (files !== undefined) {
    return (
      <Panel title={`Así nacerá «${name}»`}>
        <p className="text-sm">Con {describePieces(pieces)}.</p>
        <details open className="text-sm">
          <summary className="cursor-pointer">Los {files.length} archivos que tendrá</summary>
          <ul className="mt-2 columns-1 font-mono text-xs break-all text-muted sm:columns-2">
            {files.map((file) => (
              <li key={file}>{file}</li>
            ))}
          </ul>
        </details>
        <p className="text-sm">
          <strong className="font-semibold">Qué faltará: </strong>
          {web && api !== null && "conectar la web con la API, "}
          publicarlo en internet, una base de datos y el inicio de sesión. De eso se encarga quien
          programa.
        </p>
        <p className="text-sm text-muted">
          El código será tuyo: podrás usarlo y cambiarlo sin condiciones.
        </p>
        <div className="flex flex-wrap gap-3">
          <button type="button" className={PRIMARY} onClick={() => onChosen(name, pieces)}>
            Continuar
          </button>
          <button type="button" className={SECONDARY} onClick={() => setFiles(undefined)}>
            Volver
          </button>
        </div>
      </Panel>
    );
  }
  return (
    <Panel title="Crear un proyecto">
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void run(() => client.previewStart(workspaceId, pieces)).then(setFiles);
        }}
      >
        <Field label="Nombre">
          <input
            autoFocus
            required
            value={name}
            pattern={REPOSITORY_NAME}
            title="Letras sin tilde, números, puntos y guiones"
            maxLength={100}
            disabled={busy}
            placeholder="mi-tienda"
            autoCapitalize="none"
            spellCheck={false}
            onChange={(event) => setName(event.target.value)}
            className={INPUT}
          />
        </Field>
        <p className="text-xs text-muted">
          Sin espacios ni tildes; puedes usar números y guiones. Será también el nombre del
          repositorio.
        </p>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={web}
            disabled={busy}
            onChange={(event) => setWeb(event.target.checked)}
          />
          <span>
            <span className="font-medium">Web</span>
            <span className="block text-xs text-muted">
              La página que ve la gente. Hecha con React.
            </span>
          </span>
        </label>
        <fieldset className="flex flex-col gap-2 text-sm" disabled={busy}>
          <legend className="mb-1 font-medium">
            API: el servicio que guarda y calcula por detrás
          </legend>
          {APIS.map(({ id, label, what }) => (
            <label key={label} className="flex items-start gap-2">
              <input
                type="radio"
                name="api"
                className="mt-1"
                checked={api === id}
                onChange={() => setApi(id)}
              />
              <span>
                {label} <span className="text-xs text-muted">{what}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {!web && api === null && (
          <p role="status" className="text-sm">
            Elige al menos una pieza: la web o una API.
          </p>
        )}
        <button
          type="submit"
          className={`${PRIMARY} self-start`}
          disabled={busy || (!web && api === null)}
        >
          {busy ? "Preparando…" : "Ver qué se creará"}
        </button>
        <ErrorText error={error} />
      </form>
    </Panel>
  );
}

const STEPS = [
  "Crear el repositorio en GitHub",
  "Dejarnos leerlo",
  "Dejarnos escribir en él",
  "Crear los archivos",
] as const;

function Steps({
  client,
  workspaceId,
  outcome,
  editingOutcome,
  onCreated,
  renderProject,
  project,
  onChange,
}: NewProjectProps & {
  project: NewProject;
  onChange: (project: NewProject | undefined) => void;
}) {
  const load = useCallback(async () => {
    const [github, offers, editing] = await Promise.all([
      client.github(workspaceId),
      client.githubOffers(workspaceId),
      client.editing(workspaceId),
    ]);
    if (!github.ok) return github;
    if (!offers.ok) return offers;
    if (!editing.ok) return editing;
    return {
      ok: true as const,
      value: {
        connections: github.value.items,
        offers: offers.value,
        editable: editing.value.projects,
      },
    };
  }, [client, workspaceId]);
  const { result, reload } = useResource(load);
  return (
    <Panel title={`Crear «${project.name}»`}>
      <p className="text-sm text-muted">Con {describePieces(project.pieces)}.</p>
      <Loaded result={result}>
        {({ connections, offers, editable }) => {
          const connection = connections.find(
            (item) => item.githubId === project.githubId && item.access === "ok",
          );
          const canWrite = connection !== undefined && editable.includes(connection.project.id);
          const current = canWrite ? 3 : connection !== undefined ? 2 : project.created ? 1 : 0;
          return (
            <>
              <ol className="flex flex-col gap-1 text-sm">
                {STEPS.map((step, index) => (
                  <li
                    key={step}
                    aria-current={index === current ? "step" : undefined}
                    className={index === current ? "font-medium" : "text-muted"}
                  >
                    {index < current ? "✓" : `${index + 1}.`} {step}
                    {index < current && <span className="sr-only"> (hecho)</span>}
                  </li>
                ))}
              </ol>
              {current === 0 && (
                <CreateRepository
                  name={project.name}
                  onDone={() => onChange({ ...project, created: true })}
                />
              )}
              {current === 1 && (
                <GiveRead
                  client={client}
                  workspaceId={workspaceId}
                  name={project.name}
                  offers={offers}
                  outcome={outcome}
                  onChosen={(githubId) => {
                    onChange({ ...project, githubId });
                    reload();
                  }}
                  onBack={() => onChange({ ...project, created: false })}
                />
              )}
              {current === 2 && (
                <GiveWrite client={client} workspaceId={workspaceId} outcome={editingOutcome} />
              )}
              {canWrite && (
                <Fill
                  client={client}
                  workspaceId={workspaceId}
                  connection={connection}
                  pieces={project.pieces}
                  projectLink={renderProject(connection.project)}
                  onCreated={() => {
                    onChange(undefined);
                    onCreated(connection.project.id);
                  }}
                  onOther={() => onChange({ ...project, githubId: undefined })}
                />
              )}
            </>
          );
        }}
      </Loaded>
      <button type="button" className={`${SMALL} self-start`} onClick={() => onChange(undefined)}>
        Empezar de nuevo
      </button>
    </Panel>
  );
}

function CreateRepository({ name, onDone }: { name: string; onDone: () => void }) {
  return (
    <div className="flex flex-col gap-3 text-sm">
      <p>
        GitHub se abre en otra pestaña con todo relleno. Pulsa allí el botón de crear y vuelve aquí.
      </p>
      <p>
        <strong className="font-semibold">Déjalo vacío: </strong>
        no actives «Add README», ni «.gitignore», ni una licencia. Si tiene algún archivo, no
        podremos llenarlo.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <a
          href={newRepositoryUrl(name)}
          target="_blank"
          rel="noreferrer"
          className={`${PRIMARY} inline-block`}
        >
          Crear el repositorio en GitHub
        </a>
        <button type="button" className={SECONDARY} onClick={onDone}>
          Ya lo he creado
        </button>
      </div>
    </div>
  );
}

function Outcome({ outcome }: { outcome: string | undefined }) {
  if (outcome === undefined || !Object.hasOwn(GITHUB_PROBLEMS, outcome)) return null;
  return (
    <p role="alert" className="text-sm text-err">
      {GITHUB_PROBLEMS[outcome]}
    </p>
  );
}

function AskGithub({
  start,
  workspaceId,
  main,
  check,
}: {
  start: ApiClient["startGithub"];
  workspaceId: string;
  main: string;
  check: string;
}) {
  const { busy, error, run } = useAction();
  const go = async (install: boolean) => {
    const url = await run(() => start(workspaceId, install));
    if (url !== undefined) leaveTo(url);
  };
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={PRIMARY} disabled={busy} onClick={() => void go(true)}>
          {main}
        </button>
        <button type="button" className={SMALL} disabled={busy} onClick={() => void go(false)}>
          {check}
        </button>
      </div>
      <ErrorText error={error} />
    </>
  );
}

const nameOf = ({ fullName }: GithubOffer) => fullName.slice(fullName.indexOf("/") + 1);

function GiveRead({
  client,
  workspaceId,
  name,
  offers,
  outcome,
  onChosen,
  onBack,
}: {
  client: ApiClient;
  workspaceId: string;
  name: string;
  offers: GithubOffer[];
  outcome: string | undefined;
  onChosen: (githubId: number) => void;
  onBack: () => void;
}) {
  const same = offers.filter((offer) => nameOf(offer).toLowerCase() === name.toLowerCase());
  const [chosen, setChosen] = useState(same[0]?.githubId);
  const { busy, error, run } = useAction();
  const offer = offers.find((item) => item.githubId === chosen);
  const accept = async ({ githubId, connected }: GithubOffer) => {
    if (connected || (await run(() => client.connectRepository(workspaceId, githubId)))) {
      onChosen(githubId);
    }
  };
  const access = (
    <>
      <p className="text-muted">
        En GitHub, añade «{name}» a los repositorios que podemos leer. Verás la frase «Act on your
        behalf» (actuar en tu nombre): solo la usamos una vez, para saber qué repositorios ves.
      </p>
      <AskGithub
        start={client.startGithub}
        workspaceId={workspaceId}
        main="Dar acceso de lectura"
        check="Ya lo tiene: comprobarlo"
      />
    </>
  );
  return (
    <div className="flex flex-col gap-3 text-sm">
      <Outcome outcome={outcome} />
      {offers.length > 0 && (
        <>
          {same.length === 0 && (
            <p role="status">
              Todavía no vemos «{name}». Dale acceso en GitHub o, si le pusiste otro nombre, elígelo
              aquí.
            </p>
          )}
          <Field label="Repositorio que acabas de crear">
            <select
              value={chosen ?? ""}
              disabled={busy}
              onChange={(event) => setChosen(Number(event.target.value))}
              className={INPUT}
            >
              {offer === undefined && <option value="">Elige uno</option>}
              {offers.map((item) => (
                <option key={item.githubId} value={item.githubId}>
                  {item.fullName}
                </option>
              ))}
            </select>
          </Field>
          <button
            type="button"
            className={`${offer === undefined ? SECONDARY : PRIMARY} self-start`}
            disabled={busy || offer === undefined}
            onClick={() => offer && void accept(offer)}
          >
            Usar este repositorio
          </button>
          <ErrorText
            error={error}
            messages={{
              already_exists: "ya hay un proyecto con ese nombre o ese repositorio",
              not_found: "la lista ha caducado: vuelve a dar acceso en GitHub",
              quota_exceeded: "este workspace ya tiene el máximo de proyectos",
            }}
          />
        </>
      )}
      {/* Con el repositorio elegido ya solo falta usarlo: un único botón principal. */}
      {offer === undefined ? (
        access
      ) : (
        <details>
          <summary className="cursor-pointer text-muted">¿No es este? Dar acceso a otro</summary>
          <div className="mt-3 flex flex-col gap-3">{access}</div>
        </details>
      )}
      <button type="button" className={`${SMALL} self-start`} onClick={onBack}>
        Aún no lo he creado
      </button>
    </div>
  );
}

function GiveWrite({
  client,
  workspaceId,
  outcome,
}: {
  client: ApiClient;
  workspaceId: string;
  outcome: string | undefined;
}) {
  return (
    <div className="flex flex-col gap-3 text-sm">
      <Outcome outcome={outcome} />
      {outcome === "listo" && (
        <p role="status">
          GitHub todavía no nos deja escribir en este repositorio. Comprueba que lo elegiste; si es
          de una organización, puede que su dueño tenga que aprobar la app.
        </p>
      )}
      <p className="text-muted">
        Es otra app de GitHub, la que crea los archivos. Añade el mismo repositorio. Después de este
        primer paso, cualquier cambio será una propuesta (un PR) que tú aceptas.
      </p>
      <AskGithub
        start={client.startEditing}
        workspaceId={workspaceId}
        main="Dar permiso para escribir"
        check="Ya lo tiene: comprobarlo"
      />
    </div>
  );
}

const START_ERRORS: Partial<Record<ApiErrorCode, string>> = {
  server: "GitHub no respondió; prueba otra vez en unos minutos, que seguirá donde se quedó",
};

function Fill({
  client,
  workspaceId,
  connection,
  pieces,
  projectLink,
  onCreated,
  onOther,
}: {
  client: ApiClient;
  workspaceId: string;
  connection: GithubConnection;
  pieces: StartPieces;
  projectLink: ReactNode;
  onCreated: () => void;
  onOther: () => void;
}) {
  const { busy, error, run } = useAction();
  const start = async () => {
    if (await run(() => client.startProject(workspaceId, connection.project.id, pieces))) {
      onCreated();
    }
  };
  // Volver a pulsar no serviría: solo se ofrece lo que sí.
  if (error === "repository_not_empty") {
    return (
      <div className="flex flex-col gap-3 text-sm">
        <ErrorText error={error} />
        <p>
          Puedes abrir {projectLink} y usar «Añadir pieza», que lo propone sin tocar lo que ya hay.
        </p>
        <button type="button" className={`${SECONDARY} self-start`} onClick={onOther}>
          Usar otro repositorio
        </button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3 text-sm">
      <p>
        Todo listo. Crearemos los archivos en{" "}
        <span className="font-medium break-words">{connection.fullName}</span> y después su mapa.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={PRIMARY} disabled={busy} onClick={() => void start()}>
          {busy ? "Creando los archivos…" : "Crear los archivos"}
        </button>
        <button type="button" className={SMALL} disabled={busy} onClick={onOther}>
          Usar otro repositorio
        </button>
      </div>
      <ErrorText error={error} messages={START_ERRORS} />
    </div>
  );
}
