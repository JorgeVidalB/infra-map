import { createContext } from "react";

/** Lo que se puede hacer con un nodo del lienzo. Lo da `GraphCanvas` a cada nodo. */
export interface NodeActions {
  /** Entrar en el nodo (ver su vista por dentro). */
  enter: (nodeId: string) => void;
  /** Seleccionarlo para el panel de detalle (tarea 4.4, ADR-024, D2). */
  select: (nodeId: string) => void;
}

export const NodeActionsContext = createContext<NodeActions>({
  enter: () => {},
  select: () => {},
});
