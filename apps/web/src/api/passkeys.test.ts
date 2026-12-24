import { expect, it } from "vitest";
import { askPasskey, createPasskey, deviceName } from "./passkeys.ts";

it("sin llaves de acceso en el navegador, lo dice", async () => {
  expect(await askPasskey({})).toStrictEqual({ ok: false, error: "unsupported" });
  expect(await createPasskey({})).toStrictEqual({ ok: false, error: "unsupported" });
});

it.each([
  ["Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)", "Mi iPhone"],
  ["Mozilla/5.0 (Linux; Android 16)", "Mi Android"],
  ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "Mi Mac"],
  ["otro", "Mi dispositivo"],
])("%s se llama %s", (userAgent, name) => {
  expect(deviceName(userAgent)).toBe(name);
});
