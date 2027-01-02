/**
 * Lo que rodea a todas las pantallas (ADR-071 y ADR-074): con sesión, la barra de arriba y el menú lateral; sin ella,
 * solo la cabecera. En pantallas estrechas el menú se abre con un botón y, mientras, lo de detrás no se puede usar.
 */
import { Link, useNavigate } from "@tanstack/react-router";
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { useSession, type ApiClient } from "../api/client.ts";
import { AppHeader, Brand } from "../components/AppHeader.tsx";
import { Frame } from "../components/Frame.tsx";
import { ThemeToggle } from "../components/ThemeToggle.tsx";
import type { OpenActions } from "../components/Welcome.tsx";
import { requestOpen, type OpenRequest } from "../navigation/open-request.ts";
import { FADE, ITEM, ItemContent, MenuGroup, TOP_ITEM } from "./menu-items.tsx";
import { Shortcuts } from "./shortcuts.tsx";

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
  /** Abrir un archivo o un ejemplo en el visor de esta pantalla. Sin ello, se va a la suya. */
  actions?: OpenActions | undefined;
  /** Al volver al dashboard desde un ejemplo o un archivo: la ruta es la misma y el visor no se entera. */
  onHome?: (() => void) | undefined;
}

export function SessionFrame({ children, ...menu }: MenuProps & { children: ReactNode }) {
  const session = useSession(menu.api);
  const [open, setOpen] = useState(false);
  const openButton = useRef<HTMLButtonElement>(null);
  const signedIn = session.status === "in";
  const closeAndReturn = () => {
    setOpen(false);
    // Tras el render: mientras está abierto, el botón no admite el foco.
    setTimeout(() => openButton.current?.focus());
  };
  // El contenido va en el mismo sitio con y sin sesión: al entrar o salir no se monta otra vez.
  return (
    <Frame
      blocked={signedIn && open}
      top={
        signedIn ? (
          <TopBar api={menu.api} open={open} buttonRef={openButton} onOpen={() => setOpen(true)} />
        ) : (
          <AppHeader nav={session.status === "out" && <SignIn />} />
        )
      }
      side={
        signedIn && (
          <SideMenu
            {...menu}
            open={open}
            onClose={() => setOpen(false)}
            onDismiss={closeAndReturn}
          />
        )
      }
    >
      {children}
    </Frame>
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

function useLogout(api: ApiClient) {
  const navigate = useNavigate();
  return async () => {
    await api.logout();
    void navigate({ to: "/" });
  };
}

/** El logo y, a la derecha, lo de la persona. En pantallas estrechas eso va en el menú, que se abre con un botón. */
function TopBar({
  api,
  open,
  buttonRef,
  onOpen,
}: {
  api: ApiClient;
  open: boolean;
  buttonRef: RefObject<HTMLButtonElement | null>;
  onOpen: () => void;
}) {
  const logout = useLogout(api);
  return (
    <header className="flex items-center gap-2.5 px-4 py-2.5 md:px-5.5">
      <Brand />
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        onClick={onOpen}
        className="ml-auto flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm font-medium hover:bg-sunken md:hidden"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" className="im-icon size-5!">
          <path d="M4 6h16M4 12h16M4 18h16" />
        </svg>
        Menú
      </button>
      <nav aria-label="Cuenta" className="ml-auto flex items-center gap-1 max-md:hidden">
        <ThemeToggle className={TOP_ITEM} iconClass="size-5!" textClass="" />
        <Link to="/cuenta" className={TOP_ITEM}>
          <ItemContent icon="account" label="Mi cuenta" />
        </Link>
        <button type="button" className={TOP_ITEM} onClick={() => void logout()}>
          <ItemContent icon="logout" label="Salir" />
        </button>
      </nav>
    </header>
  );
}

/** Abrir un mapa o un ejemplo fuera del visor: se va a su pantalla, que lo abre al llegar. */
function useOpenElsewhere(): OpenActions {
  const navigate = useNavigate();
  const open = (request: OpenRequest) => {
    requestOpen(request);
    void navigate({ to: "/" });
  };
  return {
    onFile: (file) => open(({ onFile }) => onFile(file)),
    onExample: (example) => open(({ onExample }) => onExample(example)),
  };
}

function SideMenu({
  api,
  onMap = false,
  project,
  actions,
  onHome,
  open,
  onClose,
  onDismiss,
}: MenuProps & {
  open: boolean;
  onClose: () => void;
  /** Cerrarlo sin elegir nada: el foco vuelve al botón que lo abrió. */
  onDismiss: () => void;
}) {
  const navigate = useNavigate();
  const logout = useLogout(api);
  const elsewhere = useOpenElsewhere();
  const { compact, toggle } = useCompact(onMap ? "map" : "other");
  const closeButton = useRef<HTMLButtonElement>(null);
  const onWide = useEffectEvent(onClose);

  useEffect(() => {
    if (!open) return undefined;
    closeButton.current?.focus();
    // Al ensanchar la ventana el menú ya se ve siempre: si siguiera abierto, bloquearía la pantalla.
    const wide = window.matchMedia?.("(min-width: 48rem)");
    const onChange = () => {
      if (wide?.matches) onWide();
    };
    wide?.addEventListener?.("change", onChange);
    return () => wide?.removeEventListener?.("change", onChange);
  }, [open]);

  const goHome = (event: MouseEvent) => {
    const newTab = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
    if (newTab) return;
    onClose();
    if (onHome === undefined) return;
    event.preventDefault();
    void navigate({ to: "/" }).then(onHome);
  };
  // Abierto en una pantalla estrecha siempre sale entero.
  const isCompact = compact && !open;
  const title = (label: string) => (isCompact ? label : undefined);
  const resizeLabel = compact ? "Ampliar el menú" : "Encoger el menú";

  return (
    <div className="contents print:hidden">
      {open && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-20 bg-black/45 md:hidden"
          onClick={onDismiss}
        />
      )}
      <div
        {...(open ? { role: "dialog", "aria-modal": true, "aria-label": "Menú" } : {})}
        onKeyDown={(event) => {
          if (!open || event.key !== "Escape") return;
          event.stopPropagation();
          onDismiss();
        }}
        className={`shrink-0 flex-col border-line bg-panel md:static md:transition-[width] md:duration-200 md:ease-out motion-reduce:transition-none md:flex md:rounded-xl md:border print:hidden ${
          open ? "fixed inset-y-0 left-0 z-30 flex w-72 max-w-[85vw] border-r" : "hidden"
        } ${compact ? "md:w-17" : "md:w-57"}`}
      >
        <div
          className={`flex shrink-0 items-center justify-between border-b border-line py-2.5 pr-3 pl-5 md:transition-[padding] md:duration-200 md:ease-out motion-reduce:transition-none ${compact ? "md:pr-4.25 md:pl-0" : ""}`}
        >
          <p
            className={`min-w-0 overflow-hidden text-xl font-bold ${FADE} ${compact ? "md:opacity-0" : ""}`}
          >
            Menú
          </p>
          <button
            ref={closeButton}
            type="button"
            onClick={onDismiss}
            className="rounded-lg px-2 py-1 text-sm text-muted hover:bg-sunken hover:text-ink md:hidden"
          >
            Cerrar
          </button>
          <button
            type="button"
            aria-label={resizeLabel}
            title={resizeLabel}
            onClick={toggle}
            className="grid size-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-sunken hover:text-ink max-md:hidden"
          >
            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              className={`im-icon size-4.5! transition-transform duration-200 motion-reduce:transition-none ${compact ? "rotate-180" : ""}`}
            >
              <path d="M15 6l-6 6 6 6" />
            </svg>
          </button>
        </div>
        <nav
          aria-label="Principal"
          className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-3"
        >
          <Link
            to="/"
            activeOptions={{ exact: true }}
            title={title("Dashboard")}
            className={ITEM}
            onClick={goHome}
          >
            <ItemContent icon="home" label="Dashboard" compact={isCompact} />
          </Link>
          {/* También dentro de un cliente, pero no en un proyecto: allí manda su apartado. */}
          <Link
            to="/w"
            activeOptions={{ exact: project !== undefined }}
            title={title("Clientes")}
            className={ITEM}
            onClick={onClose}
          >
            <ItemContent icon="clients" label="Clientes" compact={isCompact} />
          </Link>
          {project && (
            <MenuGroup label="Este proyecto" compact={isCompact}>
              <Link
                to="/w/$workspaceId/p/$projectId/entregas"
                params={project}
                title={title("Entregas")}
                className={ITEM}
                onClick={onClose}
              >
                <ItemContent icon="deliveries" label="Entregas" compact={isCompact} />
              </Link>
              <Link
                to="/w/$workspaceId/p/$projectId/revisiones"
                params={project}
                title={title("Revisiones")}
                className={ITEM}
                onClick={onClose}
              >
                <ItemContent icon="reviews" label="Revisiones" compact={isCompact} />
              </Link>
            </MenuGroup>
          )}
          <Shortcuts
            client={api}
            compact={isCompact}
            onExpand={toggle}
            onChosen={onClose}
            {...(actions ?? elsewhere)}
          />
          {open && (
            <>
              <div className="min-h-4 flex-1" />
              <ThemeToggle className={ITEM} iconClass="size-5!" textClass="" />
              <Link to="/cuenta" className={ITEM} onClick={onClose}>
                <ItemContent icon="account" label="Mi cuenta" />
              </Link>
              <button
                type="button"
                className={ITEM}
                onClick={() => {
                  onClose();
                  void logout();
                }}
              >
                <ItemContent icon="logout" label="Salir" />
              </button>
            </>
          )}
        </nav>
      </div>
    </div>
  );
}
