/**
 * Cliente de la API en el hilo principal (ADR-053, L8, y ADR-054): la sesión y las acciones de las
 * pantallas. De la sesión solo sabe quién es la persona; la cookie no se puede leer desde aquí.
 *
 * Si alguna petición responde que ya no hay sesión, lo recuerda y las pantallas piden entrar.
 */
import type { ReviewDraft } from "@infra-map/graph-schema/review-report";
import { useSyncExternalStore } from "react";
import { type ApiErrorCode, type ApiResult } from "./errors.ts";
import { apiDone, apiJson, type ApiRequest } from "./http.ts";
import * as deliveries from "./parse-deliveries.ts";
import { parseHandover, type HandoverMark, type HandoverStep } from "./parse-handover.ts";
import * as reviews from "./parse-reviews.ts";
import * as parse from "./parse.ts";
import type { Role } from "./parse.ts";
import { askPasskey, createPasskey } from "./passkeys.ts";

/** Un cambio en una pieza del mapa: su texto, o que deje de verse (ADR-060). */
export type MapEdit = { id: string } & (
  | { hide: true }
  | { name?: string | undefined; description?: string | undefined }
);

/** Hasta 1000 repositorios, con nombres largos. */
const OFFERS_MAX_BYTES = 512 * 1024;
/** Cada propuesta lleva sus textos. */
const EDITING_MAX_BYTES = 8 * 1024 * 1024;
/** Las tareas llevan su texto y sus piezas. */
const TASKS_MAX_BYTES = 16 * 1024 * 1024;
/** Un informe de revisión puede llevar 150 hallazgos. */
const REVIEW_MAX_BYTES = 5 * 1024 * 1024;
/** Una entrega lleva el resumen del mapa. */
const DELIVERY_MAX_BYTES = 2 * 1024 * 1024;
/** La API habla varias veces con GitHub antes de contestar. */
const PROPOSE_TIMEOUT_MS = 90_000;

export type SessionState =
  | { status: "loading" }
  /** La web está publicada sin API: solo se ofrece el visor. */
  | { status: "unavailable" }
  | { status: "out" }
  | { status: "in"; account: parse.Account }
  | { status: "failed"; error: ApiErrorCode };

export type ApiClient = ReturnType<typeof createApiClient>;

/** Pide un reto a la API y que el dispositivo lo firme. */
async function ceremony(
  path: string,
  ask: (options: Record<string, unknown>) => Promise<ApiResult<unknown>>,
): Promise<ApiResult<unknown>> {
  const options = await apiJson(`${path}/options`, parse.parseOptions, { method: "POST" });
  return options.ok ? ask(options.value) : options;
}

function inWorkspace(workspaceId: string, path: string): string {
  return `/workspaces/${workspaceId}${path}`;
}

