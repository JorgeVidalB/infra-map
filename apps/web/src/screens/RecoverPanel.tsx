/** Entrar con un código de recuperación (ADR-054, P4). El de `admin` llega en el enlace, tras `#`. */
import { useEffect, useState, type FormEvent } from "react";
import type { ApiClient } from "../api/client.ts";
import { ErrorText, Field, INPUT, Panel, PRIMARY, useAction } from "../components/ui.tsx";

export function RecoverPanel({ client, onDone }: { client: ApiClient; onDone: () => void }) {
  const [code, setCode] = useState(() => location.hash.slice(1, 65));
  const { busy, error, run } = useAction();

  // El código no se queda en la barra de direcciones ni en el historial.
  useEffect(() => {
    if (location.hash !== "") history.replaceState(history.state, "", location.pathname);
  }, []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (await run(() => client.recover(code))) onDone();
  };

  return (
    <Panel title="Recuperar el acceso">
      <p className="text-sm text-muted">
        Escribe uno de los códigos que guardaste al crear tu cuenta. Sirve una vez y cierra tus
        demás sesiones. Después podrás crear una llave nueva.
      </p>
      <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-3">
        <Field label="Código">
          <input
            value={code}
            onChange={(event) => setCode(event.target.value)}
            required
            maxLength={64}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="XXXX-XXXX-XXXX-XXXX"
            className={`${INPUT} font-mono`}
          />
        </Field>
        <button type="submit" className={`${PRIMARY} self-start`} disabled={busy}>
          Entrar con el código
        </button>
        <ErrorText error={error} messages={{ unauthorized: "el código no vale o ya se usó" }} />
      </form>
      <p className="text-sm text-muted">
        Si no te queda ninguno, pide ayuda a quien administra Infra Map: tendrá que comprobar que
        eres tú.
      </p>
    </Panel>
  );
}
