import { createContext } from "react";

/** Entrar en un nodo (ver su vista por dentro). Lo da `GraphCanvas` a cada nodo. */
export const EnterContext = createContext<(nodeId: string) => void>(() => {});
