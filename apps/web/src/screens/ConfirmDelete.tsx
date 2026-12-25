/**
 * Borrar algo para siempre (ADR-056, J1, y ADR-058, P7 y P8). No se puede deshacer, así que hay que
 * escribir su nombre: un clic de más no basta.
 */
import { useState, type FormEvent, type ReactNode } from "react";
import type { ApiErrorCode, ApiResult } from "../api/errors.ts";
import { ErrorText, Field, INPUT, SMALL, useAction } from "../components/ui.tsx";

interface ConfirmDeleteProps {
  /** Texto del botón; con `target`, lo que oye un lector de pantalla. */
  button: string;
  target: string;
  /** Lo que hay que escribir. */
  phrase: string;
  fieldLabel: string;
  remove: () => Promise<ApiResult<unknown>>;
  onDeleted: () => void;
  /** Cómo se pinta el error, si no basta con su texto. */
  renderError?: ((error: ApiErrorCode | undefined) => ReactNode) | undefined;
  /** Qué se pierde. */
  children: ReactNode;
}

export function ConfirmDelete({
  button,
  target,
  phrase,
  fieldLabel,
  remove,
  onDeleted,
  renderError,
  children,
}: ConfirmDeleteProps) {
  const [asking, setAsking] = useState(false);
  const [typed, setTyped] = useState("");
  const { busy, error, run } = useAction();
  const matches = typed.trim() === phrase.trim();
  const label = `Borrar ${target}`;

  if (!asking) {
    return (
      <button
        type="button"
        className={`${SMALL} self-start`}
        aria-label={label}
        onClick={() => setAsking(true)}
      >
        {button}
      </button>
    );
  }
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (matches && (await run(remove))) onDeleted();
  };
  const cancel = () => {
    setTyped("");
    setAsking(false);
  };
  return (
    // El aviso de confirmar con la llave lleva su propio botón: va fuera del formulario.
    <div className="flex w-full flex-col gap-3 rounded-lg border border-err p-3 text-sm">
      <form
        aria-label={label}
        className="flex flex-col gap-3"
        onSubmit={(event) => void submit(event)}
      >
        <p>{children}</p>
        <Field label={fieldLabel}>
          <input
            autoFocus
            autoComplete="off"
            className={INPUT}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
        </Field>
        <span className="flex gap-2">
          <button type="submit" className={`${SMALL} text-err`} disabled={busy || !matches}>
            Borrar para siempre
          </button>
          <button type="button" className={SMALL} disabled={busy} onClick={cancel}>
            Cancelar
          </button>
        </span>
      </form>
      {renderError ? renderError(error) : <ErrorText error={error} />}
    </div>
  );
}
