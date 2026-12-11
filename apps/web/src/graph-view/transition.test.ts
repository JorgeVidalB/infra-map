import { describe, expect, it } from "vitest";
import type { LaidOutView, PlacedNode } from "../graph/layout.ts";
import {
  ARRIVE_MS,
  arriveStep,
  fittedOrigin,
  LEAVE_MS,
  leaveStep,
  transitionBetween,
} from "./transition.ts";

function node(id: string, x: number, y: number): PlacedNode {
  return {
    id,
    name: id,
    kind: "backend",
    level: 1,
    ref: false,
    hasChildren: true,
    x,
    y,
    width: 100,
    height: 100,
  };
}

function view(path: string[], nodes: PlacedNode[] = []): LaidOutView {
  return {
    id: path.at(-1) ?? "root",
    trail: path.map((id) => ({ id, name: id })),
    nodes,
    edges: [],
    source: "elk",
  };
}

describe("transitionBetween (tarea 4.3, N5)", () => {
  const root = view(["root"]);
  const nova = view(["root", "nova"]);
  const auth = view(["root", "nova", "web", "auth"]);
  const api = view(["root", "nova", "api"]);

  it("al entrar, desde el nodo de la vista vieja", () => {
    expect(transitionBetween(root, nova)).toEqual({ direction: "in", nodeId: "nova" });
    expect(transitionBetween(nova, auth)).toEqual({ direction: "in", nodeId: "web" });
  });

  it("al subir, desde el nodo de la vista nueva del que se venía", () => {
    expect(transitionBetween(auth, nova)).toEqual({ direction: "out", nodeId: "web" });
    expect(transitionBetween(auth, root)).toEqual({ direction: "out", nodeId: "nova" });
  });

  it("entre ramas, sin nodo (desde el centro); la misma vista, ninguna", () => {
    expect(transitionBetween(auth, api)).toEqual({ direction: "out" });
    expect(transitionBetween(api, auth)).toEqual({ direction: "in" });
    expect(transitionBetween(nova, view(["root", "nova"]))).toBeUndefined();
  });
});

describe("fittedOrigin", () => {
  const fitted = view(["root"], [node("a", 0, 0), node("b", 900, 0), node("c", 450, 400)]);

  it("sitúa el nodo en el lienzo encuadrado", () => {
    // Caja de 1000×500 con un 10 % del marco por lado en un marco de 1250×625: escala 1.
    expect(fittedOrigin(fitted, "a", 1250, 625)).toBe("175px 113px");
    expect(fittedOrigin(fitted, "c", 1250, 625)).toBe("625px 513px");
    // Marco de la mitad: escala 0,5.
    expect(fittedOrigin(fitted, "b", 625, 312.5)).toBe("538px 56px");
  });

  it("sin nodo o sin tamaño, el centro", () => {
    expect(fittedOrigin(fitted, "x", 1250, 625)).toBe("50% 50%");
    expect(fittedOrigin(fitted, "a", 0, 0)).toBe("50% 50%");
  });
});

describe("pasos de la animación (como el mock)", () => {
  it("sale en 230 ms y llega en 300 ms, desde el mismo punto", () => {
    const leave = leaveStep("in", "10px 20px");
    const arrive = arriveStep("in", "10px 20px");
    expect(leave.options.duration).toBe(LEAVE_MS);
    expect(arrive.options.duration).toBe(ARRIVE_MS);
    expect([LEAVE_MS, ARRIVE_MS]).toEqual([230, 300]);
    expect(leave.keyframes.at(-1)).toMatchObject({ transform: "scale(1.9)", opacity: 0 });
    expect(arrive.keyframes[0]).toMatchObject({ transform: "scale(0.82)", opacity: 0 });
    expect(leaveStep("out", "0 0").keyframes.at(-1)).toMatchObject({ transform: "scale(0.7)" });
    expect(arriveStep("out", "0 0").keyframes[0]).toMatchObject({ transform: "scale(1.25)" });
    for (const frame of [...leave.keyframes, ...arrive.keyframes]) {
      expect(frame.transformOrigin).toBe("10px 20px");
    }
  });
});
