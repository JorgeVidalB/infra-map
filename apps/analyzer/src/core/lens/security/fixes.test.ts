import type { FixableRuleId } from "@infra-map/graph-schema/alert-rules";
import { applyPatches } from "@infra-map/override/patches";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CodeParser } from "../../code/parser.ts";
import { fixFile } from "./fixes.ts";

let code: CodeParser;
beforeAll(async () => {
  code = await CodeParser.create();
});
afterAll(() => code.delete());

const SECURE = "security/cookie-without-secure";
const HTTP_ONLY = "security/cookie-without-httponly";
const DJANGO = "security/django-insecure-cookie";
const TLS = "security/tls-verification-disabled";

async function fix(path: string, ruleId: FixableRuleId, rows: string[], lines: number[]) {
  const text = rows.join("\n");
  const { patches, fixed, pending } = await fixFile(code, { path, text, ruleId, lines });
  return { rows: applyPatches(text, patches)?.split("\n"), fixed, pending };
}

describe("arreglos de avisos (tarea 11.2, ADR-061)", () => {
  it("cookies de JS: cambia solo la opción del aviso y respeta el resto", async () => {
    const rows = [
      "// ñ 🙂 antes del cambio",
      'res.cookie("sid", t, { httpOnly: false, secure: false }); // secure: false',
      'res.cookie("tema", t, { secure: false });',
    ];
    expect(await fix("src/a.ts", SECURE, rows, [2])).toEqual({
      rows: [
        rows[0],
        'res.cookie("sid", t, { httpOnly: false, secure: true }); // secure: false',
        rows[2],
      ],
      fixed: [2],
      pending: [],
    });
    const httpOnly = await fix("src/a.ts", HTTP_ONLY, rows, [2]);
    expect(httpOnly.rows?.[1]).toContain("{ httpOnly: true, secure: false }");
  });

  it("si la opción no está escrita, queda a mano", async () => {
    const rows = ['res.cookie("sid", t);', 'res.cookie("sid", t, { httpOnly: false });'];
    expect(await fix("src/a.js", HTTP_ONLY, rows, [1, 2])).toEqual({
      rows: [rows[0], 'res.cookie("sid", t, { httpOnly: true });'],
      fixed: [2],
      pending: [1],
    });
  });

  it("TLS en JS, Python y Go", async () => {
    const js = [
      "const agent = new https.Agent({ rejectUnauthorized: false });",
      'process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";',
    ];
    expect((await fix("a.js", TLS, js, [1, 2])).rows).toEqual([
      "const agent = new https.Agent({ rejectUnauthorized: true });",
      'process.env.NODE_TLS_REJECT_UNAUTHORIZED = "1";',
    ]);
    // El aviso está en la línea de la llamada; el valor, en otra.
    const python = ["import requests", "requests.get(", "    url,", "    verify=False,", ")"];
    expect(await fix("a.py", TLS, python, [2])).toEqual({
      rows: ["import requests", "requests.get(", "    url,", "    verify=True,", ")"],
      fixed: [2],
      pending: [],
    });
    const go = ["package a", "var c = &tls.Config{InsecureSkipVerify: true}"];
    expect((await fix("a.go", TLS, go, [2])).rows?.[1]).toBe(
      "var c = &tls.Config{InsecureSkipVerify: false}",
    );
  });

  it("ajustes de Django, con finales de línea de Windows", async () => {
    const rows = ["DEBUG = False\r", "SESSION_COOKIE_SECURE = False\r", ""];
    expect((await fix("app/settings.py", DJANGO, rows, [2])).rows).toEqual([
      "DEBUG = False\r",
      "SESSION_COOKIE_SECURE = True\r",
      "",
    ]);
  });

  it("solo toca las líneas pedidas", async () => {
    const rows = ["f({ rejectUnauthorized: false });", "g({ rejectUnauthorized: false });"];
    const result = await fix("a.js", TLS, rows, [2, 9]);
    expect(result).toEqual({
      rows: [rows[0], "g({ rejectUnauthorized: true });"],
      fixed: [2],
      pending: [9],
    });
  });

  it("un aviso sin arreglo en la misma línea la deja entera a mano", async () => {
    const rows = ['res.cookie("sid", t); res.cookie("jwt", t, { httpOnly: false });'];
    expect(await fix("a.js", HTTP_ONLY, rows, [1])).toEqual({ rows, fixed: [], pending: [1] });
  });

  it("otros lenguajes, tests y archivos generados quedan a mano", async () => {
    const php = ["<?php", "curl_setopt($c, CURLOPT_SSL_VERIFYPEER, false);"];
    expect((await fix("a.php", TLS, php, [2])).pending).toEqual([2]);
    const js = ["f({ rejectUnauthorized: false });"];
    expect((await fix("tests/a.js", TLS, js, [1])).pending).toEqual([1]);
    expect((await fix("notas.txt", TLS, js, [1])).pending).toEqual([1]);
    expect((await fix("a.js", TLS, [`${js[0]}//${"x".repeat(1000)}`], [1])).pending).toEqual([1]);
  });
});
