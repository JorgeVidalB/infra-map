/** La lista guiada del traspaso (ADR-065). Aquí no se transfiere nada: se apunta lo que ya se hizo. */
import { useCallback, useState, type FormEvent, type ReactNode } from "react";
import type { ApiClient } from "../api/client.ts";
import type { ApiErrorCode, ApiResult } from "../api/errors.ts";
import {
  HANDOVER_ACCOUNT_MAX,
  HANDOVER_NOTE_MAX,
  HANDOVER_STATES,
  type Handover,
  type HandoverItem,
  type HandoverMark,
  type HandoverState,
  type HandoverStep,
} from "../api/parse-handover.ts";
import {
  ConfirmButton,
  ErrorText,
  Field,
  formatDate,
  INPUT,
  Loaded,
  Panel,
  SECONDARY,
  SMALL,
  useAction,
  useResource,
} from "../components/ui.tsx";

const STATES: Record<HandoverState, string> = {
  pending: "Pendiente",
  done: "Hecho",
  skipped: "No aplica",
};

const ERRORS: Partial<Record<ApiErrorCode, string>> = {
  contains_secret: "parece una clave o una contraseña y no se ha guardado; quítala",
  quota_exceeded: "este proyecto no admite más cuentas; quita alguna antes",
};

const TRANSFER_GUIDE =
  "https://docs.github.com/es/repositories/creating-and-managing-repositories/transferring-a-repository";

const STEPS: Record<HandoverStep, { title: string; help: ReactNode }> = {
  before: {
    title: "Antes de empezar",
    help: "Revisa el informe y las tareas del proyecto, y guarda la entrega: queda como prueba de lo que se dio.",
  },
  code: {
    title: "Pasar el código",
    help: (
      <>
        En GitHub, abre el repositorio, entra en Settings y, al final de la página, elige
        «Transfer». Si el cliente usa una cuenta personal, tiene un día para aceptar.{" "}
        <a
          href={TRANSFER_GUIDE}
          target="_blank"
          rel="noopener noreferrer"
          className="text-accent underline"
        >
          Guía de GitHub
        </a>
      </>
    ),
  },
  keys: {
    title: "Cambiar las claves",
    help: "Al pasar el repositorio, GitHub conserva las claves guardadas, las conexiones con otros servicios (webhooks) y las claves con las que se publica. Crea claves nuevas y anula las antiguas.",
  },
  access: {
    title: "Revisar quién entra",
    help: "GitHub te deja dentro como colaborador. Decide con el cliente si sigues o si sales.",
  },
  protection: {
    title: "Proteger la versión principal del código",
    help: "La rama principal es la versión buena del código, y sus reglas evitan cambios sin revisar. Un repositorio privado las pierde si pasa a una cuenta gratuita: compruébalas después de transferir.",
  },
  map: {
    title: "Volver a conectar Infra Map",
    help: "El cliente instala la app de GitHub en su cuenta y se conecta otra vez el repositorio. Borra los tokens que ya no hagan falta. Si invitas al cliente a este workspace, verá las tareas enteras, con sus notas.",
  },
};

/** Un paso o una cuenta: el estado se guarda al elegirlo y la nota, con su botón. */
function Item({
  title,
  help,
  item: { state, note, closedAt, closedBy },
  busy,
  error,
  onMark,
  children,
}: {
  title: string;
  help?: ReactNode;
  item: HandoverItem;
  busy: boolean;
  /** El fallo del último intento, si fue aquí. */
  error: ApiErrorCode | undefined;
  /** Sin él, solo se lee. */
  onMark: ((mark: HandoverMark) => void) | undefined;
  children?: ReactNode;
}) {
  const [draft, setDraft] = useState(note);
  const closed = [closedAt && formatDate(closedAt), closedBy].filter(Boolean).join(" · ");
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-line p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 font-medium break-words">{title}</span>
        {onMark ? (
          <select
            aria-label={`Estado de ${title}`}
            className="rounded-md border border-line bg-sunken px-2 py-1"
            disabled={busy}
            value={state}
            onChange={(event) => {
              const next = HANDOVER_STATES.find((value) => value === event.target.value);
              if (next) onMark({ state: next, note: draft.trim() });
            }}
          >
            {HANDOVER_STATES.map((value) => (
              <option key={value} value={value}>
                {STATES[value]}
              </option>
            ))}
          </select>
        ) : (
          <span className="text-muted">{STATES[state]}</span>
        )}
      </div>
      {help && <p className="text-muted">{help}</p>}
      {closed !== "" && <p className="text-xs text-muted">{closed}</p>}
      {onMark ? (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            onMark({ state, note: draft.trim() });
          }}
        >
          <input
            aria-label={`Nota de ${title}`}
            placeholder="Nota corta, sin claves"
            maxLength={HANDOVER_NOTE_MAX}
            className={`${INPUT} min-w-0 flex-1`}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
          {draft.trim() !== note && (
            <button type="submit" className={SMALL} disabled={busy}>
              Guardar nota
            </button>
          )}
          {children}
        </form>
      ) : (
        note !== "" && <p className="break-words whitespace-pre-wrap">{note}</p>
      )}
      <ErrorText error={error} messages={ERRORS} />
    </li>
  );
}