export function createApiClient() {
  const listeners = new Set<() => void>();
  let state: SessionState = { status: "loading" };
  let started = false;

  const setState = (next: SessionState) => {
    state = next;
    for (const listener of listeners) listener();
  };

  const refresh = async () => {
    const result = await apiJson("/auth/session", parse.parseAccount);
    if (result.ok) setState({ status: "in", account: result.value });
    else if (result.error === "unauthorized") setState({ status: "out" });
    else if (result.error === "unavailable") setState({ status: "unavailable" });
    else setState({ status: "failed", error: result.error });
  };

  /** Peticiones con sesión: un 401 significa que ha terminado. */
  const watch = async <T>(request: Promise<ApiResult<T>>): Promise<ApiResult<T>> => {
    const result = await request;
    if (!result.ok && result.error === "unauthorized") setState({ status: "out" });
    return result;
  };
  const json = <T>(path: string, parser: (data: unknown) => T | undefined, request?: ApiRequest) =>
    watch(apiJson(path, parser, request));
  const done = (path: string, request: ApiRequest) => watch(apiDone(path, request));

  /** Tras entrar, se lee de nuevo quién es. */
  const thenRefresh = async <T>(result: ApiResult<T>): Promise<ApiResult<T>> => {
    if (result.ok) await refresh();
    return result;
  };

  return {
    session: {
      get: () => state,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        if (!started) {
          started = true;
          void refresh();
        }
        return () => void listeners.delete(listener);
      },
      refresh,
    },

    login: async (): Promise<ApiResult<true>> => {
      const credential = await ceremony("/auth/login", askPasskey);
      if (!credential.ok) return credential;
      const body = { credential: credential.value };
      return thenRefresh(await apiDone("/auth/login", { method: "POST", body }));
    },
    recover: async (code: string) =>
      thenRefresh(await apiDone("/auth/recovery", { method: "POST", body: { code } })),
    logout: async (everywhere = false) => {
      const result = await done(`/auth/logout${everywhere ? "-all" : ""}`, { method: "POST" });
      if (result.ok) setState({ status: "out" });
      return result;
    },

    /** Deja el secreto del enlace en una cookie que la web no puede leer. */
    keepInvitation: (secret: string) =>
      apiDone("/auth/invitation", { method: "PUT", body: { secret } }),
    receivedInvitation: () => apiJson("/auth/invitation", parse.parseReceivedInvitation),
    acceptInvitation: async () =>
      thenRefresh(
        await json("/auth/invitation/accept", parse.parseWorkspaceId, { method: "POST" }),
      ),
    signUp: async (person: { name: string; keyName: string }) => {
      const credential = await ceremony("/auth/signup", createPasskey);
      if (!credential.ok) return credential;
      const { name, keyName } = person;
      const body = { keyName, credential: credential.value, ...(name === "" ? {} : { name }) };
      return thenRefresh(
        await apiJson("/auth/signup", parse.parseSignup, { method: "POST", body }),
      );
    },

    passkeys: () => json("/auth/passkeys", parse.parsePasskeys),
    addPasskey: async (keyName: string): Promise<ApiResult<true>> => {
      const credential = await watch(ceremony("/auth/passkeys", createPasskey));
      if (!credential.ok) return credential;
      const body = { keyName, credential: credential.value };
      return done("/auth/passkeys", { method: "POST", body });
    },
    deletePasskey: (id: string) => done(`/auth/passkeys/${id}`, { method: "DELETE" }),
    deleteAccount: async () => {
      const result = await done("/auth/account", { method: "DELETE" });
      if (result.ok) setState({ status: "out" });
      return result;
    },
    renewRecoveryCodes: () =>
      json("/auth/recovery-codes", parse.parseRecoveryCodes, { method: "POST" }),

    /** Cómo va cada workspace de la persona (ADR-065). */
    workspaceSummaries: () => json("/me/workspaces/summary", parse.parseWorkspaceSummaries),
    /** Crea uno y devuelve su id. */
    createWorkspace: async (name: string) =>
      thenRefresh(
        await json("/me/workspaces", parse.parseCreatedId, { method: "POST", body: { name } }),
      ),
    renameWorkspace: async (ws: string, name: string) =>
      thenRefresh(await done(inWorkspace(ws, ""), { method: "PATCH", body: { name } })),

    projects: (ws: string) => json(inWorkspace(ws, "/projects"), parse.parseProjects),
    /** Para siempre, con todos sus mapas. */
    deleteWorkspace: (ws: string) => done(inWorkspace(ws, ""), { method: "DELETE" }),
    deleteProject: (ws: string, id: string) =>
      done(inWorkspace(ws, `/projects/${id}`), { method: "DELETE" }),

    /** El id del último mapa de un proyecto, en una lista de uno o ninguno. */
    lastAnalysis: (ws: string, projectId: string) =>
      json(inWorkspace(ws, `/projects/${projectId}/analyses?limit=1`), parse.parseAnalysisIds),
    /** Sus mapas guardados (ADR-066): la API guarda como mucho 200. */
    savedMaps: (ws: string, projectId: string) =>
      json(inWorkspace(ws, `/projects/${projectId}/analyses?limit=200`), parse.parseSavedMaps),
    /** Los análisis en segundo plano, y si la API los hace. */
    jobs: (ws: string) => json(inWorkspace(ws, "/jobs"), parse.parseJobs),
    requestAnalysis: (ws: string, projectId: string) =>
      done(inWorkspace(ws, `/projects/${projectId}/jobs`), { method: "POST" }),

    /** Las comprobaciones de GitHub de cada proyecto, y si la API las lee. */
    checks: (ws: string) => json(inWorkspace(ws, "/checks"), parse.parseChecks),
    /** La luz del informe y las tareas sin cerrar de cada proyecto (ADR-064). */
    health: (ws: string) => json(inWorkspace(ws, "/health"), parse.parseHealth),
    updateChecks: (ws: string, projectId: string) =>
      done(inWorkspace(ws, `/projects/${projectId}/checks`), { method: "POST" }),

    /** Dónde se pueden proponer cambios del mapa y la última propuesta de cada proyecto. */
    editing: (ws: string) =>
      json(inWorkspace(ws, "/proposals"), parse.parseEditing, { maxBytes: EDITING_MAX_BYTES }),
    /** Abre un PR con los cambios. `analysisId`: el mapa que ve la persona. */
    propose: (
      ws: string,
      projectId: string,
      body: { analysisId: string; edits: MapEdit[]; taskId?: string | undefined },
    ) =>
      done(inWorkspace(ws, `/projects/${projectId}/proposals`), {
        method: "POST",
        body,
        timeoutMs: PROPOSE_TIMEOUT_MS,
      }),
    /** Mira en GitHub cómo está el PR abierto. */
    refreshProposal: (ws: string, projectId: string) =>
      done(inWorkspace(ws, `/projects/${projectId}/proposals/refresh`), { method: "POST" }),
    /** El último arreglo de cada aviso del informe, y si la API los hace. */
    fixes: (ws: string) =>
      json(inWorkspace(ws, "/fixes"), parse.parseFixes, { maxBytes: EDITING_MAX_BYTES }),
    /** Empieza a preparar el arreglo de un aviso; cómo acaba se ve en `fixes`. */
    startFix: (ws: string, projectId: string, body: { analysisId: string; ruleId: string }) =>
      done(inWorkspace(ws, `/projects/${projectId}/fixes`), {
        method: "POST",
        body,
        timeoutMs: PROPOSE_TIMEOUT_MS,
      }),
    /** Mira en GitHub cómo están los arreglos abiertos de un proyecto. */
    refreshFixes: (ws: string, projectId: string) =>
      done(inWorkspace(ws, `/projects/${projectId}/fixes/refresh`), { method: "POST" }),
    /** La última pieza nueva de cada proyecto, y si la API las añade. */
    pieces: (ws: string) => json(inWorkspace(ws, "/pieces"), parse.parsePieces),
    /** Comprueba si se puede añadir y qué archivos tendría. No crea nada. */
    previewPiece: (ws: string, projectId: string, piece: parse.NewPiece) =>
      json(inWorkspace(ws, `/projects/${projectId}/pieces/preview`), parse.parsePiecePreview, {
        method: "POST",
        body: piece,
        timeoutMs: PROPOSE_TIMEOUT_MS,
      }),
    /** Abre un PR con la pieza. */
    proposePiece: (
      ws: string,
      projectId: string,
      piece: parse.NewPiece & { taskId?: string | undefined },
    ) =>
      done(inWorkspace(ws, `/projects/${projectId}/pieces`), {
        method: "POST",
        body: piece,
        timeoutMs: PROPOSE_TIMEOUT_MS,
      }),
    /** Mira en GitHub cómo está su PR. */
    refreshPiece: (ws: string, projectId: string) =>
      done(inWorkspace(ws, `/projects/${projectId}/pieces/refresh`), { method: "POST" }),
    /** Las tareas de un proyecto (ADR-064), de la más nueva a la más antigua. */
    tasks: (ws: string, projectId: string) =>
      json(inWorkspace(ws, `/projects/${projectId}/tasks`), parse.parseTasks, {
        maxBytes: TASKS_MAX_BYTES,
      }),
    createTask: (ws: string, projectId: string, task: parse.NewTask) =>
      json(inWorkspace(ws, `/projects/${projectId}/tasks`), parse.parseTask, {
        method: "POST",
        body: task,
      }),
    /** Enlaza la tarea con el PR que la resuelve, por su número. */
    linkPull: (ws: string, projectId: string, id: string, number: number) =>
      json(inWorkspace(ws, `/projects/${projectId}/tasks/${id}/pull`), parse.parseTask, {
        method: "PUT",
        body: { number },
      }),
    unlinkPull: (ws: string, projectId: string, id: string) =>
      json(inWorkspace(ws, `/projects/${projectId}/tasks/${id}/pull`), parse.parseTask, {
        method: "DELETE",
      }),
    /** Mira en GitHub los cambios abiertos de las tareas. */
    refreshTasks: (ws: string, projectId: string) =>
      done(inWorkspace(ws, `/projects/${projectId}/tasks/refresh`), { method: "POST" }),
    /** Cambia solo lo que se manda. */
    updateTask: (
      ws: string,
      projectId: string,
      id: string,
      change: Partial<parse.TaskFields> & { state?: parse.TaskState },
    ) =>
      json(inWorkspace(ws, `/projects/${projectId}/tasks/${id}`), parse.parseTask, {
        method: "PATCH",
        body: change,
      }),
    deleteTask: (ws: string, projectId: string, id: string) =>
      done(inWorkspace(ws, `/projects/${projectId}/tasks/${id}`), { method: "DELETE" }),
    /** Las entregas de un proyecto (ADR-065), de la última a la primera. */
    deliveries: (ws: string, projectId: string) =>
      json(inWorkspace(ws, `/projects/${projectId}/deliveries`), deliveries.parseDeliveries),
    delivery: (ws: string, projectId: string, id: string) =>
      json(
        inWorkspace(ws, `/projects/${projectId}/deliveries/${id}`),
        deliveries.parseFullDelivery,
        { maxBytes: DELIVERY_MAX_BYTES },
      ),
    /** Lo que diría el mapa en una entrega hecha ahora. */
    previewDelivery: (ws: string, projectId: string) =>
      json(inWorkspace(ws, `/projects/${projectId}/deliveries/preview`), deliveries.parsePreview, {
        maxBytes: DELIVERY_MAX_BYTES,
      }),
    createDelivery: (ws: string, projectId: string, delivery: deliveries.NewDelivery) =>
      json(inWorkspace(ws, `/projects/${projectId}/deliveries`), deliveries.parseDelivery, {
        method: "POST",
        body: delivery,
      }),
    deleteDelivery: (ws: string, projectId: string, id: string) =>
      done(inWorkspace(ws, `/projects/${projectId}/deliveries/${id}`), { method: "DELETE" }),
    /** Los informes de revisión de un proyecto (ADR-068), del último al primero. */
    reviews: (ws: string, projectId: string) =>
      json(inWorkspace(ws, `/projects/${projectId}/reviews`), reviews.parseReviews),
    review: (ws: string, projectId: string, id: string) =>
      json(inWorkspace(ws, `/projects/${projectId}/reviews/${id}`), reviews.parseFullReview, {
        maxBytes: REVIEW_MAX_BYTES,
      }),
    /** El borrador, si hay, y lo que dice el último mapa. */
    reviewDraft: (ws: string, projectId: string) =>
      json(inWorkspace(ws, `/projects/${projectId}/reviews/draft`), reviews.parseReviewWork, {
        maxBytes: REVIEW_MAX_BYTES,
      }),
    /** `revision`: la del borrador que se leyó, o 0 si no había. */
    saveReviewDraft: (ws: string, projectId: string, revision: number, content: ReviewDraft) =>
      json(inWorkspace(ws, `/projects/${projectId}/reviews/draft`), reviews.parseSavedDraft, {
        method: "PUT",
        body: { revision, content },
      }),
    /** Cierra el borrador guardado. */
    closeReview: (ws: string, projectId: string, seen: { analysisId: string; revision: number }) =>
      json(inWorkspace(ws, `/projects/${projectId}/reviews`), reviews.parseReview, {
        method: "POST",
        body: seen,
      }),
    deleteReview: (ws: string, projectId: string, id: string) =>
      done(inWorkspace(ws, `/projects/${projectId}/reviews/${id}`), { method: "DELETE" }),
    /** Los pasos del traspaso y las cuentas que pasan al cliente (ADR-065). */
    handover: (ws: string, projectId: string) =>
      json(inWorkspace(ws, `/projects/${projectId}/handover`), parseHandover),
    markHandoverStep: (ws: string, projectId: string, step: HandoverStep, mark: HandoverMark) =>
      json(inWorkspace(ws, `/projects/${projectId}/handover/steps/${step}`), parseHandover, {
        method: "PUT",
        body: mark,
      }),
    /** Una cuenta que no está se añade. */
    markHandoverAccount: (
      ws: string,
      projectId: string,
      account: HandoverMark & { name: string },
    ) =>
      json(inWorkspace(ws, `/projects/${projectId}/handover/accounts`), parseHandover, {
        method: "PUT",
        body: account,
      }),
    deleteHandoverAccount: (ws: string, projectId: string, id: string) =>
      done(inWorkspace(ws, `/projects/${projectId}/handover/accounts/${id}`), {
        method: "DELETE",
      }),
    /** Los archivos con los que nacería un proyecto (ADR-063). No crea nada. */
    previewStart: (ws: string, pieces: parse.StartPieces) =>
      json(inWorkspace(ws, "/start/preview"), parse.parseFiles, { method: "POST", body: pieces }),
    /** Los escribe en el repositorio vacío del proyecto y pide su mapa. */
    startProject: (ws: string, projectId: string, pieces: parse.StartPieces) =>
      done(inWorkspace(ws, `/projects/${projectId}/start`), {
        method: "POST",
        body: pieces,
        timeoutMs: PROPOSE_TIMEOUT_MS,
      }),
    /** Como `startGithub`, para la app que propone cambios. */
    startEditing: (ws: string, install: boolean) =>
      json(inWorkspace(ws, "/github/edits"), parse.parseGithubUrl, {
        method: "POST",
        body: { install },
      }),

    /** Los repositorios de GitHub conectados, y si la API tiene GitHub configurado. */
    github: (ws: string) => json(inWorkspace(ws, "/github/repositories"), parse.parseGithub),
    /** Los que esta persona puede conectar, según lo último que dijo GitHub. */
    githubOffers: (ws: string) =>
      json(inWorkspace(ws, "/github/available"), parse.parseGithubOffers, {
        maxBytes: OFFERS_MAX_BYTES,
      }),
    /** Devuelve la dirección de GitHub a la que ir; con `install`, a elegir repositorios. */
    startGithub: (ws: string, install: boolean) =>
      json(inWorkspace(ws, "/github/connect"), parse.parseGithubUrl, {
        method: "POST",
        body: { install },
      }),
    connectRepository: (ws: string, githubId: number, projectId?: string) =>
      done(inWorkspace(ws, "/github/repositories"), {
        method: "POST",
        body: { githubId, ...(projectId === undefined ? {} : { projectId }) },
      }),
    disconnectRepository: (ws: string, id: string) =>
      done(inWorkspace(ws, `/github/repositories/${id}`), { method: "DELETE" }),

    members: (ws: string) => json(inWorkspace(ws, "/members"), parse.parseMembers),
    setRole: (ws: string, userId: string, role: Role) =>
      done(inWorkspace(ws, `/members/${userId}`), { method: "PATCH", body: { role } }),
    removeMember: (ws: string, userId: string) =>
      done(inWorkspace(ws, `/members/${userId}`), { method: "DELETE" }),
    invitations: (ws: string) => json(inWorkspace(ws, "/invitations"), parse.parseInvitations),
    /** Devuelve el enlace, que solo se ve una vez. */
    invite: (ws: string, email: string, role: Role) => {
      const body = { email, role };
      return json(inWorkspace(ws, "/invitations"), parse.parseInvitationUrl, {
        method: "POST",
        body,
      });
    },
    revokeInvitation: (ws: string, id: string) =>
      done(inWorkspace(ws, `/invitations/${id}`), { method: "DELETE" }),
    tokens: (ws: string) => json(inWorkspace(ws, "/tokens"), parse.parseTokens),
    /** Devuelve el token, que solo se ve una vez. */
    createToken: (ws: string, token: { name: string; canWrite: boolean; days: number }) => {
      const scopes = token.canWrite ? ["read", "write"] : ["read"];
      const body = { name: token.name, scopes, days: token.days };
      return json(inWorkspace(ws, "/tokens"), parse.parseNewToken, { method: "POST", body });
    },
    revokeToken: (ws: string, id: string) =>
      done(inWorkspace(ws, `/tokens/${id}`), { method: "DELETE" }),
  };
}

export function useSession(client: ApiClient): SessionState {
  return useSyncExternalStore(client.session.subscribe, client.session.get);
}
