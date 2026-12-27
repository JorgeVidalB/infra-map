import { describe, expect, it } from "vitest";
import { child, childText, parseXml, XML_MAX_BYTES } from "./xml.ts";

describe("parseXml (tarea 6A.3c, ADR-045, C3)", () => {
  it("lee elementos, atributos, texto, comentarios y CDATA", () => {
    const root = parseXml(
      '<?xml version="1.0"?>\n<!-- c -->\n<a x="1" y=\'&lt;2&gt;\'><b>  hola &amp; adiós </b><!-- no --><c/><d><![CDATA[<raw>]]></d></a>',
    );
    expect(root?.name).toBe("a");
    expect([...(root?.attributes ?? [])]).toEqual([
      ["x", "1"],
      ["y", "<2>"],
    ]);
    expect(root?.children.map((c) => c.name)).toEqual(["b", "c", "d"]);
    expect(root && childText(root, "b")).toBe("hola & adiós");
    expect(root && childText(root, "d")).toBe("<raw>");
  });

  it("quita el prefijo del espacio de nombres y decodifica referencias numéricas", () => {
    const root = parseXml('<m:p xmlns:m="urn:x"><m:v>caf&#233; &#xE9;</m:v></m:p>');
    expect(root?.name).toBe("p");
    expect(root && child(root, "v")?.text).toBe("café é");
  });

  it("rechaza DTD y entidades: sin XXE ni billion laughs", () => {
    const xxe =
      '<?xml version="1.0"?><!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><a>&x;</a>';
    expect(parseXml(xxe)).toBeUndefined();
    expect(parseXml('<a><!ENTITY x "y"></a>')).toBeUndefined();
  });

  it("deja tal cual las entidades desconocidas", () => {
    expect(parseXml("<a>&x; &amp &#1;</a>")?.text).toBe("&x; &amp &#1;");
  });

  it("rechaza documentos mal formados sin lanzar", () => {
    for (const bad of ["", "texto", "<a>", "<a></b>", "<a x=1/>", "<a x='1'y='2'/>", "<a/><b/>"]) {
      expect(parseXml(bad)).toBeUndefined();
    }
  });

  it("acota el tamaño, la profundidad y el número de elementos", () => {
    expect(parseXml(`<a>${" ".repeat(XML_MAX_BYTES)}</a>`)).toBeUndefined();
    expect(parseXml(`${"<a>".repeat(100)}${"</a>".repeat(100)}`)).toBeUndefined();
    expect(parseXml(`<a>${"<b/>".repeat(25_000)}</a>`)).toBeUndefined();
  });

  it("es lineal con entradas patológicas", () => {
    const start = performance.now();
    parseXml(`<a ${"x".repeat(200_000)}`);
    parseXml(`<a>${"&".repeat(200_000)}</a>`);
    // Holgado para una máquina de CI cargada; con coste cuadrático serían muchos segundos.
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
