import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import {
  Bell,
  ChevronRight,
  CornerDownLeft,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
} from "lucide-react";

import EmployeeSidebar, {
  isMenuItemActive,
  useEmployeeMenu,
  type MenuItem,
} from "./EmployeeSidebar";
import { AppearanceMenu } from "@/components/modira/ThemeToggle";
import { ModiraSymbol } from "@/components/modira/ModiraLogo";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";

const COLLAPSE_KEY = "modira-employee-sidebar-collapsed";

/**
 * Notificaciones sin leer del trabajador: misma consulta y suscripción
 * en tiempo real que ya usaba el panel de Dirección, ahora disponible
 * en la campana de la barra superior para todos los roles.
 */
function useUnreadNotifications(userId: string | undefined) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!userId) {
      setCount(0);
      return;
    }
    let active = true;
    const load = async () => {
      const { count: total, error } = await supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .is("read_at", null);
      if (error) {
        console.error("[EmployeeShell] Error loading unread notifications:", error);
        return;
      }
      if (active) setCount(total ?? 0);
    };
    void load();
    const channel = supabase
      .channel(`employee-shell-notifications-${userId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` },
        () => void load(),
      )
      .subscribe();
    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [userId]);
  return count;
}

const readCollapsePreference = (): boolean | null => {
  try {
    const value = localStorage.getItem(COLLAPSE_KEY);
    return value === null ? null : value === "true";
  } catch {
    return null;
  }
};

