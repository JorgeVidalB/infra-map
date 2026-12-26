import { describe, expect, it } from "vitest";

import { ConfigError, loadConfig, loadDatabaseUrl } from "./config.ts";

const SECRET_URL = "postgresql://user:s3cr3t-value@db.example.com/app";

function configError(load: () => unknown): string {
  try {
    load();
  } catch (error) {
    return error instanceof ConfigError ? error.message : "otro error";
  }
  return "sin error";
}

const DB = { DATABASE_URL: SECRET_URL };
const GATEWAY_KEY = "k".repeat(43);

describe("loadConfig", () => {
  it("usa valores por defecto seguros", () => {
    expect(loadConfig(DB)).toStrictEqual({
      host: "127.0.0.1",
      port: 3000,
      logLevel: "info",
      databaseUrl: SECRET_URL,
      graphMaxBytes: 5 * 1024 * 1024,
      trustProxyHops: 0,
      gatewayKeys: [],
      login: undefined,
      github: undefined,
      editor: undefined,
      jobs: undefined,
    });
  });

  it("el login solo necesita el origen de la web, con dominio", () => {
    expect(loadConfig(DB).login).toBeUndefined();
    const origins = ["http://localhost:5173", "https://web.example.com"];
    for (const webOrigin of origins) {
      const env = { ...DB, WEB_ORIGIN: webOrigin, GATEWAY_KEYS: GATEWAY_KEY };
      expect(loadConfig(env).login).toStrictEqual({ webOrigin });
    }
    const bad = ["valor-malo/", "http://web.example.com", "https://203.0.113.7", "http://[::1]:80"];
    for (const value of [...bad, "http://127.0.0.1:5173"]) {
      const message = configError(() => loadConfig({ ...DB, WEB_ORIGIN: value }));
      expect(message).toContain("WEB_ORIGIN");
      expect(message).not.toContain(value);
    }
  });

  it("publicada con https, exige la clave del Worker", () => {
    const env = { ...DB, WEB_ORIGIN: "https://web.example.com" };
    expect(configError(() => loadConfig(env))).toContain("GATEWAY_KEYS");
    const two = `${GATEWAY_KEY},${"j".repeat(43)}`;
    expect(loadConfig({ ...env, GATEWAY_KEYS: two }).gatewayKeys).toHaveLength(2);
    for (const value of ["corta", `${two},${GATEWAY_KEY}`, `${GATEWAY_KEY},`]) {
      const message = configError(() => loadConfig({ ...env, GATEWAY_KEYS: value }));
      expect(message).toContain("GATEWAY_KEYS");
      expect(message).not.toContain(value);
    }
  });

  it("lee TRUST_PROXY_HOPS de 0 a 3", () => {
    expect(loadConfig({ ...DB, TRUST_PROXY_HOPS: "1" }).trustProxyHops).toBe(1);
    for (const value of ["4", "-1", "1.5", "true", "01"]) {
      expect(configError(() => loadConfig({ ...DB, TRUST_PROXY_HOPS: value }))).toContain(
        "TRUST_PROXY_HOPS",
      );
    }
  });

  it.each([
    "*",
    "https://*.example.com",
    "https://example.com/",
    "https://example.com/ruta",
    "http://example.com",
    "ftp://example.com",
    "https://usuario:clave@example.com",
    "null",
  ])("rechaza WEB_ORIGIN=%s sin citarlo", (value) => {
    const message = configError(() => loadConfig({ ...DB, WEB_ORIGIN: value }));
    expect(message).toContain("WEB_ORIGIN");
    expect(message).not.toContain(value);
  });

  it("lee HOST, PORT, LOG_LEVEL y GRAPH_MAX_BYTES", () => {
    const env = {
      ...DB,
      HOST: "0.0.0.0",
      PORT: "8080",
      LOG_LEVEL: "warn",
      GRAPH_MAX_BYTES: "2048",
    };
    expect(loadConfig(env)).toMatchObject({
      host: "0.0.0.0",
      port: 8080,
      logLevel: "warn",
      graphMaxBytes: 2048,
    });
  });

  it("exige DATABASE_URL", () => {
    expect(configError(() => loadConfig({}))).toBe("falta DATABASE_URL");
  });

  it.each(["100", "52428801", "5MB", "-1"])("rechaza GRAPH_MAX_BYTES=%j", (value) => {
    expect(configError(() => loadConfig({ ...DB, GRAPH_MAX_BYTES: value }))).toMatch(
      /^GRAPH_MAX_BYTES/,
    );
  });

  it.each(["0", "65536", "80a", "-1", "1e3", " 80", "123456"])("rechaza PORT=%j", (port) => {
    expect(configError(() => loadConfig({ ...DB, PORT: port }))).toBe(
      "PORT debe ser un entero de 1 a 65535",
    );
  });

  it("rechaza un HOST con caracteres no válidos", () => {
    expect(configError(() => loadConfig({ ...DB, HOST: "http://x/y" }))).toBe(
      "HOST no es un nombre de host válido",
    );
  });

  it("rechaza un LOG_LEVEL desconocido sin citarlo", () => {
    expect(configError(() => loadConfig({ ...DB, LOG_LEVEL: "verbose-xyz" }))).not.toContain(
      "verbose-xyz",
    );
  });
});

