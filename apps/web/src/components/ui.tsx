/** Piezas comunes de las pantallas de cuenta y de equipo. */
import { useCallback, useEffect, useId, useState, type ReactNode } from "react";
import { ERROR_MESSAGES, type ApiErrorCode, type ApiResult } from "../api/errors.ts";

const BUTTON = "rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-50";
export const PRIMARY = `${BUTTON} bg-accent text-panel hover:brightness-110`;
export const SECONDARY = `${BUTTON} border border-line bg-panel hover:border-accent`;
export const SMALL =
  "rounded-md border border-line px-3 py-1 text-xs hover:border-accent disabled:opacity-50";
export const INPUT = "min-w-0 rounded-lg border border-line bg-bg px-3 py-2 text-sm";

export function Panel({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="flex w-full max-w-2xl flex-col gap-4 rounded-xl border border-line bg-panel p-6"
    >
      <h2 id={id} className="text-lg font-medium">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** Un campo con su etiqueta. */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-sm font-medium">
      {label}
      {children}
    </label>
  );
}

export function ErrorText({
  error,
  messages,
}: {
  error: ApiErrorCode | undefined;
  /** Textos propios de la pantalla para algunos códigos. */
  messages?: Partial<Record<ApiErrorCode, string>> | undefined;
}) {
  if (error === undefined) return null;
  const text = messages?.[error] ?? ERROR_MESSAGES[error];
  return (
    <p role="alert" className="text-sm text-err">
      {text.charAt(0).toUpperCase() + text.slice(1)}.
    </p>
  );
}

/** Una acción que habla con la API: si está en curso y con qué error acabó. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiErrorCode | undefined>(undefined);
  const run = async <T,>(action: () => Promise<ApiResult<T>>): Promise<T | undefined> => {
    setBusy(true);
    setError(undefined);
    const result = await action();
    setBusy(false);
    if (result.ok) return result.value;
    setError(result.error);
    return undefined;
  };
  return { busy, error, run };
}

/** Datos de la API para una pantalla. `load` tiene que ser estable entre renders. */
export function useResource<T>(load: () => Promise<ApiResult<T>>) {
  const [result, setResult] = useState<ApiResult<T> | undefined>(undefined);
  useEffect(() => {
    let active = true;
    void load().then((next) => {
      if (active) setResult(next);
    });
    return () => {
      active = false;
    };
  }, [load]);
  const reload = useCallback(() => void load().then(setResult), [load]);
  /** Como `reload`, pero si falla se queda lo último que se supo. */
  const refresh = useCallback(
    () => void load().then((next) => setResult((last) => (next.ok || !last?.ok ? next : last))),
    [load],
  );
  return { result, reload, refresh };
}

/** Pinta un recurso: cargando, error o su contenido. */
export function Loaded<T>({
  result,
  children,
}: {
  result: ApiResult<T> | undefined;
  children: (value: T) => ReactNode;
}) {
  if (result === undefined) {
    return (
      <p role="status" className="text-sm text-muted">
        Cargando…
      </p>
    );
  }
  return result.ok ? children(result.value) : <ErrorText error={result.error} />;
}

/** Botón de algo que no se deshace: el primer clic pregunta y el segundo lo hace. */
export function ConfirmButton({
  label,
  target,
  disabled,
  onConfirm,
}: {
  label: string;
  /** Sobre qué actúa, para quien usa un lector de pantalla. */
  target: string;
  disabled: boolean;
  onConfirm: () => void;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button
        type="button"
        className={SMALL}
        disabled={disabled}
        aria-label={`${label} ${target}`}
        onClick={() => setAsking(true)}
      >
        {label}
      </button>
    );
  }
  return (
    <span className="flex gap-2">
      <button
        type="button"
        autoFocus
        className={`${SMALL} text-err`}
        disabled={disabled}
        aria-label={`Sí, ${label.toLowerCase()} ${target}`}
        onClick={() => {
          setAsking(false);
          onConfirm();
        }}
      >
        Sí, {label.toLowerCase()}
      </button>
      <button type="button" className={SMALL} onClick={() => setAsking(false)}>
        No
      </button>
    </span>
  );
}

/** Cuánto se ve «Copiado». */
const COPIED_MS = 5000;

/** Copia un texto. `failed`: el navegador no lo permite, y hay que enseñarlo para copiarlo a mano. */
export function useCopy(value: string) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (state !== "copied") return undefined;
    const timer = setTimeout(() => setState("idle"), COPIED_MS);
    return () => clearTimeout(timer);
  }, [state]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setState("copied");
    } catch {
      setState("failed");
    }
  };
  return { state, copy };
}

/** Un secreto que solo se enseña una vez, con botón para copiarlo. */
export function ShownOnce({
  label,
  value,
  children,
}: {
  label: string;
  value: string;
  children: ReactNode;
}) {
  const { state, copy } = useCopy(value);
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-accent bg-accent-soft p-4">
      <p className="text-sm">{children}</p>
      <pre
        aria-label={label}
        className="overflow-x-auto rounded-md bg-panel p-3 font-mono text-xs break-all whitespace-pre-wrap select-all"
      >
        {value}
      </pre>
      <button type="button" className={`${SMALL} self-start`} onClick={() => void copy()}>
        {state === "copied" ? "Copiado" : "Copiar"}
      </button>
    </div>
  );
}

const DATE = new Intl.DateTimeFormat("es", { dateStyle: "medium" });

export function formatDate(value: Date): string {
  return DATE.format(value);
}

/** Copia un texto para mandárselo a quien programa (ADR-061, A9). Si el navegador no deja, lo enseña. */
export function CopyText({
  label,
  target,
  text,
}: {
  label: string;
  /** De qué es el texto, para quien usa un lector de pantalla. */
  target: string;
  text: string;
}) {
  const { state, copy } = useCopy(text);
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        className={`${SMALL} self-start`}
        aria-label={`${label}: ${target}`}
        onClick={() => void copy()}
      >
        {label}
      </button>
      <span role="status" className="text-xs text-muted empty:hidden">
        {state === "copied" && "Copiado: pégalo en un mensaje o en una tarea."}
        {state === "failed" && "El navegador no deja copiar. Selecciona el texto y cópialo tú:"}
      </span>
      {state === "failed" && (
        <pre className="max-h-60 overflow-y-auto rounded-md bg-sunken p-3 text-xs break-words whitespace-pre-wrap select-all">
          {text}
        </pre>
      )}
    </div>
  );
}
