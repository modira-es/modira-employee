import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme, type ThemePreference } from "@/contexts/ThemeContext";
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
 * `tone="navy"` para usarlo sobre la barra lateral marino.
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
