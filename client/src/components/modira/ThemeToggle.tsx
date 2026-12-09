import { useEffect, useId, useRef, useState } from "react";
import { Check, Monitor, Moon, Palette, Sun } from "lucide-react";
import { ACCENTS, useTheme, type ThemePreference } from "@/contexts/ThemeContext";
import { cn } from "@/lib/utils";

const OPTIONS: Array<{
  value: ThemePreference;
  label: string;
  icon: typeof Sun;
}> = [
  { value: "light", label: "Claro", icon: Sun },
  { value: "system", label: "Sistema", icon: Monitor },
  { value: "dark", label: "Oscuro", icon: Moon },
];

/**
 * Selector de tema segmentado (Claro · Sistema · Oscuro).
 * Grupo de radios accesible: flechas para moverse, estado anunciado.
 * `tone="navy"` para usarlo sobre la banda oscura del panel de acceso.
 */
export function ThemeSegmented({
  tone = "surface",
  showLabels = false,
  className,
}: {
  tone?: "surface" | "navy";
  showLabels?: boolean;
  className?: string;
}) {
  const { preference, setPreference } = useTheme();

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const index = OPTIONS.findIndex((option) => option.value === preference);
    const delta = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
    const next = OPTIONS[(index + delta + OPTIONS.length) % OPTIONS.length];
    setPreference(next.value);
    const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>("button");
    buttons[(index + delta + OPTIONS.length) % OPTIONS.length]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label="Tema de la interfaz"
      onKeyDown={onKeyDown}
      className={cn(
        "inline-flex items-center gap-0.5 rounded-md border p-0.5",
        tone === "navy"
          ? "border-navy-line bg-white/[0.04]"
          : "border-line bg-surface-2",
        className,
      )}
    >
      {OPTIONS.map(({ value, label, icon: Icon }) => {
        const selected = preference === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={showLabels ? undefined : `Tema ${label.toLowerCase()}`}
            title={label}
            tabIndex={selected ? 0 : -1}
            onClick={() => setPreference(value)}
            className={cn(
              // 30 px + 2 px de relleno + 1 px de borde por lado = grupo de 36 px,
              // alineado con el buscador y el botón de notificaciones.
              "inline-flex h-[30px] min-w-[30px] items-center justify-center gap-1.5 rounded-[5px] px-2 text-xs font-semibold",
              tone === "navy"
                ? selected
                  ? "bg-navy-2 text-white"
                  : "text-on-navy-3 hover:bg-white/[0.06] hover:text-white"
                : selected
                  ? "bg-surface text-brand-ink shadow-sm"
                  : "text-ink-muted hover:text-ink",
            )}
          >
            <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            {showLabels ? <span>{label}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Botón solo-icono que alterna claro/oscuro (atajo rápido en barras).
 */
export function ThemeToggleButton({ className }: { className?: string }) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === "dark";
  const Icon = isDark ? Sun : Moon;

  return (
    <button
      type="button"
      onClick={() => toggleTheme?.()}
      aria-label={isDark ? "Cambiar a tema claro" : "Cambiar a tema oscuro"}
      title={isDark ? "Tema claro" : "Tema oscuro"}
      className={cn(
        "inline-flex h-9 w-9 items-center justify-center rounded-md border border-line bg-surface text-ink-muted hover:border-line-strong hover:bg-surface-2 hover:text-ink",
        className,
      )}
    >
      <Icon className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
    </button>
  );
}

/**
 * Selector del color primario (Azul MODIRA · Verde · Naranja · Gris).
 * Grupo de radios: flechas para moverse; cada opción lleva nombre y una
 * marca de verificación, nunca solo el color.
 */
export function AccentPicker({ className }: { className?: string }) {
  const { accent, setAccent, theme } = useTheme();

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const index = ACCENTS.findIndex((option) => option.value === accent);
    const delta = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
    const nextIndex = (index + delta + ACCENTS.length) % ACCENTS.length;
    setAccent(ACCENTS[nextIndex].value);
    event.currentTarget.querySelectorAll<HTMLButtonElement>("button")[nextIndex]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label="Color principal"
      onKeyDown={onKeyDown}
      className={cn("grid gap-1", className)}
    >
      {ACCENTS.map(({ value, label, hint, swatchLight, swatchDark }) => {
        const selected = accent === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => setAccent(value)}
            className={cn(
              "flex min-h-10 w-full items-center gap-2.5 rounded-md border px-2.5 text-left text-[13px]",
              selected
                ? "border-brand-line bg-brand-soft font-semibold text-ink"
                : "border-transparent text-ink-2 hover:bg-surface-2 hover:text-ink",
            )}
          >
            <span
              aria-hidden="true"
              className="h-4 w-4 shrink-0 rounded-full ring-1 ring-line-strong/40"
              style={{ background: theme === "dark" ? swatchDark : swatchLight }}
            />
            <span className="min-w-0 flex-1">
              {label}
              {hint ? <span className="font-normal text-ink-muted"> · {hint}</span> : null}
            </span>
            {selected ? (
              <Check className="h-4 w-4 shrink-0 text-brand-ink" strokeWidth={2} aria-hidden="true" />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Botón «Apariencia» de la cabecera: abre un panel con el modo
 * (claro · sistema · oscuro) y el color principal. Escape o un clic
 * fuera lo cierran y el foco vuelve al botón.
 */
export function AppearanceMenu({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label="Apariencia: tema y color principal"
        title="Apariencia"
        className={cn(
          "inline-flex h-11 w-11 items-center justify-center rounded-md border md:h-9 md:w-9",
          open
            ? "border-brand-line bg-brand-soft text-brand-ink"
            : "border-line bg-surface text-ink-muted hover:bg-surface-2 hover:text-ink",
        )}
      >
        <Palette className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
      </button>
      {open ? (
        <div
          id={panelId}
          role="group"
          aria-label="Apariencia"
          className="absolute right-0 top-full z-[1070] mt-2 w-[272px] max-w-[calc(100vw-2rem)] rounded-xl border border-line-subtle bg-elevated p-3 shadow-md"
        >
          <p className="m-label mb-2 text-ink-muted">Tema</p>
          <ThemeSegmented showLabels className="w-full justify-between [&>button]:flex-1" />
          <p className="m-label mb-2 mt-4 text-ink-muted">Color principal</p>
          <AccentPicker />
          <p className="mt-3 text-xs leading-4 text-ink-muted">
            Se guarda en tu perfil. Los estados, las etapas y los gráficos no cambian de color.
          </p>
        </div>
      ) : null}
    </div>
  );
}