describe("GitHub App", () => {
  const GITHUB = {
    ...DB,
    WEB_ORIGIN: "http://localhost:5173",
    GITHUB_APP_CLIENT_ID: "Iv23.prueba",
    GITHUB_APP_CLIENT_SECRET: "secreto-de-prueba-de-la-app",
    GITHUB_APP_SLUG: "infra-map-dev",
  };

  it("sin configurar, no hay", () => {
    expect(loadConfig(DB).github).toBeUndefined();
  });

  it("lee las tres variables", () => {
    expect(loadConfig(GITHUB).github).toStrictEqual({
      clientId: "Iv23.prueba",
      clientSecret: "secreto-de-prueba-de-la-app",
      slug: "infra-map-dev",
    });
  });

  it.each([
    ["GITHUB_APP_CLIENT_ID", ""],
    ["GITHUB_APP_CLIENT_SECRET", "corto"],
    ["GITHUB_APP_SLUG", "../otra"],
  ])("rechaza %s=%j sin citarlo", (name, value) => {
    expect(configError(() => loadConfig({ ...GITHUB, [name]: value }))).toBe(
      `${name} falta o no tiene un formato válido`,
    );
  });

  it("exige el login", () => {
    expect(configError(() => loadConfig({ ...GITHUB, WEB_ORIGIN: "" }))).toMatch(/WEB_ORIGIN/);
  });
});

describe("app que propone cambios", () => {
  const EDITOR = {
    ...DB,
    WEB_ORIGIN: "http://localhost:5173",
    GITHUB_APP_CLIENT_ID: "Iv23.lee",
    GITHUB_APP_CLIENT_SECRET: "secreto-de-prueba-de-la-app",
    GITHUB_APP_SLUG: "infra-map-dev",
    GITHUB_EDITOR_CLIENT_ID: "Iv23.propone",
    GITHUB_EDITOR_CLIENT_SECRET: "secreto-de-prueba-de-la-otra",
    GITHUB_EDITOR_SLUG: "infra-map-cambios-dev",
    GITHUB_EDITOR_PRIVATE_KEY_FILE: "/claves/cambios.pem",
  };

  it("lee sus cuatro variables", () => {
    expect(loadConfig(EDITOR).editor).toStrictEqual({
      clientId: "Iv23.propone",
      clientSecret: "secreto-de-prueba-de-la-otra",
      slug: "infra-map-cambios-dev",
      privateKeyFile: "/claves/cambios.pem",
    });
  });

  it.each([
    ["GITHUB_EDITOR_CLIENT_SECRET", ""],
    ["GITHUB_EDITOR_SLUG", "../otra"],
    ["GITHUB_EDITOR_PRIVATE_KEY_FILE", "relativa.pem"],
    // Tiene que ser otra app: la que lee no puede escribir.
    ["GITHUB_EDITOR_CLIENT_ID", "Iv23.lee"],
  ])("rechaza %s=%j", (name, value) => {
    expect(configError(() => loadConfig({ ...EDITOR, [name]: value }))).toContain(name);
  });

  it("exige la que lee", () => {
    const env = {
      ...EDITOR,
      GITHUB_APP_CLIENT_ID: "",
      GITHUB_APP_CLIENT_SECRET: "",
      GITHUB_APP_SLUG: "",
    };
    expect(configError(() => loadConfig(env))).toContain("GITHUB_APP_CLIENT_ID");
  });
});

describe("loadDatabaseUrl", () => {
  it("acepta postgres:// y postgresql://", () => {
    expect(loadDatabaseUrl({ DATABASE_URL: SECRET_URL })).toBe(SECRET_URL);
  });

  it("exige DATABASE_URL", () => {
    expect(configError(() => loadDatabaseUrl({}))).toBe("falta DATABASE_URL");
  });

  it("rechaza otro esquema sin citar el valor", () => {
    expect(
      configError(() => loadDatabaseUrl({ DATABASE_URL: "mysql://u:s3cr3t-value@h/db" })),
    ).not.toContain("s3cr3t");
  });
});