const isClosed = (item: HandoverItem) => item.state !== "pending";
const closedOf = (items: readonly HandoverItem[]) =>
  `${items.filter(isClosed).length} de ${items.length}`;

export function HandoverPanel({
  client,
  workspaceId,
  projectId,
  canMark,
}: {
  client: ApiClient;
  workspaceId: string;
  projectId: string;
  canMark: boolean;
}) {
  const load = useCallback(
    () => client.handover(workspaceId, projectId),
    [client, workspaceId, projectId],
  );
  const { result } = useResource(load);
  // Lo último que respondió la API al marcar algo.
  const [latest, setLatest] = useState<Handover | undefined>(undefined);
  const { busy, error, run } = useAction();
  const [name, setName] = useState("");
  // Dónde fue el último intento: el aviso sale ahí mismo. Vacío, al añadir una cuenta.
  const [place, setPlace] = useState("");
  const errorAt = (key: string) => (key === place ? error : undefined);
  const change = async (key: string, action: () => Promise<ApiResult<Handover>>) => {
    setPlace(key);
    const next = await run(action);
    if (next) setLatest(next);
    return next !== undefined;
  };
  const markAccount = (account: string, mark: HandoverMark, key = `account:${account}`) =>
    change(key, () =>
      client.markHandoverAccount(workspaceId, projectId, { name: account, ...mark }),
    );
  const add = async (event: FormEvent<HTMLFormElement>, taken: boolean) => {
    event.preventDefault();
    const account = name.trim();
    // Marcar una que ya está la dejaría otra vez pendiente.
    if (account === "" || taken) return;
    if (await markAccount(account, { state: "pending", note: "" }, "")) setName("");
  };
  const remove = (id: string, account: string) =>
    change(`account:${account}`, async () => {
      const removed = await client.deleteHandoverAccount(workspaceId, projectId, id);
      return removed.ok ? load() : removed;
    });
  return (
    <Panel title="Traspaso al cliente">
      <p className="text-sm text-muted">
        Lo que hay que hacer para que el proyecto quede a nombre del cliente. Cada paso lo haces tú
        en su sitio; aquí apuntas qué está hecho o no aplica.
      </p>
      <Loaded result={latest ? { ok: true, value: latest } : result}>
        {({ steps, accounts }) => {
          const isFinished = [...steps, ...accounts].every(isClosed);
          const taken = accounts.some(
            (item) => item.name.toLowerCase() === name.trim().toLowerCase(),
          );
          return (
            <>
              <p className="text-sm font-medium">
                {isFinished
                  ? "Traspaso terminado."
                  : `Pasos: ${closedOf(steps)} · Cuentas: ${closedOf(accounts)}`}
              </p>
              <ul aria-label="Pasos del traspaso" className="flex flex-col gap-2">
                {steps.map(({ step, ...item }) => (
                  <Item
                    key={step}
                    {...STEPS[step]}
                    item={item}
                    busy={busy}
                    error={errorAt(step)}
                    onMark={
                      canMark
                        ? (mark) =>
                            void change(step, () =>
                              client.markHandoverStep(workspaceId, projectId, step, mark),
                            )
                        : undefined
                    }
                  />
                ))}
              </ul>
              <h3 className="font-semibold">Cuentas a nombre del cliente</h3>
              <p className="text-sm text-muted">
                Salen de los servicios y las bases de datos del mapa. Añade las que falten, como el
                dominio o el hosting.
              </p>
              <ul aria-label="Cuentas" className="flex flex-col gap-2">
                {accounts.map(({ id, name: account, fromMap, ...item }) => (
                  <Item
                    key={account}
                    title={account}
                    item={item}
                    busy={busy}
                    error={errorAt(`account:${account}`)}
                    onMark={canMark ? (mark) => void markAccount(account, mark) : undefined}
                  >
                    {id !== undefined && !fromMap && (
                      <ConfirmButton
                        label="Quitar"
                        target={account}
                        disabled={busy}
                        onConfirm={() => void remove(id, account)}
                      />
                    )}
                  </Item>
                ))}
              </ul>
              {canMark && (
                <form
                  onSubmit={(event) => void add(event, taken)}
                  className="flex flex-wrap items-end gap-3"
                >
                  <Field label="Otra cuenta">
                    <input
                      className={INPUT}
                      maxLength={HANDOVER_ACCOUNT_MAX}
                      placeholder="Dominio"
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                    />
                  </Field>
                  <button
                    type="submit"
                    className={SECONDARY}
                    disabled={busy || taken || name.trim() === ""}
                  >
                    Añadir
                  </button>
                  {taken && <p className="text-sm text-muted">Ya está en la lista.</p>}
                </form>
              )}
            </>
          );
        }}
      </Loaded>
      <ErrorText error={errorAt("")} messages={ERRORS} />
    </Panel>
  );
}
