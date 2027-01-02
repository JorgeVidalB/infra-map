/** Las piezas del menú lateral y de la barra de arriba. */
import type { ReactNode } from "react";

const ICONS = {
  home: "M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z",
  clients:
    "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M16 3.5a4 4 0 0 1 0 7M18 14.5a7 7 0 0 1 4 6.5",
  deliveries: "M14 3H6v18h12V7zM14 3v4h4M9 13h6M9 17h6",
  reviews: "M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 21 21",
  account: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
  logout: "M10 3H4v18h6M15 8l4 4-4 4M19 12H9",
  review:
    "M6 3v12M6 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM18 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM18 9a9 9 0 0 1-9 9",
  add: "M12 5v14M5 12h14",
  newClient: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M19 8v6M16 11h6",
  open: "M3 7h6l2 2h10v10H3z",
  example: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
};

const LINE =
  "flex shrink-0 items-center rounded-lg px-3 text-left text-base text-muted hover:bg-sunken hover:text-ink";
/** El texto del menú se desvanece a la vez que se encoge, y sigue ahí para quien no lo ve. */
export const FADE =
  "whitespace-nowrap md:transition-opacity md:duration-200 motion-reduce:transition-none";
const CURRENT =
  "aria-[current=page]:bg-accent-soft aria-[current=page]:font-semibold aria-[current=page]:text-accent";

/** Un acceso rápido: no dice dónde se está. Al encoger el menú, lo que no cabe se recorta. */
export const ITEM_BASE = `${LINE} min-h-10 w-full gap-3 overflow-hidden`;
/** Una pantalla del menú: se marca si es la que se ve. */
export const ITEM = `${ITEM_BASE} ${CURRENT}`;
/** Una opción de la barra de arriba. */
export const TOP_ITEM = `${LINE} min-h-9 gap-2 ${CURRENT}`;

export function ItemContent({
  icon,
  label,
  compact = false,
}: {
  icon: keyof typeof ICONS;
  label: string;
  compact?: boolean;
}) {
  return (
    <>
      <svg viewBox="0 0 24 24" aria-hidden="true" className="im-icon size-5! shrink-0">
        <path d={ICONS[icon]} />
      </svg>
      <span className={`${FADE} ${compact ? "md:opacity-0" : ""}`}>{label}</span>
    </>
  );
}

/** Un apartado del menú. Encogido, una línea en lugar del título, del mismo alto: los iconos no se mueven. */
export function MenuGroup({
  label,
  compact,
  children,
}: {
  label: string;
  compact: boolean;
  children: ReactNode;
}) {
  return (
    <>
      <div className="relative mt-3 shrink-0 overflow-hidden px-3 pb-1">
        <p
          className={`text-2xs font-bold tracking-[0.13em] text-muted uppercase ${FADE} ${compact ? "md:opacity-0" : ""}`}
        >
          {label}
        </p>
        {compact && (
          <div
            aria-hidden="true"
            className="absolute inset-x-2 top-1/3 hidden border-t border-line md:block"
          />
        )}
      </div>
      {children}
    </>
  );
}
