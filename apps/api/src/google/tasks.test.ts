import { expect, it, vi } from "vitest";

import { GoogleError } from "./access-token.ts";
import { taskQueue } from "./tasks.ts";

const QUEUE = "projects/proyecto-dev/locations/europe-west3/queues/infra-map";

function setup(status = 200) {
  const google = vi.fn<typeof fetch>(async () => Response.json({}, { status }));
  const createTask = taskQueue({
    queue: QUEUE,
    apiUrl: "https://api.run.app",
    account: "tareas@proyecto-dev.iam.gserviceaccount.com",
    audience: "https://web.example.com",
    fetch: google,
    accessToken: async () => "acceso",
  });
  return { google, createTask };
}

it("pide una llamada a la API con la identidad de las tareas", async () => {
  const { google, createTask } = setup();
  const at = new Date("2027-01-01T00:00:00Z");
  await createTask({ path: "/v1/tasks/refresh", body: { githubId: 42 }, at, name: "una" });
  const [url, init] = google.mock.calls[0] ?? [];
  expect(url).toBe(`https://cloudtasks.googleapis.com/v2/${QUEUE}/tasks`);
  expect(new Headers(init?.headers).get("authorization")).toBe("Bearer acceso");
  expect(JSON.parse(String(init?.body))).toStrictEqual({
    task: {
      name: `${QUEUE}/tasks/una`,
      scheduleTime: "2027-01-01T00:00:00.000Z",
      httpRequest: {
        url: "https://api.run.app/v1/tasks/refresh",
        httpMethod: "POST",
        headers: { "content-type": "application/json" },
        body: Buffer.from('{"githubId":42}').toString("base64"),
        oidcToken: {
          serviceAccountEmail: "tareas@proyecto-dev.iam.gserviceaccount.com",
          audience: "https://web.example.com",
        },
      },
    },
  });
});

it("una con nombre que ya existe no es un fallo; lo demás, sí", async () => {
  const repeated = setup(409).createTask;
  await expect(repeated({ path: "/x", name: "una" })).resolves.toBeUndefined();
  await expect(repeated({ path: "/x" })).rejects.toThrow(GoogleError);
  await expect(setup(403).createTask({ path: "/x", name: "una" })).rejects.toThrow(GoogleError);
});
