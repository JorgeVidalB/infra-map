import { describe, expect, it } from "vitest";
import { readWorkflow, safeDirectory } from "./workflow.ts";

const SHA = "0123456789abcdef0123456789abcdef01234567";

describe("readWorkflow (ADR-031, E3 y E4)", () => {
  it("no es un workflow si no hay jobs o el YAML no es válido", () => {
    expect(readWorkflow("on: push\n")).toBeUndefined();
    expect(readWorkflow("jobs: [\n")).toBeUndefined();
    expect(readWorkflow("on: push\njobs:\n  a: !!js/function x\n")).toBeUndefined();
  });

  it("disparadores conocidos, jobs, permisos y acciones sin fijar", () => {
    const facts = readWorkflow(
      [
        "on:",
        "  push: { branches: [main] }",
        "  pull_request_target:",
        "  inventado:",
        "jobs:",
        "  check:",
        "    permissions: { contents: read }",
        "    steps:",
        "      - uses: actions/checkout@v4",
        `      - uses: pnpm/action-setup@${SHA}`,
        "      - uses: some-org/tool@v1",
        "      - uses: some-org/tool/sub@main",
        "      - uses: ./local-action",
        "      - uses: docker://alpine:3",
        "  deploy:",
        "    steps:",
        "      - run: echo hola",
        "",
      ].join("\n"),
    );
    expect(facts).toMatchObject({
      triggers: ["pull_request_target", "push"],
      jobs: 2,
      pullRequestTarget: true,
      checksOut: true,
      missingPermissions: true,
      unpinnedActions: 1,
      deployments: [],
      pushesImage: false,
    });
  });

  it("permissions a nivel del workflow cubre todos los jobs", () => {
    const facts = readWorkflow("on: [push]\npermissions: {}\njobs:\n  a:\n    steps: []\n");
    expect(facts?.missingPermissions).toBe(false);
  });

  it("destinos por acción y por comando, con su carpeta de trabajo", () => {
    const facts = readWorkflow(
      [
        "on: push",
        "defaults:",
        "  run:",
        "    working-directory: ./apps/api/",
        "jobs:",
        "  web:",
        "    steps:",
        "      - uses: cloudflare/wrangler-action@v3",
        "        with: { workingDirectory: apps/web }",
        "      - run: cd apps/docs && npx wrangler deploy",
        "  api:",
        "    steps:",
        "      - run: flyctl deploy --remote-only",
        "      - run: fly deploy",
        "      - uses: docker/build-push-action@v6",
        "        with: { push: true }",
        "      - run: kubectl apply -f k8s/",
        "        working-directory: ../fuera",
        "",
      ].join("\n"),
    );
    expect(facts?.deployments.map((d) => `${d.target.slug}@${d.directory ?? "-"}`)).toEqual([
      "cloudflare@apps/web",
      "cloudflare@apps/docs",
      "fly@apps/api",
      "kubernetes@apps/api",
    ]);
    expect(facts?.pushesImage).toBe(true);
  });

  it("anota el servicio concreto de la nube cuando la acción o el comando lo dicen", () => {
    const facts = readWorkflow(
      [
        "on: push",
        "jobs:",
        "  api:",
        "    steps:",
        "      - run: gcloud run deploy api --source api --region us-central1",
        "      - uses: google-github-actions/deploy-cloudrun@v2",
        "      - run: gcloud functions deploy tarea",
        "  web:",
        "    steps:",
        "      - run: cd web && npx wrangler pages deploy dist --project-name app",
        "      - run: npx wrangler deploy",
        "      - uses: cloudflare/wrangler-action@v3",
        "      - uses: cloudflare/wrangler-action@v3",
        "        with: { command: pages deploy web/dist --project-name app }",
        "",
      ].join("\n"),
    );
    expect(
      facts?.deployments.map((d) => `${d.target.slug}@${d.directory ?? "-"}:${d.service ?? "-"}`),
    ).toEqual([
      "google-cloud@-:gcp.cloudrun",
      "google-cloud@-:gcp.functions",
      "cloudflare@web:cloudflare.pages",
      "cloudflare@-:cloudflare.workers",
      "cloudflare@-:-",
      "cloudflare@-:cloudflare.pages",
    ]);
  });

  it("safeDirectory normaliza y rechaza lo que no es una carpeta del repo", () => {
    expect(safeDirectory("./apps/web/")).toBe("apps/web");
    expect(safeDirectory(".")).toBe("");
    expect(safeDirectory("/abs")).toBeUndefined();
    expect(safeDirectory("a/../../b")).toBeUndefined();
    expect(safeDirectory("${{ matrix.dir }}")).toBeUndefined();
    expect(safeDirectory(3)).toBeUndefined();
  });
});
