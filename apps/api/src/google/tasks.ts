import {
  type AccessToken,
  GoogleError,
  googleRequest,
  metadataAccessToken,
} from "./access-token.ts";

// Cloud Tasks (ADR-058, P5): una llamada a la propia API, ahora o más tarde. En Cloud Run la API no
// trabaja entre peticiones, así que un temporizador suyo no serviría.

const TASKS_API = "https://cloudtasks.googleapis.com/v2";

export interface Task {
  /** Ruta de la API que recibirá la llamada. */
  readonly path: string;
  readonly body?: object | undefined;
  /** Cuándo; sin valor, ya. */
  readonly at?: Date | undefined;
  /** Con el mismo nombre solo se crea una vez. */
  readonly name?: string | undefined;
}

export type CreateTask = (task: Task) => Promise<void>;

export interface TaskQueueOptions {
  /** `projects/<proyecto>/locations/<región>/queues/<nombre>`. */
  readonly queue: string;
  /** Origen de esta API en Cloud Run, sin barra final. */
  readonly apiUrl: string;
  /** Cuenta con cuya identidad llega la llamada, y para quién es. */
  readonly account: string;
  readonly audience: string;
  readonly fetch?: typeof fetch | undefined;
  readonly accessToken?: AccessToken | undefined;
}

export function taskQueue({
  queue,
  apiUrl,
  account,
  audience,
  fetch: fetchImpl = fetch,
  accessToken = metadataAccessToken(fetchImpl),
}: TaskQueueOptions): CreateTask {
  return async ({ path, body = {}, at, name }) => {
    const task = {
      ...(name === undefined ? {} : { name: `${queue}/tasks/${name}` }),
      ...(at === undefined ? {} : { scheduleTime: at.toISOString() }),
      httpRequest: {
        url: `${apiUrl}${path}`,
        httpMethod: "POST",
        headers: { "content-type": "application/json" },
        body: Buffer.from(JSON.stringify(body)).toString("base64"),
        oidcToken: { serviceAccountEmail: account, audience },
      },
    };
    try {
      await googleRequest(fetchImpl, `${TASKS_API}/${queue}/tasks`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${await accessToken()}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ task }),
      });
    } catch (error) {
      // Ya existe: es lo que se quería.
      if (name !== undefined && error instanceof GoogleError && error.status === 409) return;
      throw error;
    }
  };
}
