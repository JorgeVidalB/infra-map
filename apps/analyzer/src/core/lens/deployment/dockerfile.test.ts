import { describe, expect, it } from "vitest";
import { finalBase, finalUser, MAX_INSTRUCTIONS, readDockerfile } from "./dockerfile.ts";

const lines = (...rows: string[]) => rows.join("\n");
const user = (text: string) => finalUser(readDockerfile(text)?.stages ?? []);

describe("readDockerfile (ADR-031, E2)", () => {
  it("sin FROM no es un Dockerfile", () => {
    expect(readDockerfile("# solo un comentario\nRUN echo hola\n")).toBeUndefined();
  });

  it("etapas, alias y la imagen final siguiendo FROM <etapa>", () => {
    const facts = readDockerfile(
      lines(
        "FROM --platform=$BUILDPLATFORM node:20-alpine AS build",
        "RUN npm ci",
        "FROM build AS test",
        "FROM nginx:1.27@sha256:" + "a".repeat(64),
        "COPY --from=build /app/dist /usr/share/nginx/html",
      ),
    );
    expect(facts?.stages.map((s) => s.base.kind)).toEqual(["image", "stage", "image"]);
    expect(finalBase(facts?.stages ?? [])).toMatchObject({ short: "nginx", digest: true });
  });

  it("une las líneas de continuación y salta los comentarios dentro de ellas", () => {
    const facts = readDockerfile(
      lines(
        "FROM debian:12",
        "RUN apt-get update && \\",
        "    # comentario",
        "    curl -fsSL https://example.com/install.sh \\",
        "    | bash",
        "ADD https://example.com/tool.tgz /opt/",
        "ADD ./local.tgz /opt/",
      ),
    );
    expect(facts?.pipeShellLines).toEqual([2]);
    expect(facts?.addUrlLines).toEqual([6]);
  });

  it("usuario final: USER de la etapa final o de la que parte; si no, root", () => {
    expect(user("FROM node:20\nUSER node\n")).toBe("user");
    expect(user("FROM node:20\nUSER node\nUSER 0:0\n")).toBe("root");
    expect(user("FROM node:20 AS base\nUSER app\nFROM base\n")).toBe("user");
    expect(user("FROM node:20 AS base\nUSER app\nFROM python:3.12\n")).toBe("root");
    expect(user("FROM node:20\nUSER $APP_USER\n")).toBe("unknown");
    expect(user("FROM $BASE\n")).toBe("unknown");
    expect(user("FROM gcr.io/distroless/nodejs20-debian12:nonroot\n")).toBe("user");
  });

  it("imágenes con variables o sin formato válido no se juzgan", () => {
    const facts = readDockerfile("FROM ${REGISTRY}/app:${TAG}\nFROM scratch\n");
    expect(facts?.stages.map((s) => s.base.kind)).toEqual(["unknown", "scratch"]);
  });

  it(`mira como mucho ${MAX_INSTRUCTIONS} instrucciones`, () => {
    const text = `FROM alpine:3\n${"RUN true\n".repeat(MAX_INSTRUCTIONS)}RUN curl x | sh\n`;
    expect(readDockerfile(text)?.pipeShellLines).toEqual([]);
  });
});
