import type { ReactNode } from "react";

/** Un apartado del informe de entrega. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-3">
      <h3 className="break-after-avoid border-b border-line pb-1 text-lg font-semibold">{title}</h3>
      {children}
    </section>
  );
}
