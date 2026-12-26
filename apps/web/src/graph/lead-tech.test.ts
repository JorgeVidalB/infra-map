import { describe, expect, it } from "vitest";
import { leadTech } from "./lead-tech.ts";

const tech = (...names: string[]) => names.map((name) => ({ name }));

describe("leadTech", () => {
  it("el framework va antes que el entorno, y el que envuelve a otro, primero", () => {
    expect(leadTech({ kind: "frontend", tech: tech("NodeJS", "React", "Vite") })?.name).toBe(
      "React",
    );
    expect(leadTech({ kind: "frontend", tech: tech("Next.js", "React") })?.name).toBe("Next.js");
    expect(leadTech({ kind: "backend", tech: tech("Bcrypt", "Express", "React") })?.name).toBe(
      "Express",
    );
  });

  it("sin framework conocido, la primera", () => {
    expect(leadTech({ kind: "module", tech: tech("NodeJS", "React") })?.name).toBe("NodeJS");
    expect(leadTech({ kind: "backend", tech: tech("Golang", "gRPC") })?.name).toBe("Golang");
    expect(leadTech({ kind: "frontend" })).toBeUndefined();
  });
});
