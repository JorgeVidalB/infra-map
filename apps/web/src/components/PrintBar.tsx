import { useLayoutEffect } from "react";
import { PRIMARY } from "./ui.tsx";

/** Imprimir un informe para el cliente. No sale en el papel. */
export function PrintBar({ fileName }: { fileName: string }) {
  // El navegador propone el título de la página como nombre del PDF: se pone antes de que se vea el botón.
  useLayoutEffect(() => {
    const before = document.title;
    document.title = fileName;
    return () => {
      document.title = before;
    };
  }, [fileName]);
  return (
    <div className="flex w-full max-w-3xl flex-wrap items-center gap-3 print:hidden">
      <button type="button" className={PRIMARY} onClick={() => window.print()}>
        Imprimir o guardar en PDF
      </button>
      <p className="text-sm text-muted">
        En la ventana de imprimir, elige «Guardar como PDF». Si salen la fecha o la dirección de
        esta página, desmarca «Encabezados y pies de página».
      </p>
    </div>
  );
}
