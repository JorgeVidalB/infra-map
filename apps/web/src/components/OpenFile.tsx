/** Elegir un graph.json. Se lee en el navegador y nunca se envía a ningún servidor (ADR-021, W2). */
import type { ReactNode } from "react";

export function OpenFile({
  onFile,
  className,
  title,
  children,
}: {
  onFile: (file: File) => void;
  className: string;
  title?: string | undefined;
  children: ReactNode;
}) {
  return (
    <label
      title={title}
      className={`cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent ${className}`}
    >
      {children}
      <input
        type="file"
        accept=".json,application/json"
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Se vacía para poder volver a elegir el mismo archivo.
          event.target.value = "";
          if (file) onFile(file);
        }}
      />
    </label>
  );
}
