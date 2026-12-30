/** Guarda solo el borrador del informe de revisión (ADR-068): los guardados van de uno en uno y en orden. */
import type { ReviewDraft } from "@infra-map/graph-schema/review-report";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ApiErrorCode, ApiResult } from "../api/errors.ts";
import type { SavedDraft } from "../api/parse-reviews.ts";

/** Cuánto se espera sin escribir antes de guardar. */
export const SAVE_DELAY_MS = 1500;

export type SaveState =
  | { status: "idle" | "waiting" | "saving" | "saved" }
  | { status: "failed"; error: ApiErrorCode };

export function useDraftSaver(
  save: (revision: number, content: ReviewDraft) => Promise<ApiResult<SavedDraft>>,
  initialRevision: number,
) {
  const [state, setState] = useState<SaveState>({ status: "idle" });
  const work = useRef<{
    pending: ReviewDraft | undefined;
    revision: number;
    timer: ReturnType<typeof setTimeout> | undefined;
    queue: Promise<boolean>;
  }>({
    pending: undefined,
    revision: initialRevision,
    timer: undefined,
    queue: Promise.resolve(true),
  });

  /** Guarda lo que falte. Da la revisión guardada, o nada si no se pudo. */
  const flush = useCallback(async (): Promise<number | undefined> => {
    const now = work.current;
    clearTimeout(now.timer);
    now.queue = now.queue.then(async () => {
      const content = now.pending;
      if (content === undefined) return true;
      now.pending = undefined;
      setState({ status: "saving" });
      const result = await save(now.revision, content);
      if (!result.ok) {
        // Lo escrito mientras tanto es más nuevo.
        now.pending ??= content;
        setState({ status: "failed", error: result.error });
        return false;
      }
      now.revision = result.value.revision;
      setState({ status: now.pending === undefined ? "saved" : "waiting" });
      return true;
    });
    return (await now.queue) ? now.revision : undefined;
  }, [save]);

  const change = useCallback(
    (content: ReviewDraft) => {
      const now = work.current;
      now.pending = content;
      clearTimeout(now.timer);
      now.timer = setTimeout(() => void flush(), SAVE_DELAY_MS);
      setState({ status: "waiting" });
    },
    [flush],
  );

  // Al salir de la pantalla se guarda lo que quede.
  useEffect(() => () => void flush(), [flush]);

  // Al cerrar la pestaña ya no da tiempo: el navegador pregunta.
  const isUnsaved = state.status !== "idle" && state.status !== "saved";
  useEffect(() => {
    if (!isUnsaved) return undefined;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isUnsaved]);

  return { state, change, flush };
}
