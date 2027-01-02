/** El marco de todas las pantallas (ADR-074): una barra arriba, el menú si lo hay y el contenido en su tarjeta. */
import type { ReactNode } from "react";

export function Frame({
  top,
  side,
  blocked = false,
  children,
}: {
  top: ReactNode;
  side?: ReactNode;
  /** Con el menú abierto en pantallas estrechas, lo de detrás no se puede usar. */
  blocked?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex h-screen flex-col bg-frame text-ink print:block print:h-auto print:bg-panel">
      <div inert={blocked} className="shrink-0 print:hidden">
        {top}
      </div>
      <div className="flex min-h-0 flex-1 gap-3.5 px-2.5 pb-2.5 md:px-3.5 md:pb-3.5 print:block print:p-0">
        {side}
        <div
          inert={blocked}
          className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-line bg-bg print:block print:overflow-visible print:rounded-none print:border-0 print:bg-panel"
        >
          {children}
        </div>
      </div>
    </div>
  );
}
