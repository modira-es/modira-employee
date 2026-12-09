import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/lib/supabase";

/**
 * Tema del CRM: modo (claro / oscuro / sistema) + color primario
 * (Azul MODIRA por defecto, verde, naranja, gris). Mismo patrón que el
 * área de cliente (copiado, no importado entre proyectos).
 *
 * - public/theme-init.js aplica ambos antes del primer pintado leyendo
 *   localStorage ("modira-theme", "modira-accent"): no hay parpadeo.
 * - La elección se guarda también en el perfil del empleado
 *   (user_metadata.ui_theme / ui_accent) para que le acompañe entre
 *   dispositivos. Es una preferencia visual: nunca decide permisos.
 * - El CRM no guardaba acento antes de 2026-12, así que no hay valores
 *   heredados que migrar.
 */

export type Theme = "light" | "dark";
export type ThemePreference = Theme | "system";
export type Accent = "azul" | "verde" | "naranja" | "gris";

export const DEFAULT_ACCENT: Accent = "azul";

/** Orden y muestras de la pizarra: relleno en claro · relleno en oscuro. */
export const ACCENTS: ReadonlyArray<{
  value: Accent;
  label: string;
  hint?: string;
  swatchLight: string;
  swatchDark: string;
}> = [
  { value: "azul", label: "Azul MODIRA", hint: "por defecto", swatchLight: "#173B8F", swatchDark: "#86A6FF" },
  { value: "verde", label: "Verde", swatchLight: "#0B7A41", swatchDark: "#3DDC84" },
  { value: "naranja", label: "Naranja", swatchLight: "#C2410C", swatchDark: "#FF7A45" },
  { value: "gris", label: "Gris", swatchLight: "#2F353C", swatchDark: "#D3D7DB" },
];

const STORAGE_KEY = "modira-theme";
const ACCENT_KEY = "modira-accent";

interface ThemeContextType {
  /** Tema aplicado realmente. */
  theme: Theme;
  /** Preferencia elegida por el usuario. */
  preference: ThemePreference;
  setPreference: (preference: ThemePreference) => void;
  toggleTheme?: () => void;
  accent: Accent;
  setAccent: (accent: Accent) => void;
  switchable: boolean;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

interface ThemeProviderProps {
  children: React.ReactNode;
  defaultTheme?: ThemePreference;
  switchable?: boolean;
}

const isPreference = (value: unknown): value is ThemePreference =>
  value === "light" || value === "dark" || value === "system";
const isAccent = (value: unknown): value is Accent =>
  value === "azul" || value === "verde" || value === "naranja" || value === "gris";

const readStored = <T,>(key: string, guard: (v: unknown) => v is T, fallback: T): T => {
  try {
    const stored = localStorage.getItem(key);
    if (guard(stored)) return stored;
  } catch {
    /* almacenamiento no disponible */
  }
  return fallback;
};

const writeStored = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* sin persistencia disponible */
  }
};

const systemPrefersDark = () =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-color-scheme: dark)").matches === true;

/** Anula transiciones dos fotogramas para que el cambio de color sea limpio. */
const withoutTransitions = (apply: () => void) => {
  const root = document.documentElement;
  root.classList.add("theme-switching");
  apply();
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => root.classList.remove("theme-switching"));
  });
};

export function ThemeProvider({
  children,
  defaultTheme = "light",
  switchable = true,
}: ThemeProviderProps) {
  const { user } = useAuth();
  const [preference, setPreferenceState] = useState<ThemePreference>(() =>
    switchable ? readStored(STORAGE_KEY, isPreference, defaultTheme) : defaultTheme,
  );
  const [accent, setAccentState] = useState<Accent>(() =>
    readStored(ACCENT_KEY, isAccent, DEFAULT_ACCENT),
  );
  const [systemDark, setSystemDark] = useState<boolean>(systemPrefersDark);

  useEffect(() => {
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!media) return;
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  const theme: Theme =
    preference === "system" ? (systemDark ? "dark" : "light") : preference;

  useEffect(() => {
    withoutTransitions(() => {
      const root = document.documentElement;
      root.classList.toggle("dark", theme === "dark");
      root.classList.toggle("light", theme === "light");
      root.style.colorScheme = theme;
    });
  }, [theme]);

  useEffect(() => {
    withoutTransitions(() => {
      const root = document.documentElement;
      ACCENTS.forEach(({ value }) => root.classList.toggle(`acc-${value}`, value === accent));
    });
  }, [accent]);

  /* Al iniciar sesión, la preferencia del perfil manda sobre la del navegador. */
  const syncedUserRef = useRef<string | null>(null);
  useEffect(() => {
    if (!user || syncedUserRef.current === user.id) return;
    syncedUserRef.current = user.id;
    const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
    if (switchable && isPreference(meta.ui_theme)) {
      setPreferenceState(meta.ui_theme);
      writeStored(STORAGE_KEY, meta.ui_theme);
    }
    if (isAccent(meta.ui_accent)) {
      setAccentState(meta.ui_accent);
      writeStored(ACCENT_KEY, meta.ui_accent);
    }
  }, [user, switchable]);

  const saveToProfile = useCallback(
    (data: { ui_theme?: ThemePreference; ui_accent?: Accent }) => {
      if (!user) return;
      // Sin bloquear la interfaz: si falla, la preferencia sigue en este navegador.
      void supabase.auth.updateUser({ data }).catch(() => undefined);
    },
    [user],
  );

  const setPreference = useCallback(
    (next: ThemePreference) => {
      setPreferenceState(next);
      if (!switchable) return;
      writeStored(STORAGE_KEY, next);
      saveToProfile({ ui_theme: next });
    },
    [switchable, saveToProfile],
  );

  const setAccent = useCallback(
    (next: Accent) => {
      setAccentState(next);
      writeStored(ACCENT_KEY, next);
      saveToProfile({ ui_accent: next });
    },
    [saveToProfile],
  );

  const toggleTheme = useCallback(() => {
    setPreference(theme === "dark" ? "light" : "dark");
  }, [setPreference, theme]);

  const value = useMemo<ThemeContextType>(
    () => ({
      theme,
      preference,
      setPreference,
      toggleTheme: switchable ? toggleTheme : undefined,
      accent,
      setAccent,
      switchable,
    }),
    [theme, preference, setPreference, toggleTheme, accent, setAccent, switchable],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within ThemeProvider");
  }
  return context;
}
