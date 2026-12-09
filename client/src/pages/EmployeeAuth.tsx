import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import {
  AlertCircle,
  CheckCircle,
  Eye,
  EyeOff,
} from "lucide-react";

import { Turnstile, type TurnstileInstance } from "@marsidev/react-turnstile";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { AuthLayout } from "@/components/modira/AuthLayout";
import { Input } from "@/components/ui/input";

import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/lib/supabase";

type AuthMode = "login" | "forgot-password" | "complete-legal";

type LegalDocument = {
  document_type: "terms_of_use" | "worker_privacy_information";
  title: string;
  version: string;
  content: string | null;
};

export default function EmployeeAuth() {
  const [, setLocation] = useLocation();

  const {
    signIn,
    signOut,
    resetPassword,
    refreshRBAC,
    loading: authLoading,
  } = useAuth();

  const [mode, setMode] = useState<AuthMode>("login");

  const [showPassword, setShowPassword] = useState(false);

  const [error, setError] = useState<string | null>(null);

  const [success, setSuccess] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);

  const [captchaToken, setCaptchaToken] = useState<string | null>(null);

  const loginCaptchaRef = useRef<TurnstileInstance | null>(null);

  const forgotCaptchaRef = useRef<TurnstileInstance | null>(null);

  const [loginForm, setLoginForm] = useState({
    email: "",
    password: "",
  });

  const [forgotForm, setForgotForm] = useState({
    email: "",
  });

  /*
   * Primer acceso de un trabajador dado de alta por Dirección
   * (perfil pending_legal, migración 194).
   */
  const [legalDocuments, setLegalDocuments] = useState<LegalDocument[]>([]);

  const [legalAccepted, setLegalAccepted] = useState({
    terms: false,
    privacy: false,
  });

  /*
   * Documentos que acepta un trabajador al activar su cuenta: las
   * condiciones de uso y la información de privacidad para personas
   * trabajadoras (migración 230). Siempre la versión vigente.
   */
  const enterLegalMode = async () => {
    const { data: documents } = await supabase
      .from("legal_documents")
      .select("document_type, title, version, content")
      .in("document_type", ["terms_of_use", "worker_privacy_information"])
      .eq("is_current", true);

    setLegalDocuments((documents ?? []) as LegalDocument[]);
    setLegalAccepted({ terms: false, privacy: false });
    setOpenDocument(null);
    setMode("complete-legal");
  };

  /*
   * Tras completar el MFA obligatorio, SessionSecurityGate devuelve aquí al
   * trabajador cuya cuenta aún está pendiente de aceptar los documentos.
   */
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData.session || cancelled) return;
      const { data: status, error: statusError } = await supabase.rpc(
        "get_current_worker_onboarding_status"
      );
      if (!cancelled && !statusError && status === "pending_legal") {
        await enterLegalMode();
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [openDocument, setOpenDocument] = useState<string | null>(null);

  /**
   * ============================================================
   * LOGIN
   * ============================================================
   */
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();

    setError(null);
    setSuccess(null);

    /*
     * El CAPTCHA es obligatorio antes de iniciar sesión.
     */
    if (!captchaToken) {
      setError(
        "Completa la verificación de seguridad antes de iniciar sesión."
      );
      return;
    }

    setLoading(true);

    try {
      const email = loginForm.email.trim();

      const result = await signIn(
        email,
        loginForm.password,
        captchaToken
      );

      if (!result.success) {
        setError(
          result.error || "Error al iniciar sesión."
        );
        return;
      }

      /*
       * Obtener el usuario autenticado después
       * del login.
       */
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError || !user) {
        await supabase.auth.signOut();

        setError(
          "No se pudo verificar la sesión."
        );

        return;
      }

      /*
       * Paso de seguridad pendiente (contraseña asignada por otra
       * persona o verificación MFA): la BD bloquea los datos hasta
       * completarlo, así que no se cierra la sesión; lo muestra
       * SessionSecurityGate.
       */
      const { data: securityStatus } = await supabase.rpc(
        "get_current_session_security_status"
      );
      if (
        securityStatus &&
        typeof securityStatus === "object" &&
        (securityStatus as { block?: string | null }).block
      ) {
        setLocation("/");
        return;
      }

      /*
       * Trabajador recién dado de alta que aún no ha aceptado
       * los documentos legales: se le piden aquí (la cuenta se
       * activa con complete_registration_legal_requirements).
       * Si la comprobación falla se sigue el flujo habitual.
       */
      const {
        data: onboardingStatus,
        error: onboardingError,
      } = await supabase.rpc(
        "get_current_worker_onboarding_status"
      );

      if (
        !onboardingError &&
        onboardingStatus === "pending_legal"
      ) {
        await enterLegalMode();
        return;
      }

      /*
       * Comprobar que el usuario pertenece a workers
       * y que el trabajador está activo.
       *
       * Esta comprobación NO sustituye a RLS/RPC.
       * Es una primera barrera de acceso a la interfaz.
       */
      const {
        data: workerData,
        error: workerError,
      } = await supabase
        .from("workers")
        .select("is_active")
        .eq("auth_user_id", user.id)
        .single();

      if (
        workerError ||
        !workerData ||
        workerData.is_active !== true
      ) {
        await supabase.auth.signOut();

        setError(
          "No tienes autorización para acceder al área de empleados."
        );

        return;
      }

      /*
       * Acceso concedido.
       */
      setLocation("/");
    } catch (error) {
      console.error(
        "[EmployeeAuth] Login error:",
        error
      );

      setError(
        "Error al iniciar sesión."
      );
    } finally {
      setLoading(false);

      /*
       * Los tokens de Turnstile son de un solo uso.
       * Después de cada intento generamos uno nuevo.
       */
      setCaptchaToken(null);
      loginCaptchaRef.current?.reset();
    }
  };

  /**
   * ============================================================
   * RECUPERACIÓN DE CONTRASEÑA
   * ============================================================
   */
  const handleForgotPassword = async (
    e: React.FormEvent
  ) => {
    e.preventDefault();

    setError(null);
    setSuccess(null);

    /*
     * El CAPTCHA es obligatorio antes de solicitar
     * la recuperación de contraseña.
     */
    if (!captchaToken) {
      setError(
        "Completa la verificación de seguridad antes de solicitar la recuperación."
      );
      return;
    }

    setLoading(true);

    try {
      const email = forgotForm.email.trim();

      /*
       * No consultamos profiles ni workers.
       *
       * Esto evita:
       * - dependencia innecesaria de RLS;
       * - consultas adicionales;
       * - enumeración de cuentas.
       *
       * Supabase Auth gestiona el envío.
       */
      const result = await resetPassword(
        email,
        captchaToken
      );

      /*
       * Mantenemos un mensaje genérico para no
       * revelar si una dirección existe o no.
       */
      if (!result.success) {
        setSuccess(
          "Si el correo electrónico corresponde a una cuenta, recibirás un enlace de recuperación."
        );

        return;
      }

      setSuccess(
        "Si el correo electrónico corresponde a una cuenta, recibirás un enlace de recuperación."
      );

      setForgotForm({
        email: "",
      });
    } catch (error) {
      console.error(
        "[EmployeeAuth] Password recovery error:",
        error
      );

      /*
       * Mensaje genérico también ante errores.
       */
      setSuccess(
        "Si el correo electrónico corresponde a una cuenta, recibirás un enlace de recuperación."
      );
    } finally {
      setLoading(false);

      /*
       * El token se invalida después del intento.
       */
      setCaptchaToken(null);
      forgotCaptchaRef.current?.reset();
    }
  };

  /**
   * ============================================================
   * ACEPTACIÓN DE DOCUMENTOS LEGALES (primer acceso)
   * ============================================================
   */
  const handleCompleteLegal = async (
    e: React.FormEvent
  ) => {
    e.preventDefault();

    setError(null);
    setSuccess(null);

    if (!legalAccepted.terms) {
      setError(
        "Debes aceptar las Condiciones de Uso para activar tu cuenta."
      );
      return;
    }

    if (!legalAccepted.privacy) {
      setError(
        "Debes confirmar que has leído la Información de Privacidad."
      );
      return;
    }

    setLoading(true);

    try {
      const { error: legalError } = await supabase.rpc(
        "complete_registration_legal_requirements",
        {
          p_terms_accepted: legalAccepted.terms,
          p_privacy_acknowledged: legalAccepted.privacy,
        }
      );

      if (legalError) {
        setError(
          legalError.message ||
            "No se ha podido activar tu cuenta."
        );
        return;
      }

      /*
       * Con el perfil ya activo se recargan trabajador,
       * roles y permisos antes de entrar.
       */
      await refreshRBAC();

      setLocation("/");
    } catch (error) {
      console.error(
        "[EmployeeAuth] Legal acceptance error:",
        error
      );

      setError(
        "No se ha podido activar tu cuenta."
      );
    } finally {
      setLoading(false);
    }
  };

  const cancelCompleteLegal = async () => {
    setLoading(true);

    try {
      await signOut();
    } finally {
      setLoading(false);
      setLegalDocuments([]);
      setLegalAccepted({ terms: false, privacy: false });
      setOpenDocument(null);
      switchMode("login");
    }
  };

  /**
   * ============================================================
   * CAMBIAR DE MODO
   * ============================================================
   */
  const switchMode = (newMode: AuthMode) => {
    setMode(newMode);
    setError(null);
    setSuccess(null);
    setCaptchaToken(null);

    loginCaptchaRef.current?.reset();
    forgotCaptchaRef.current?.reset();
  };

  const isBusy = loading || authLoading;

  return (
    <AuthLayout audience="employee">
      <div className="rounded-[10px] border border-line-subtle bg-surface">
        <div className="p-6 sm:p-8">

          {/* HEADER */}
          <div className="mb-8 text-center">
            <h1 className="m-h1 mb-1 text-ink">Área de empleados</h1>

            <p className="text-ink-2">
              {mode === "login"
                ? "Inicia sesión con tus credenciales internas"
                : mode === "complete-legal"
                  ? "Antes de entrar por primera vez, revisa y acepta estos documentos"
                  : "Recupera tu acceso de trabajador"}
            </p>
          </div>

          {/* ERROR */}
          {error && (
            <div className="mb-6 p-4 bg-danger-bg border border-danger rounded">
              <div className="flex gap-3">
                <AlertCircle className="h-5 w-5 text-danger flex-shrink-0 mt-0.5" />

                <p className="text-sm text-danger">
                  {error}
                </p>
              </div>
            </div>
          )}

          {/* SUCCESS */}
          {success && (
            <div className="mb-6 p-4 bg-success-bg border border-success rounded">
              <div className="flex gap-3">
                <CheckCircle className="h-5 w-5 text-success flex-shrink-0 mt-0.5" />

                <p className="text-sm text-success">
                  {success}
                </p>
              </div>
            </div>
          )}

          {/* ====================================================
              LOGIN
              ==================================================== */}
          {mode === "login" && (
            <form
              onSubmit={handleLogin}
              className="space-y-4"
            >
              <div>
                <label htmlFor="login-email" className="block text-sm font-semibold text-ink-2 mb-2">
                  Correo electrónico
                </label>

                <Input
                  id="login-email"
                  type="email"
                  placeholder="empleado@modira.es"
                  value={loginForm.email}
                  onChange={(e) =>
                    setLoginForm({
                      ...loginForm,
                      email: e.target.value,
                    })
                  }
                  required
                  autoComplete="username"
                  disabled={isBusy}
                  className="w-full"
                />
              </div>

              <div>
                <label htmlFor="login-password" className="block text-sm font-semibold text-ink-2 mb-2">
                  Contraseña
                </label>

                <div className="relative">
                  <Input
                    id="login-password"
                    type={
                      showPassword
                        ? "text"
                        : "password"
                    }
                    placeholder="••••••••"
                    value={loginForm.password}
                    onChange={(e) =>
                      setLoginForm({
                        ...loginForm,
                        password: e.target.value,
                      })
                    }
                    required
                    autoComplete="current-password"
                    disabled={isBusy}
                    className="w-full pr-10"
                  />

                  <button
                    type="button"
                    onClick={() =>
                      setShowPassword(!showPassword)
                    }
                    className="absolute right-2 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-ink-muted hover:text-ink-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
                    disabled={isBusy}
                    aria-pressed={showPassword}
                    aria-label={
                      showPassword
                        ? "Ocultar contraseña"
                        : "Mostrar contraseña"
                    }
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              {/* CAPTCHA */}
              <div className="flex justify-center pt-2">
                <Turnstile
                  ref={loginCaptchaRef}
                  siteKey={
                    import.meta.env
                      .VITE_TURNSTILE_SITE_KEY
                  }
                  onSuccess={(token) => {
                    setCaptchaToken(token);
                    setError(null);
                  }}
                  onExpire={() => {
                    setCaptchaToken(null);
                  }}
                  onError={() => {
                    setCaptchaToken(null);

                    setError(
                      "No se ha podido verificar el CAPTCHA. Inténtalo de nuevo."
                    );
                  }}
                />
              </div>

              <Button
                type="submit"
                className="w-full bg-brand hover:bg-brand-hover text-on-brand font-semibold py-2"
                disabled={isBusy}
              >
                {isBusy
                  ? "Verificando..."
                  : "Iniciar sesión"}
              </Button>

              <div className="text-center pt-4">
                <button
                  type="button"
                  onClick={() =>
                    switchMode("forgot-password")
                  }
                  className="text-sm text-brand-ink hover:underline"
                  disabled={isBusy}
                >
                  ¿Has olvidado tu contraseña?
                </button>
              </div>
            </form>
          )}

          {/* ====================================================
              RECUPERACIÓN
              ==================================================== */}
          {mode === "forgot-password" && (
            <form
              onSubmit={handleForgotPassword}
              className="space-y-4"
            >
              <div>
                <label htmlFor="forgot-email" className="block text-sm font-semibold text-ink-2 mb-2">
                  Correo electrónico
                </label>

                <Input
                  id="forgot-email"
                  type="email"
                  placeholder="empleado@modira.es"
                  value={forgotForm.email}
                  onChange={(e) =>
                    setForgotForm({
                      email: e.target.value,
                    })
                  }
                  required
                  autoComplete="email"
                  disabled={isBusy}
                  className="w-full"
                />
              </div>

              {/* CAPTCHA */}
              <div className="flex justify-center pt-2">
                <Turnstile
                  ref={forgotCaptchaRef}
                  siteKey={
                    import.meta.env
                      .VITE_TURNSTILE_SITE_KEY
                  }
                  onSuccess={(token) => {
                    setCaptchaToken(token);
                    setError(null);
                  }}
                  onExpire={() => {
                    setCaptchaToken(null);
                  }}
                  onError={() => {
                    setCaptchaToken(null);

                    setError(
                      "No se ha podido verificar el CAPTCHA. Inténtalo de nuevo."
                    );
                  }}
                />
              </div>

              <Button
                type="submit"
                className="w-full bg-brand hover:bg-brand-hover text-on-brand font-semibold py-2"
                disabled={isBusy}
              >
                {isBusy
                  ? "Procesando..."
                  : "Solicitar recuperación"}
              </Button>

              <div className="text-center pt-4">
                <button
                  type="button"
                  onClick={() =>
                    switchMode("login")
                  }
                  className="text-sm text-brand-ink hover:underline"
                  disabled={isBusy}
                >
                  Volver al inicio de sesión
                </button>
              </div>
            </form>
          )}

          {/* ====================================================
              PRIMER ACCESO: DOCUMENTOS LEGALES
              ==================================================== */}
          {mode === "complete-legal" && (
            <form
              onSubmit={handleCompleteLegal}
              className="space-y-4"
            >
              {(
                [
                  {
                    key: "terms" as const,
                    type: "terms_of_use",
                    fallback: "Condiciones de Uso",
                    label: "He leído y acepto las Condiciones de Uso.",
                  },
                  {
                    key: "privacy" as const,
                    type: "worker_privacy_information",
                    fallback: "Información de privacidad para personas trabajadoras",
                    label: "He recibido y leído la información sobre el tratamiento de mis datos como persona trabajadora.",
                  },
                ]
              ).map((item) => {
                const document = legalDocuments.find(
                  (doc) => doc.document_type === item.type
                );
                const isOpen = openDocument === item.type;
                const regionId = `legal-${item.type}`;

                return (
                  <div
                    key={item.key}
                    className="rounded-[10px] border border-line-subtle"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                      <div className="min-w-0">
                        <p className="text-[13px] font-semibold leading-[18px] text-ink">
                          {document?.title || item.fallback}
                        </p>
                        {document?.version ? (
                          <p className="text-xs leading-4 text-ink-muted">
                            Versión {document.version}
                          </p>
                        ) : null}
                      </div>

                      {document?.content ? (
                        <button
                          type="button"
                          onClick={() =>
                            setOpenDocument(isOpen ? null : item.type)
                          }
                          aria-expanded={isOpen}
                          aria-controls={regionId}
                          className="text-[13px] font-semibold text-brand-ink hover:underline"
                          disabled={isBusy}
                        >
                          {isOpen ? "Ocultar texto" : "Leer documento"}
                        </button>
                      ) : null}
                    </div>

                    {isOpen && document?.content ? (
                      <div
                        id={regionId}
                        tabIndex={0}
                        className="max-h-64 overflow-y-auto whitespace-pre-wrap border-t border-line-subtle px-4 py-3 text-xs leading-5 text-ink-2"
                      >
                        {document.content}
                      </div>
                    ) : null}

                    <label className="flex cursor-pointer items-start gap-2.5 border-t border-line-subtle px-4 py-3 text-[13px] leading-[18px] text-ink">
                      <input
                        type="checkbox"
                        className="mt-px h-4 w-4 shrink-0 accent-[var(--m-brand)]"
                        checked={legalAccepted[item.key]}
                        onChange={(e) => {
                          setLegalAccepted((previous) => ({
                            ...previous,
                            [item.key]: e.target.checked,
                          }));
                          setError(null);
                        }}
                        disabled={isBusy}
                      />
                      <span>{item.label}</span>
                    </label>
                  </div>
                );
              })}

              <Button
                type="submit"
                className="w-full bg-brand hover:bg-brand-hover text-on-brand font-semibold py-2"
                disabled={
                  isBusy ||
                  !legalAccepted.terms ||
                  !legalAccepted.privacy
                }
              >
                {isBusy
                  ? "Activando cuenta..."
                  : "Aceptar y entrar"}
              </Button>

              <div className="text-center pt-4">
                <button
                  type="button"
                  onClick={() => void cancelCompleteLegal()}
                  className="text-sm text-brand-ink hover:underline"
                  disabled={isBusy}
                >
                  Cerrar sesión
                </button>
              </div>
            </form>
          )}

        </div>
      </div>
    </AuthLayout>
  );
}