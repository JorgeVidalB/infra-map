import { useState } from "react";
import type { ApiClient } from "../api/client.ts";
import type { ApiErrorCode } from "../api/errors.ts";
import { ErrorText } from "../components/ui.tsx";
import { LoginButton } from "./LoginPanel.tsx";

/** El error de un cambio; si falta haber entrado hace poco, el botón para confirmarlo. */
export function ChangeError({
  client,
  error,
  messages,
}: {
  client: ApiClient;
  error: ApiErrorCode | undefined;
  messages?: Partial<Record<ApiErrorCode, string>> | undefined;
}) {
  const [confirmed, setConfirmed] = useState(false);
  if (error !== "recent_login_required") return <ErrorText error={error} messages={messages} />;
  if (confirmed) {
    return (
      <p role="status" className="text-sm text-ok">
        Listo. Repite lo que querías hacer.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line p-4">
      <p className="text-sm">Por seguridad, confirma antes que eres tú con una de tus llaves.</p>
      <LoginButton client={client} label="Confirmar" onDone={() => setConfirmed(true)} />
    </div>
  );
}