describe("análisis en segundo plano", () => {
  const JOBS = {
    ...DB,
    WEB_ORIGIN: "https://web.example.com",
    GATEWAY_KEYS: GATEWAY_KEY,
    GITHUB_APP_CLIENT_ID: "Iv23.prueba",
    GITHUB_APP_CLIENT_SECRET: "secreto-de-prueba-de-la-app",
    GITHUB_APP_SLUG: "infra-map-dev",
    GITHUB_APP_PRIVATE_KEY_FILE: "/claves/app.pem",
    ANALYSIS_WORKER_PATH: "/app/worker/main.mjs",
  };

  it("necesita las dos rutas, absolutas, y GitHub", () => {
    expect(loadConfig(JOBS).jobs).toStrictEqual({
      privateKeyFile: "/claves/app.pem",
      launcher: { kind: "local", workerPath: "/app/worker/main.mjs" },
      refreshMinutes: 5,
    });
    for (const name of ["GITHUB_APP_PRIVATE_KEY_FILE", "ANALYSIS_WORKER_PATH"]) {
      expect(configError(() => loadConfig({ ...JOBS, [name]: "" }))).toContain(name);
      expect(configError(() => loadConfig({ ...JOBS, [name]: "relativa" }))).toContain(name);
    }
    const { DATABASE_URL, GITHUB_APP_PRIVATE_KEY_FILE } = JOBS;
    expect(configError(() => loadConfig({ DATABASE_URL, GITHUB_APP_PRIVATE_KEY_FILE }))).toContain(
      "GITHUB_APP_CLIENT_ID",
    );
  });

  it("en la nube, un trabajo de Cloud Run y su cuenta, sin programa local", () => {
    const cloud = {
      ...JOBS,
      ANALYSIS_WORKER_PATH: "",
      ANALYSIS_JOB: "projects/proyecto-dev/locations/europe-west3/jobs/infra-map-analyze",
      ANALYSIS_JOB_ACCOUNT: "analyze-runtime@proyecto-dev.iam.gserviceaccount.com",
      TASKS_QUEUE: "projects/proyecto-dev/locations/europe-west3/queues/infra-map",
      TASKS_ACCOUNT: "tasks-invoker@proyecto-dev.iam.gserviceaccount.com",
      API_URL: "https://infra-map-api-1234.europe-west3.run.app",
    };
    expect(loadConfig(cloud).jobs?.launcher).toStrictEqual({
      kind: "cloud",
      job: cloud.ANALYSIS_JOB,
      account: cloud.ANALYSIS_JOB_ACCOUNT,
      audience: "https://web.example.com",
      queue: cloud.TASKS_QUEUE,
      tasksAccount: cloud.TASKS_ACCOUNT,
      apiUrl: cloud.API_URL,
    });
    const bad = {
      ANALYSIS_WORKER_PATH: "/app/worker/main.mjs",
      ANALYSIS_JOB: "projects/x/../y",
      ANALYSIS_JOB_ACCOUNT: "alguien@example.com",
      TASKS_QUEUE: "cola",
      // Cada cuenta, para una sola cosa.
      TASKS_ACCOUNT: cloud.ANALYSIS_JOB_ACCOUNT,
      API_URL: "https://otra.example.com",
    };
    for (const [name, value] of Object.entries(bad)) {
      expect(configError(() => loadConfig({ ...cloud, [name]: value }))).toContain(name);
    }
    expect(configError(() => loadConfig({ ...cloud, ANALYSIS_JOB_ACCOUNT: "" }))).toContain(
      "ANALYSIS_JOB_ACCOUNT",
    );
  });

  const refresh = (value: string) =>
    loadConfig({ ...JOBS, ANALYSIS_REFRESH_MINUTES: value }).jobs?.refreshMinutes;

  it("cada cuánto se busca código nuevo", () => {
    expect(refresh("0")).toBe(0);
    expect(refresh("1440")).toBe(1440);
    for (const value of ["1441", "-1", "1.5", "cinco"]) {
      expect(configError(() => refresh(value))).toContain("ANALYSIS_REFRESH_MINUTES");
    }
  });

  const secret = (value: string) =>
    loadConfig({ ...JOBS, GITHUB_APP_WEBHOOK_SECRET: value }).github?.webhookSecret;

  it("la firma de los avisos es opcional, pero no corta", () => {
    expect(secret("")).toBeUndefined();
    expect(secret("a".repeat(32))).toBe("a".repeat(32));
    for (const value of ["corta", "a ".repeat(20)]) {
      expect(configError(() => secret(value))).toContain("GITHUB_APP_WEBHOOK_SECRET");
      expect(configError(() => secret(value))).not.toContain(value);
    }
  });
});
