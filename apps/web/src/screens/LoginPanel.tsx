/** Entrar con una llave de acceso (ADR-054, P2): un botón, sin escribir nada. */
import type { ReactNode } from "react";
import type { ApiClient } from "../api/client.ts";
import { ErrorText, Panel, PRIMARY, useAction } from "../components/ui.tsx";

export const LOGIN_ERRORS = {
  unauthorized: "no reconocemos esa llave; prueba con otra o recupera el acceso",
  not_found: "no reconocemos esa llave; prueba con otra o recupera el acceso",
};

/** Botón de entrar, con su error. */
export function LoginButton({
  client,
  label,
  onDone,
}: {
  client: ApiClient;
  label: string;
  onDone?: (() => void) | undefined;
}) {
  const { busy, error, run } = useAction();
  const login = async () => {
    if (await run(client.login)) onDone?.();
  };
  return (
    <>
      <button
        type="button"
        className={`${PRIMARY} self-start`}
        disabled={busy}
        onClick={() => void login()}
      >
        {label}
      </button>
      <ErrorText error={error} messages={LOGIN_ERRORS} />
    </>
  );
}

export function LoginPanel({
  client,
  recoverLink,
  onDone,
}: {
  client: ApiClient;
  recoverLink: ReactNode;
  onDone?: (() => void) | undefined;
}) {
  return (
    <Panel title="Entrar">
      <p className="text-sm text-muted">
        Usa la huella, la cara o el PIN de tu dispositivo. Si tu llave está en el móvil, el
        navegador te enseñará un código QR para usarla desde aquí.
      </p>
      <LoginButton client={client} label="Entrar con mi llave" onDone={onDone} />
      <p className="text-sm text-muted">
        ¿Has perdido tu llave? {recoverLink}. ¿No tienes cuenta? Pide una invitación a quien lleve
        tu proyecto.
      </p>
    </Panel>
  );
}
