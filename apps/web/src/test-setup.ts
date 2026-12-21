import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterEach } from "vitest";

// Sin `globals` de Vitest, Testing Library no desmonta solo entre tests.
afterEach(cleanup);

// El layout con ELK corre en un worker y en la CI, con carga, puede pasar del segundo que
// `findBy…` espera por defecto (pasó con el ejemplo de infra-map, que creció en la 6A.4).
configure({ asyncUtilTimeout: 3000 });

// jsdom no tiene ResizeObserver ni DOMMatrixReadOnly, que React Flow usa para medir el lienzo.
class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

class DOMMatrixReadOnlyStub {
  m22: number;
  constructor(transform?: string) {
    const scale = /scale\(([\d.]+)\)/.exec(transform ?? "")?.[1];
    this.m22 = scale === undefined ? 1 : Number(scale);
  }
}

globalThis.ResizeObserver ??= ResizeObserverStub;
globalThis.DOMMatrixReadOnly ??= DOMMatrixReadOnlyStub as unknown as typeof DOMMatrixReadOnly;
