/**
 * El marco de todas las pantallas (ADR-071): con sesión, el menú lateral; sin ella, la cabecera. En pantallas
 * estrechas el menú se abre con un botón y, mientras, lo de detrás no se puede usar.
 */
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { useSession, type ApiClient } from "../api/client.ts";
import { AppHeader, Brand } from "../components/AppHeader.tsx";
import { ThemeToggle } from "../components/ThemeToggle.tsx";

export interface ProjectRef {
  workspaceId: string;
  projectId: string;
}

interface MenuProps {
  api: ApiClient;
  /** Con un mapa abierto el menú sale encogido: el mapa necesita el espacio. */
  onMap?: boolean;
  /** El proyecto abierto: añade sus entregas y sus revisiones. */
  project?: ProjectRef | undefined;
  /** Al volver a Inicio desde un ejemplo o un archivo: la ruta es la misma y el visor no se entera. */
  onHome?: (() => void) | undefined;
}

export function SessionFrame({ children, ...menu }: MenuProps & { children: ReactNode }) {
  const session = useSession(menu.api);
  const [open, setOpen] = useState(false);
  const signedIn = session.status === "in";
  return (
    <div
      className={`flex h-screen flex-col bg-bg text-ink print:block print:h-auto print:bg-panel ${signedIn ? "md:flex-row" : ""}`}
    >
      {signedIn ? (
        <SideMenu {...menu} open={open} onOpenChange={setOpen} />
      ) : (
        <div className="print:hidden">
          <AppHeader nav={session.status === "out" && <SignIn />} />
        </div>
      )}
      {/* En el mismo sitio con y sin sesión: al entrar o salir no se monta otra vez. */}
      <div
        inert={signedIn && open}
        className={`flex min-h-0 min-w-0 flex-1 flex-col print:block ${signedIn ? "pt-4 print:pt-0" : ""}`}
      >
        {children}
      </div>
    </div>
  );
}

function SignIn() {
  return (
    <nav aria-label="Sesión">
      <Link to="/w" className="text-sm text-muted hover:text-ink hover:underline">
        Entrar
      </Link>
    </nav>
  );
}

const ICONS = {
  home: "M3 11l9-8 9 8M5 9.5V21h14V9.5",
  clients:
    "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M16 3.5a4 4 0 0 1 0 7M18 14.5a7 7 0 0 1 4 6.5",
  deliveries: "M14 3H6v18h12V7zM14 3v4h4M9 13h6M9 17h6",
  reviews: "M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 21 21",
  account: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
  logout: "M10 3H4v18h6M15 8l4 4-4 4M19 12H9",
  shrink: "M4 4h16v16H4zM9 4v16M16 9l-3 3 3 3",
  grow: "M4 4h16v16H4zM9 4v16M13 9l3 3-3 3",
};

const ITEM =
  "flex min-h-10 w-full shrink-0 items-center gap-3 rounded-lg px-3 text-left text-sm text-muted hover:bg-sunken hover:text-ink aria-[current=page]:bg-accent-soft aria-[current=page]:font-semibold aria-[current=page]:text-accent";

function ItemContent({
  icon,
  label,
  compact,
}: {
  icon: keyof typeof ICONS;
  label: string;
  compact: boolean;
}) {
  return (
    <>
      <svg viewBox="0 0 24 24" aria-hidden="true" className="im-icon size-5! shrink-0">
        <path d={ICONS[icon]} />
      </svg>
      <span className={compact ? "md:sr-only" : ""}>{label}</span>
    </>
  );
}

type MenuPlace = "map" | "other";

/** Una clave por sitio: encogerlo en el mapa no lo encoge en lo demás. */
const KEYS: Record<MenuPlace, string> = {
  map: "infra-map:menu-map",
  other: "infra-map:menu",
};

function readCompact(place: MenuPlace): boolean {
  try {
    const value = localStorage.getItem(KEYS[place]);
    if (value === "compact" || value === "full") return value === "compact";
  } catch {
    // Sin almacenamiento, como si no se hubiera elegido nada.
  }
  return place === "map";
}

/** Si el menú está encogido, y cómo cambiarlo. Se recuerda en este navegador. */
function useCompact(place: MenuPlace) {
  const [compact, setCompact] = useState(() => ({
    map: readCompact("map"),
    other: readCompact("other"),
  }));
  const toggle = () => {
    const next = !compact[place];
    setCompact({ ...compact, [place]: next });
    try {
      localStorage.setItem(KEYS[place], next ? "compact" : "full");
    } catch {
      // Dura hasta cambiar de pantalla.
    }
  };
  return { compact: compact[place], toggle };
}