const useMediaQuery = (query: string) => {
  const [matches, setMatches] = useState(
    () => typeof window !== "undefined" && window.matchMedia(query).matches,
  );
  useEffect(() => {
    const media = window.matchMedia(query);
    const onChange = () => setMatches(media.matches);
    onChange();
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [query]);
  return matches;
};

/** Etiqueta del último tramo de la ruta cuando es un detalle. */
const detailLabel = (rest: string) => {
  if (!rest) return null;
  if (rest === "new" || rest.endsWith("/new")) return "Nuevo";
  if (rest.startsWith("draft/")) return "Borrador";
  if (rest === "care") return "Care";
  if (rest.startsWith("care/contract/")) return "Contrato Care";
  if (rest.startsWith("care/proposal/")) return "Propuesta Custom";
  if (rest === "coverage") return "Coberturas y garantías";
  if (rest.startsWith("coverage/")) return "Cobertura";
  if (rest.startsWith("company/")) return "Ficha de servicio";
  if (rest === "catalog") return "Catálogo";
  if (rest.startsWith("plan/")) return "Plan";
  if (rest.startsWith("contract/")) return "Contrato";
  if (rest.startsWith("proposal/")) return "Propuesta";
  return "Detalle";
};

/**
 * ============================================================
 * ARMAZÓN DE MODIRA EMPLOYEE
 * ============================================================
 * Barra lateral marino + barra superior de 56 px + contenido.
 * Solo presentación: el acceso lo sigue decidiendo EmployeeRoute.
 */
export default function EmployeeShell({ children }: { children: React.ReactNode }) {
  const [location, setLocation] = useLocation();
  const { menuGroups } = useEmployeeMenu();
  const { user } = useAuth();
  const unread = useUnreadNotifications(user?.id);

  // Escritorio ancho (≥1280): desplegada; 1024–1279: plegada; <1024: plegada
  // siempre por defecto. La preferencia guardada solo rige desde 1024 px.
  const isDesktopWide = useMediaQuery("(min-width: 1280px)");
  const isLaptop = useMediaQuery("(min-width: 1024px)");
  const [collapsePref, setCollapsePref] = useState<boolean | null>(readCollapsePreference);
  const [narrowExpanded, setNarrowExpanded] = useState(false);
  const collapsed = isLaptop ? collapsePref ?? !isDesktopWide : !narrowExpanded;

  const [mobileOpen, setMobileOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);

  useEffect(() => {
    setMobileOpen(false);
  }, [location]);

  useEffect(() => {
    if (!mobileOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener("keydown", onKey);
    };
  }, [mobileOpen]);

  // Atajo de navegación rápida: Ctrl/Cmd + K
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setQuickOpen((open) => !open);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const toggleCollapsed = () => {
    const next = !collapsed;
    if (!isLaptop) {
      setNarrowExpanded(!next);
      return;
    }
    setCollapsePref(next);
    try {
      localStorage.setItem(COLLAPSE_KEY, String(next));
    } catch {
      /* sin persistencia */
    }
  };

  const allItems = useMemo(() => menuGroups.flatMap((group) => group.items), [menuGroups]);

  const crumbs = useMemo(() => {
    const current = allItems
      .filter((item) => isMenuItemActive(item.route, location))
      .sort((a, b) => b.route.length - a.route.length)[0];
    const list: Array<{ label: string; href?: string }> = [{ label: "Inicio", href: "/" }];
    if (current && current.route !== "/") {
      const rest = location.slice(current.route.length).replace(/^\//, "");
      const detail = detailLabel(rest);
      list.push({ label: current.label, href: detail ? current.route : undefined });
      if (detail) list.push({ label: detail });
    } else if (current?.route === "/") {
      list[0] = { label: "Inicio" };
    }
    return list;
  }, [allItems, location]);

  const notificationsActive = location.startsWith("/employee/notifications");

  return (
    <div data-app="employee" className="flex min-h-dvh bg-canvas text-ink">
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-[1090] focus:rounded-md focus:bg-surface focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:text-brand-ink focus:shadow-md"
      >
        Saltar al contenido
      </a>

      <EmployeeSidebar
        collapsed={collapsed}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex min-h-14 flex-wrap items-center gap-3 border-b border-line-subtle bg-surface px-4 py-2.5 md:py-[9px] md:px-6">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Abrir menú de navegación"
            aria-expanded={mobileOpen}
            className="inline-flex h-11 w-11 items-center justify-center rounded-md border border-line bg-surface text-ink-muted hover:bg-surface-2 hover:text-ink md:hidden"
          >
            <Menu className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          </button>
          <Link href="/" aria-label="Modira · Inicio" className="text-logo md:hidden">
            <ModiraSymbol size={22} />
          </Link>

          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? "Desplegar barra lateral" : "Plegar barra lateral"}
            title={collapsed ? "Desplegar barra lateral" : "Plegar barra lateral"}
            className="hidden h-9 w-9 items-center justify-center rounded-md text-ink-muted hover:bg-surface-2 hover:text-ink md:inline-flex"
          >
            {collapsed ? (
              <PanelLeftOpen className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <PanelLeftClose className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            )}
          </button>

          <nav aria-label="Ruta" className="hidden min-w-0 sm:block">
            <ol className="flex min-w-0 items-center gap-1.5 text-[13px] leading-[18px]">
              {crumbs.map((crumb, index) => {
                const last = index === crumbs.length - 1;
                return (
                  <li key={`${crumb.label}-${index}`} className="flex min-w-0 items-center gap-1.5">
                    {index > 0 ? (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-faint" aria-hidden="true" />
                    ) : null}
                    {last || !crumb.href ? (
                      <span
                        className={cn("truncate", last ? "font-semibold text-ink" : "text-ink-muted")}
                        aria-current={last ? "page" : undefined}
                      >
                        {crumb.label}
                      </span>
                    ) : (
                      <Link
                        href={crumb.href}
                        className="truncate text-ink-muted hover:text-brand-ink hover:underline"
                      >
                        {crumb.label}
                      </Link>
                    )}
                  </li>
                );
              })}
            </ol>
          </nav>

          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={() => setQuickOpen(true)}
              aria-label="Ir a un módulo (Control + K)"
              className="group inline-flex h-11 w-11 items-center justify-center gap-2 rounded-md border border-line bg-surface-2 text-[13px] text-ink-muted hover:border-line-strong hover:text-ink md:h-9 md:w-[260px] md:justify-start md:px-2.5"
            >
              <Search className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="hidden flex-1 text-left md:inline">Ir a un módulo…</span>
              <kbd className="hidden rounded-sm border border-line bg-surface px-1.5 text-xs font-medium text-ink-muted md:inline">
                Ctrl K
              </kbd>
            </button>

            <AppearanceMenu />

            <Link
              href="/employee/notifications"
              aria-label={unread > 0 ? `Notificaciones: ${unread} sin leer` : "Notificaciones"}
              title="Notificaciones"
              aria-current={notificationsActive ? "page" : undefined}
              className={cn(
                "relative inline-flex h-11 w-11 items-center justify-center rounded-md border md:h-9 md:w-9",
                notificationsActive
                  ? "border-brand-line bg-brand-soft text-brand-ink"
                  : "border-line bg-surface text-ink-muted hover:bg-surface-2 hover:text-ink",
              )}
            >
              <Bell className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
              {unread > 0 ? (
                <span
                  aria-hidden="true"
                  className="absolute -right-1.5 -top-1.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-sm bg-warning-fill px-1 text-xs font-semibold leading-none text-on-warning tabular-nums"
                >
                  {unread > 99 ? "99+" : unread}
                </span>
              ) : null}
            </Link>
          </div>
        </header>

        <main id="contenido" tabIndex={-1} className="m-shell-main min-w-0 flex-1 outline-none">
          {children}
        </main>
      </div>

      <QuickNavigation
        open={quickOpen}
        onOpenChange={setQuickOpen}
        groups={menuGroups}
        onSelect={(route) => {
          setQuickOpen(false);
          setLocation(route);
        }}
      />
    </div>
  );
}

/**
 * Navegación rápida a cualquier módulo al que el trabajador tenga
 * acceso. No busca datos: solo recorre el mismo menú de permisos.
 */
function QuickNavigation({
  open,
  onOpenChange,
  groups,
  onSelect,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groups: Array<{ title: string; items: MenuItem[] }>;
  onSelect: (route: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIndex(0);
    }
  }, [open]);

  const normalize = (value: string) =>
    value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

  const results = useMemo(() => {
    const q = normalize(query.trim());
    return groups.flatMap((group) =>
      group.items
        .filter((item) => !q || normalize(`${item.label} ${group.title}`).includes(q))
        .map((item) => ({ ...item, group: group.title })),
    );
  }, [groups, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setActiveIndex((index) => Math.min(index + 1, results.length - 1));
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setActiveIndex((index) => Math.max(index - 1, 0));
      } else if (event.key === "Enter" && results[activeIndex]) {
        event.preventDefault();
        onSelect(results[activeIndex].route);
      }
    },
    [activeIndex, onSelect, results],
  );

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="top-[12vh] max-w-[560px] translate-y-0 gap-0 overflow-hidden p-0" showCloseButton={false}>
        <DialogTitle className="sr-only">Ir a un módulo</DialogTitle>
        <DialogDescription className="sr-only">
          Escribe para filtrar los módulos a los que tienes acceso y pulsa Intro para abrirlo.
        </DialogDescription>
        <div className="flex items-center gap-2.5 border-b border-line-subtle px-4">
          <Search className="h-[18px] w-[18px] text-ink-muted" strokeWidth={1.75} aria-hidden="true" />
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Buscar módulo: proyectos, facturación, soporte…"
            aria-label="Buscar módulo"
            role="combobox"
            aria-expanded="true"
            aria-controls="quick-nav-list"
            aria-activedescendant={results[activeIndex] ? `quick-nav-${results[activeIndex].id}` : undefined}
            className="h-12 w-full border-0 bg-transparent text-sm text-ink outline-none focus-visible:shadow-none"
          />
        </div>
        <ul id="quick-nav-list" role="listbox" ref={listRef} className="max-h-[360px] overflow-y-auto p-1">
          {results.length === 0 ? (
            <li className="px-3 py-8 text-center text-sm text-ink-muted">
              No hay ningún módulo con ese nombre entre los que tienes acceso.
            </li>
          ) : (
            results.map((item, index) => {
              const Icon = item.icon;
              const active = index === activeIndex;
              return (
                <li
                  key={item.id}
                  id={`quick-nav-${item.id}`}
                  role="option"
                  aria-selected={active}
                  data-index={index}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => onSelect(item.route)}
                  className={cn(
                    "flex h-11 cursor-pointer items-center gap-3 rounded-md px-3 text-[13px]",
                    active ? "bg-brand-soft text-brand-ink" : "text-ink",
                  )}
                >
                  <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span className="flex-1 truncate font-semibold">{item.label}</span>
                  <span className="text-xs text-ink-muted">{item.group}</span>
                  {active ? <CornerDownLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" /> : null}
                </li>
              );
            })
          )}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
