/** Piezas comunes de las pantallas de cuenta y de equipo. */
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ERROR_MESSAGES, type ApiErrorCode, type ApiResult } from "../api/errors.ts";

const BUTTON = "rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-50";
export const PRIMARY = `${BUTTON} bg-accent text-panel hover:brightness-110`;
export const SECONDARY = `${BUTTON} border border-line bg-panel hover:border-accent`;
export const SMALL =
  "rounded-md border border-line px-3 py-1 text-xs hover:border-accent disabled:opacity-50";
export const INPUT = "min-w-0 rounded-lg border border-line bg-bg px-3 py-2 text-sm";

/** Márgenes de todas las pantallas (ADR-072). */
export const PAGE_PADDING = "px-4 py-5 md:px-8 md:py-7";
/**
 * La cabecera se queda fija al bajar (ADR-074). Cubre los márgenes de PAGE_PADDING para que nada asome por encima ni
 * por los lados, y termina en un degradado. En pantallas muy bajas no se fija: taparía el contenido.
 */
const STICKY_HEADER =
  "-mx-4 -mt-5 -mb-3 px-4 pt-5 pb-3 md:-mx-8 md:-mt-7 md:px-8 md:pt-7 z-10 bg-bg relative [@media(min-height:32rem)]:sticky [@media(min-height:32rem)]:-top-5 md:[@media(min-height:32rem)]:-top-7 after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-2 after:bg-linear-to-b after:from-bg after:to-transparent";
/** Ancho de todas las pantallas (ADR-072). Solo el mapa ocupa todo el sitio. */
export const PAGE_WIDTH = "w-full max-w-360";

/** Lo que va arriba a la izquierda en todas las pantallas (ADR-072): dónde estás, el título y de qué trata. */
export function PageHeader({
  title,
  text,
  crumbs,
  actions,
  children,
}: {
  title: string;
  text?: ReactNode;
  /** Las pantallas de encima, de fuera adentro. */
  crumbs?: readonly { key: string; link: ReactNode }[] | undefined;
  actions?: ReactNode;
  /** Bajo el título: las pestañas de un proyecto. */
  children?: ReactNode;
}) {
  const header = useRef<HTMLDivElement>(null);
  // Lo que se enfoca o se busca al desplazar la pantalla no puede quedar debajo de la cabecera.
  useEffect(() => {
    const element = header.current;
    const page = element?.closest("main");
    if (!element || !page) return undefined;
    const observer = new ResizeObserver(() => {
      page.style.scrollPaddingTop = `${element.offsetHeight}px`;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={header} className={`${STICKY_HEADER} print:hidden`}>
      {crumbs && crumbs.length > 0 && (
        <nav aria-label="Dónde estás" className="mb-1">
          <ol className="flex flex-wrap items-center gap-x-2 text-sm text-muted">
            {crumbs.map(({ key, link }, i) => (
              <li key={key} className="flex min-w-0 items-center gap-2 break-words">
                {i > 0 && <span aria-hidden="true">/</span>}
                {link}
              </li>
            ))}
          </ol>
        </nav>
      )}
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold wrap-anywhere">{title}</h1>
          {text !== undefined && <p className="mt-1 text-muted wrap-anywhere">{text}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  );
}

export function Panel({
  title,
  text,
  action,
  flush = false,
  children,
}: {
  title: string;
  text?: ReactNode;
  /** A la derecha del título. */
  action?: ReactNode;
  /** Sin márgenes: lo de dentro es una lista o una tabla que llega a los bordes. */
  flush?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="w-full min-w-0 rounded-xl border border-line bg-panel">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-4">
        <div className="min-w-0">
          <h2 id={id} className="text-lg font-semibold break-words">
            {title}
          </h2>
          {text !== undefined && <p className="text-sm text-muted">{text}</p>}
        </div>
        {action}
      </div>
      <div className={`border-t border-line ${flush ? "" : "flex flex-col gap-4 p-5"}`}>
        {children}
      </div>
    </section>
  );
}

/** Un campo con su etiqueta. */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex max-w-3xl min-w-0 flex-col gap-1 text-sm font-medium">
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