function SideMenu({
  api,
  onMap = false,
  project,
  onHome,
  open,
  onOpenChange,
}: MenuProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  const navigate = useNavigate();
  const { compact, toggle } = useCompact(onMap ? "map" : "other");
  const openButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    closeButton.current?.focus();
    // Al ensanchar la ventana el menú ya se ve siempre: si siguiera abierto, bloquearía la pantalla.
    const wide = window.matchMedia?.("(min-width: 48rem)");
    const onWide = () => {
      if (wide?.matches) onOpenChange(false);
    };
    wide?.addEventListener?.("change", onWide);
    return () => wide?.removeEventListener?.("change", onWide);
  }, [open, onOpenChange]);

  const close = () => onOpenChange(false);
  const closeAndReturn = () => {
    close();
    // Tras el render: mientras está abierto, el botón no admite el foco.
    setTimeout(() => openButton.current?.focus());
  };
  const logout = async () => {
    close();
    await api.logout();
    void navigate({ to: "/" });
  };
  const goHome = (event: MouseEvent) => {
    const newTab = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
    if (newTab) return;
    close();
    if (onHome === undefined) return;
    event.preventDefault();
    void navigate({ to: "/" }).then(onHome);
  };
  const title = (label: string) => (compact ? label : undefined);

  return (
    <div className="contents print:hidden">
      <div
        inert={open}
        className="flex shrink-0 items-center gap-3 border-b border-line bg-panel px-4 py-2.5 md:hidden print:hidden"
      >
        <Brand />
        <button
          ref={openButton}
          type="button"
          aria-expanded={open}
          onClick={() => onOpenChange(true)}
          className="ml-auto flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm font-medium hover:bg-sunken"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" className="im-icon size-5!">
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
          Menú
        </button>
      </div>
      {open && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-20 bg-black/45 md:hidden"
          onClick={closeAndReturn}
        />
      )}
      <div
        {...(open ? { role: "dialog", "aria-modal": true, "aria-label": "Menú" } : {})}
        onKeyDown={(event) => {
          if (!open || event.key !== "Escape") return;
          event.stopPropagation();
          closeAndReturn();
        }}
        className={`shrink-0 flex-col overflow-y-auto border-r border-line bg-panel p-3 md:static md:flex print:hidden ${
          open ? "fixed inset-y-0 left-0 z-30 flex w-72 max-w-[85vw]" : "hidden"
        } ${compact ? "md:w-17" : "md:w-54"}`}
      >
        <div className="mb-3 flex items-center gap-2.5 px-2 py-1">
          <Brand nameClass={compact ? "md:sr-only" : ""} />
          <button
            ref={closeButton}
            type="button"
            onClick={closeAndReturn}
            className="ml-auto rounded-lg px-2 py-1 text-sm text-muted hover:bg-sunken hover:text-ink md:hidden"
          >
            Cerrar
          </button>
        </div>
        <nav aria-label="Principal" className="flex flex-1 flex-col gap-0.5">
          <Link
            to="/"
            activeOptions={{ exact: true }}
            title={title("Inicio")}
            className={ITEM}
            onClick={goHome}
          >
            <ItemContent icon="home" label="Inicio" compact={compact} />
          </Link>
          {/* También dentro de un cliente, pero no en un proyecto: allí manda su apartado. */}
          <Link
            to="/w"
            activeOptions={{ exact: project !== undefined }}
            title={title("Clientes")}
            className={ITEM}
            onClick={close}
          >
            <ItemContent icon="clients" label="Clientes" compact={compact} />
          </Link>
          {project && (
            <>
              <p
                className={`mt-3 px-3 pb-1 text-xs font-semibold text-muted ${compact ? "md:sr-only" : ""}`}
              >
                Este proyecto
              </p>
              {compact && <hr className="mx-2 my-2 hidden border-line md:block" />}
              <Link
                to="/w/$workspaceId/p/$projectId/entregas"
                params={project}
                title={title("Entregas")}
                className={ITEM}
                onClick={close}
              >
                <ItemContent icon="deliveries" label="Entregas" compact={compact} />
              </Link>
              <Link
                to="/w/$workspaceId/p/$projectId/revisiones"
                params={project}
                title={title("Revisiones")}
                className={ITEM}
                onClick={close}
              >
                <ItemContent icon="reviews" label="Revisiones" compact={compact} />
              </Link>
            </>
          )}
          <div className="min-h-4 flex-1" />
          <ThemeToggle
            className={ITEM}
            iconClass="size-5!"
            textClass={compact ? "md:sr-only" : ""}
          />
          <Link to="/cuenta" title={title("Mi cuenta")} className={ITEM} onClick={close}>
            <ItemContent icon="account" label="Mi cuenta" compact={compact} />
          </Link>
          <button
            type="button"
            title={title("Salir")}
            className={ITEM}
            onClick={() => void logout()}
          >
            <ItemContent icon="logout" label="Salir" compact={compact} />
          </button>
          <button
            type="button"
            title={title("Ampliar el menú")}
            className={`${ITEM} max-md:hidden`}
            onClick={toggle}
          >
            <ItemContent
              icon={compact ? "grow" : "shrink"}
              label={compact ? "Ampliar el menú" : "Encoger el menú"}
              compact={compact}
            />
          </button>
        </nav>
      </div>
    </div>
  );
}
