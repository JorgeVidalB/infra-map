/**
 * Pegar un token de lectura (ADR-034, D1). El token va una vez al worker de la API y el campo se
 * vacía: no queda en el estado de React, ni en `localStorage`/`sessionStorage`, ni en la URL.
 */
import { useId, useState, type FormEvent } from "react";
import type { ApiClient } from "../api/client.ts";

interface ConnectFormProps {
  client: ApiClient;
}

export function ConnectForm({ client }: ConnectFormProps) {
  const id = useId();
  const [invalid, setInvalid] = useState(false);
  const [busy, setBusy] = useState(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const value = new FormData(form).get("token");
    form.reset();
    if (typeof value !== "string") return;
    setBusy(true);
    const ok = await client.setToken(value.trim());
    setBusy(false);
    setInvalid(!ok);
  };

  return (
    <form
      onSubmit={(event) => void onSubmit(event)}
      noValidate
      className="flex w-full max-w-xl flex-col gap-3 rounded-xl border border-line bg-panel p-6"
    >
      <h2 className="text-lg font-medium">Conectar con la API</h2>
      <p className="text-sm text-muted">
        Pega un token de <strong>lectura</strong> del workspace (<code>im_…</code>). Solo se guarda
        en la memoria de esta pestaña: al recargarla tendrás que pegarlo otra vez. Usa un token con
        caducidad corta; esto es temporal hasta que haya inicio de sesión.
      </p>
      <label htmlFor={id} className="text-sm font-medium">
        Token
      </label>
      <input
        id={id}
        name="token"
        type="password"
        autoComplete="off"
        spellCheck={false}
        required
        aria-invalid={invalid}
        aria-describedby={invalid ? `${id}-error` : undefined}
        className="rounded-lg border border-line bg-bg px-3 py-2 font-mono text-sm"
      />
      {!invalid && client.wasRejected() && (
        <p role="alert" className="text-xs text-err">
          La API rechazó el token: no es válido, ha caducado o es de otro workspace.
        </p>
      )}
      {invalid && (
        <p id={`${id}-error`} role="alert" className="text-xs text-err">
          No tiene el formato de un token de Infra Map.
        </p>
      )}
      <button
        type="submit"
        disabled={busy}
        className="self-start rounded-lg bg-accent px-4 py-2 text-sm font-medium text-panel hover:brightness-110 disabled:opacity-50"
      >
        Conectar
      </button>
    </form>
  );
}
