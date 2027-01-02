/** Una tabla o una lista de filas: se ven cinco y el resto se alcanza desplazándose dentro (ADR-074). */
import { useEffect, useRef, type ReactNode } from "react";

const VISIBLE_ROWS = 5;

/** Dentro va una tabla o una lista; si es una tabla, su cabecera se queda fija. */
export function Rows({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  // En cada render: las filas cambian con los filtros y al refrescarse los datos.
  useEffect(() => {
    const element = box.current;
    if (!element) return undefined;
    const rows = [...(element.querySelector("tbody, ul, ol")?.children ?? [])].filter(
      (row) => !row.hasAttribute("data-detail"),
    );
    const last = rows.length > VISIBLE_ROWS ? rows[VISIBLE_ROWS - 1] : undefined;
    if (!last) {
      element.style.maxHeight = "";
      return undefined;
    }
    // Se mide porque cada fila tiene su alto, que cambia con el ancho y con lo que se abra en ella.
    const fit = () => {
      const top = element.getBoundingClientRect().top - element.scrollTop;
      const height = Math.ceil(last.getBoundingClientRect().bottom - top);
      // Nunca más alta que la pantalla: en un móvil costaría salir de ella.
      element.style.maxHeight = `min(${height}px, 75vh)`;
    };
    fit();
    const observer = new ResizeObserver(fit);
    for (const row of rows.slice(0, VISIBLE_ROWS)) observer.observe(row);
    return () => observer.disconnect();
  });
  return (
    <div
      ref={box}
      className="im-rows relative overflow-y-auto print:max-h-none! print:overflow-visible"
    >
      {children}
    </div>
  );
}
