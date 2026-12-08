import React from "react";
import { toast } from "sonner";
import {
  BriefcaseBusiness,
  Building2,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  UserPlus,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  EmptyState,
  ErrorState,
  Field,
  InlineAlert,
  LoadingState,
  Page,
  PageHeader,
  Panel,
  RefreshButton,
  StatusBadge,
  TableScroll,
  formGridClass,
  inputClass,
  splitClass,
  splitMainClass,
  splitSideClass,
  tableClasses,
  type Tone,
} from "@/components/page";
import { cn } from "@/lib/utils";

import {
  userAccountsApi,
  type AccountType,
  type ProvisioningLogEntry,
  type ProvisioningRole,
  type ProvisioningScope,
} from "./userAccountsApi";

/* ------------------------------------------------------------------ */
/* Utilidades                                                          */
/* ------------------------------------------------------------------ */

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Misma política que la Edge Function y la pantalla de nueva contraseña. */
function passwordProblem(password: string): string | null {
  if (password.length < 10) return "Al menos 10 caracteres.";
  if (password.length > 72) return "Como máximo 72 caracteres.";
  if (!/[A-Z]/.test(password)) return "Añade al menos una mayúscula.";
  if (!/[a-z]/.test(password)) return "Añade al menos una minúscula.";
  if (!/[0-9]/.test(password)) return "Añade al menos un número.";
  if (!/[^A-Za-z0-9]/.test(password)) return "Añade al menos un carácter especial.";
  return null;
}

/** Contraseña aleatoria de 16 caracteres que cumple la política. */
function generatePassword(): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnpqrstuvwxyz";
  const digits = "23456789";
  const special = "!@#$%&*?-_+=";
  const all = upper + lower + digits + special;
  const random = (max: number) => {
    const buffer = new Uint32Array(1);
    crypto.getRandomValues(buffer);
    return buffer[0] % max;
  };
  const pick = (set: string) => set[random(set.length)];
  const chars = [pick(upper), pick(lower), pick(digits), pick(special)];
  while (chars.length < 16) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = random(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

const dateFormatter = new Intl.DateTimeFormat("es-ES", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : dateFormatter.format(date);
}

const ACCOUNT_STATUS: Record<string, { label: string; tone: Tone }> = {
  pending_legal: { label: "Pendiente de activar", tone: "warning" },
  active: { label: "Activa", tone: "success" },
  blocked: { label: "Bloqueada", tone: "danger" },
};

function accountStatus(status: string | null) {
  if (!status) return { label: "Eliminada", tone: "neutral" as Tone };
  return ACCOUNT_STATUS[status] ?? { label: status, tone: "neutral" as Tone };
}

const TYPE_OPTIONS: Array<{
  value: AccountType;
  label: string;
  description: string;
  icon: typeof Building2;
}> = [
  {
    value: "client",
    label: "Cliente",
    description: "Accede al portal de clientes con su empresa.",
    icon: Building2,
  },
  {
    value: "worker",
    label: "Trabajador",
    description: "Accede al área de empleados con los roles que le asignes.",
    icon: BriefcaseBusiness,
  },
];

type FormState = {
  fullName: string;
  email: string;
  companyName: string;
  password: string;
  roleCodes: string[];
  ageConfirmed: boolean;
};

const EMPTY_FORM: FormState = {
  fullName: "",
  email: "",
  companyName: "",
  password: "",
  roleCodes: [],
  ageConfirmed: false,
};

type FieldErrors = Partial<Record<"fullName" | "email" | "companyName" | "password" | "roles" | "age", string>>;

type CreatedAccount = {
  accountType: AccountType;
  fullName: string;
  email: string;
  password: string;
};

/* ------------------------------------------------------------------ */
/* Página                                                              */
/* ------------------------------------------------------------------ */

export default function UserAccounts() {
  const [accountType, setAccountType] = React.useState<AccountType>("client");
  /** undefined = cargando · null = sin permiso */
  const [scope, setScope] = React.useState<ProvisioningScope | null | undefined>(undefined);
  const [scopeError, setScopeError] = React.useState<string | null>(null);
  const [form, setForm] = React.useState<FormState>(EMPTY_FORM);
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [showPassword, setShowPassword] = React.useState(false);
  const [created, setCreated] = React.useState<CreatedAccount | null>(null);

  const [roles, setRoles] = React.useState<ProvisioningRole[]>([]);
  const [rolesLoading, setRolesLoading] = React.useState(true);
  const [rolesError, setRolesError] = React.useState<string | null>(null);

  const [log, setLog] = React.useState<ProvisioningLogEntry[]>([]);
  const [logLoading, setLogLoading] = React.useState(true);
  const [logError, setLogError] = React.useState<string | null>(null);

  const ids = {
    fullName: React.useId(),
    email: React.useId(),
    company: React.useId(),
    password: React.useId(),
    age: React.useId(),
  };

  const loadRoles = React.useCallback(async () => {
    setRolesLoading(true);
    setRolesError(null);
    try {
      setRoles(await userAccountsApi.getRoles());
    } catch (error) {
      setRolesError(error instanceof Error ? error.message : "No se han podido cargar los roles.");
    } finally {
      setRolesLoading(false);
    }
  }, []);

  const loadLog = React.useCallback(async () => {
    setLogLoading(true);
    setLogError(null);
    try {
      setLog(await userAccountsApi.getLog(25));
    } catch (error) {
      setLogError(error instanceof Error ? error.message : "No se han podido cargar las altas recientes.");
    } finally {
      setLogLoading(false);
    }
  }, []);

  const loadScope = React.useCallback(async () => {
    setScopeError(null);
    try {
      const next = await userAccountsApi.getScope();
      setScope(next);
      // Recursos Humanos solo da de alta trabajadores (migración 199).
      if (next === "hr") setAccountType("worker");
      if (next) {
        void loadRoles();
        void loadLog();
      }
    } catch (error) {
      setScopeError(error instanceof Error ? error.message : "No se han podido comprobar tus permisos.");
    }
  }, [loadRoles, loadLog]);

  React.useEffect(() => {
    void loadScope();
  }, [loadScope]);

  const typeOptions = scope === "hr" ? TYPE_OPTIONS.filter((option) => option.value === "worker") : TYPE_OPTIONS;

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((previous) => ({ ...previous, [key]: value }));
    setSubmitError(null);
  };

  const toggleRole = (code: string) => {
    setForm((previous) => ({
      ...previous,
      roleCodes: previous.roleCodes.includes(code)
        ? previous.roleCodes.filter((value) => value !== code)
        : [...previous.roleCodes, code],
    }));
    setErrors((previous) => ({ ...previous, roles: undefined }));
    setSubmitError(null);
  };

  const validate = (): FieldErrors => {
    const next: FieldErrors = {};
    const name = form.fullName.trim();
    if (name.length < 2 || name.length > 120) next.fullName = "Escribe el nombre completo (de 2 a 120 caracteres).";
    const email = form.email.trim();
    if (!EMAIL_PATTERN.test(email) || email.length > 254) next.email = "Introduce un correo electrónico válido.";
    if (accountType === "client") {
      const company = form.companyName.trim();
      if (company.length < 2 || company.length > 200) next.companyName = "Escribe el nombre de la empresa (de 2 a 200 caracteres).";
    } else if (form.roleCodes.length === 0) {
      next.roles = "Selecciona al menos un rol.";
    }
    const problem = passwordProblem(form.password);
    if (problem) next.password = `La contraseña no es válida. ${problem}`;
    if (!form.ageConfirmed) next.age = "Confirma que la persona es mayor de edad para continuar.";
    return next;
  };

  const resetForm = () => {
    setForm(EMPTY_FORM);
    setErrors({});
    setSubmitError(null);
    setShowPassword(false);
  };

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    const nextErrors = validate();
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setSubmitError("Revisa los campos marcados antes de crear la cuenta.");
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      const result = await userAccountsApi.createAccount({
        account_type: accountType,
        full_name: form.fullName.trim(),
        email: form.email.trim(),
        password: form.password,
        age_confirmed: form.ageConfirmed,
        ...(accountType === "client"
          ? { company_name: form.companyName.trim() }
          : { role_codes: form.roleCodes }),
      });
      setCreated({
        accountType: result.account_type,
        fullName: form.fullName.trim(),
        email: result.email,
        password: form.password,
      });
      toast.success(result.account_type === "worker" ? "Trabajador dado de alta." : "Cliente dado de alta.");
      resetForm();
      void loadLog();
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "No se ha podido crear la cuenta.");
    } finally {
      setSubmitting(false);
    }
  };

  const changeType = (value: AccountType) => {
    setAccountType(value);
    setErrors({});
    setSubmitError(null);
  };

  if (scopeError) {
    return (
      <Page>
        <PageHeader title="Alta de usuarios" />
        <ErrorState title="No se han podido comprobar tus permisos" message={scopeError} onRetry={() => void loadScope()} />
      </Page>
    );
  }

  if (scope === undefined) {
    return (
      <Page>
        <PageHeader title="Alta de usuarios" />
        <LoadingState label="Comprobando tus permisos…" />
      </Page>
    );
  }

  if (scope === null) {
    return (
      <Page>
        <PageHeader title="Alta de usuarios" />
        <EmptyState
          icon={UserPlus}
          title="No puedes dar de alta cuentas"
          description="Esta sección es para Dirección y para Recursos Humanos. Si la necesitas, pide a Dirección que revise tus permisos."
        />
      </Page>
    );
  }

  return (
    <Page>
      <PageHeader
        title="Alta de usuarios"
        description={
          scope === "hr"
            ? "Da de alta a las personas que se incorporan a la plantilla. Después completa su ficha en Recursos Humanos."
            : "Crea cuentas de cliente o de trabajador."
        }
      />

      {created ? <CreatedAccountNotice account={created} onDismiss={() => setCreated(null)} /> : null}

      <div className={splitClass}>
        <div className={splitMainClass}>
          <Panel title="Nueva cuenta" description="Los campos con * son obligatorios.">
            <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
              {typeOptions.length > 1 ? (
              <fieldset className="flex flex-col gap-1.5">
                <legend className="m-label mb-1.5 text-ink-muted">Tipo de cuenta</legend>
                <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr))]">
                  {typeOptions.map((option) => {
                    const selected = accountType === option.value;
                    const Icon = option.icon;
                    return (
                      <label
                        key={option.value}
                        className={cn(
                          "flex cursor-pointer items-start gap-3 rounded-[10px] border px-4 py-3.5 has-[input:focus-visible]:ring-[3px] has-[input:focus-visible]:ring-focus/40",
                          selected
                            ? "border-brand bg-brand-soft"
                            : "border-line-subtle bg-surface hover:border-line",
                        )}
                      >
                        <input
                          type="radio"
                          name="account-type"
                          value={option.value}
                          checked={selected}
                          onChange={() => changeType(option.value)}
                          disabled={submitting}
                          className="sr-only"
                        />
                        <Icon
                          className={cn("mt-px h-[18px] w-[18px] shrink-0", selected ? "text-brand-ink" : "text-ink-muted")}
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span className="min-w-0 flex-1">
                          <span className={cn("block text-[13px] font-semibold leading-[18px]", selected ? "text-brand-ink" : "text-ink")}>
                            {option.label}
                          </span>
                          <span className="mt-0.5 block text-xs leading-[17px] text-ink-2">{option.description}</span>
                        </span>
                        <span
                          aria-hidden="true"
                          className={cn(
                            "mt-px flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border",
                            selected ? "border-brand bg-brand text-on-brand" : "border-line-strong bg-surface",
                          )}
                        >
                          {selected ? <Check className="h-3 w-3" strokeWidth={2.5} /> : null}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
              ) : (
                <p className="text-[13px] leading-5 text-ink-2">
                  Recursos Humanos da de alta cuentas de trabajador. Los roles con acceso al CRM los asigna Dirección después, desde Equipo o Roles y permisos.
                </p>
              )}

              <div className={formGridClass}>
                <Field label="Nombre completo" htmlFor={ids.fullName} required error={errors.fullName}>
                  <input
                    id={ids.fullName}
                    className={inputClass}
                    value={form.fullName}
                    onChange={(event) => update("fullName", event.target.value)}
                    autoComplete="off"
                    maxLength={120}
                    disabled={submitting}
                    aria-invalid={errors.fullName ? true : undefined}
                  />
                </Field>

                <Field
                  label="Correo electrónico"
                  htmlFor={ids.email}
                  required
                  error={errors.email}
                  hint="Será su usuario para iniciar sesión."
                >
                  <input
                    id={ids.email}
                    type="email"
                    inputMode="email"
                    className={inputClass}
                    value={form.email}
                    onChange={(event) => update("email", event.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                    maxLength={254}
                    disabled={submitting}
                    aria-invalid={errors.email ? true : undefined}
                  />
                </Field>

                {accountType === "client" ? (
                  <Field
                    label="Empresa"
                    htmlFor={ids.company}
                    required
                    error={errors.companyName}
                    hint="Se crea una empresa nueva con este nombre, igual que en el registro del portal."
                  >
                    <input
                      id={ids.company}
                      className={inputClass}
                      value={form.companyName}
                      onChange={(event) => update("companyName", event.target.value)}
                      autoComplete="off"
                      maxLength={200}
                      disabled={submitting}
                      aria-invalid={errors.companyName ? true : undefined}
                    />
                  </Field>
                ) : null}

                <Field
                  label="Contraseña inicial"
                  htmlFor={ids.password}
                  required
                  error={errors.password}
                  hint="Mínimo 10 caracteres con mayúscula, minúscula, número y carácter especial."
                >
                  <div className="flex gap-2">
                    <div className="relative min-w-0 flex-1">
                      <input
                        id={ids.password}
                        type={showPassword ? "text" : "password"}
                        className={cn(inputClass, "pr-10 font-mono")}
                        value={form.password}
                        onChange={(event) => update("password", event.target.value)}
                        autoComplete="new-password"
                        spellCheck={false}
                        maxLength={72}
                        disabled={submitting}
                        aria-invalid={errors.password ? true : undefined}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((value) => !value)}
                        disabled={submitting}
                        aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                        className="absolute right-1 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-ink-muted hover:bg-surface-2 hover:text-ink"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        ) : (
                          <Eye className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        )}
                      </button>
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={submitting}
                      onClick={() => {
                        update("password", generatePassword());
                        setShowPassword(true);
                        setErrors((previous) => ({ ...previous, password: undefined }));
                      }}
                    >
                      <KeyRound strokeWidth={1.75} aria-hidden="true" />
                      Generar
                    </Button>
                  </div>
                </Field>
              </div>

              {accountType === "worker" ? (
                <fieldset className="flex flex-col gap-1.5" aria-describedby={errors.roles ? `${ids.age}-roles-error` : undefined}>
                  <legend className="m-label mb-1.5 text-ink-muted">
                    Roles
                    <span className="ml-0.5 text-danger" aria-hidden="true">*</span>
                  </legend>
                  {rolesLoading ? (
                    <LoadingState variant="inline" label="Cargando roles…" />
                  ) : rolesError ? (
                    <InlineAlert title="No se han podido cargar los roles">
                      {rolesError}{" "}
                      <button type="button" onClick={() => void loadRoles()} className="font-semibold text-brand-ink underline-offset-2 hover:underline">
                        Reintentar
                      </button>
                    </InlineAlert>
                  ) : roles.length === 0 ? (
                    <p className="text-[13px] text-ink-muted">
                      {scope === "hr"
                        ? "No hay roles que puedas asignar. Pide a Dirección que revise los roles disponibles."
                        : "No hay roles activos. Crea uno en Roles y permisos."}
                    </p>
                  ) : (
                    <ul className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr))]">
                      {roles.map((role) => {
                        const checked = form.roleCodes.includes(role.role_code);
                        return (
                          <li key={role.role_code}>
                            <label
                              className={cn(
                                "flex h-full cursor-pointer items-start gap-3 rounded-lg border px-3 py-[11px]",
                                checked ? "border-brand-line bg-brand-soft" : "border-line-subtle bg-surface hover:border-line",
                              )}
                            >
                              <input
                                type="checkbox"
                                className="mt-0.5 h-4 w-4 shrink-0"
                                checked={checked}
                                onChange={() => toggleRole(role.role_code)}
                                disabled={submitting}
                              />
                              <span className="min-w-0 flex-1">
                                <span className="block text-[13px] font-semibold leading-[18px] text-ink">{role.role_name}</span>
                                {role.role_description ? (
                                  <span className="mt-0.5 block text-xs leading-[17px] text-ink-muted">{role.role_description}</span>
                                ) : null}
                              </span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {errors.roles ? (
                    <p id={`${ids.age}-roles-error`} className="text-xs leading-4 text-danger" role="alert">
                      {errors.roles}
                    </p>
                  ) : (
                    <p className="text-xs leading-4 text-ink-muted">
                      Los roles deciden qué secciones verá. Puedes cambiarlos después en Roles y permisos.
                    </p>
                  )}
                </fieldset>
              ) : null}

              <div className="flex flex-col gap-1.5">
                <label htmlFor={ids.age} className="flex cursor-pointer items-start gap-2.5 text-[13px] leading-[18px] text-ink">
                  <input
                    id={ids.age}
                    type="checkbox"
                    className="mt-px h-4 w-4 shrink-0"
                    checked={form.ageConfirmed}
                    onChange={(event) => {
                      update("ageConfirmed", event.target.checked);
                      setErrors((previous) => ({ ...previous, age: undefined }));
                    }}
                    disabled={submitting}
                    aria-invalid={errors.age ? true : undefined}
                  />
                  <span>
                    Confirmo que esta persona es mayor de edad.
                    <span className="ml-0.5 text-danger" aria-hidden="true">*</span>
                  </span>
                </label>
                {errors.age ? (
                  <p className="pl-[26px] text-xs leading-4 text-danger" role="alert">
                    {errors.age}
                  </p>
                ) : null}
              </div>

              {submitError ? <InlineAlert onDismiss={() => setSubmitError(null)}>{submitError}</InlineAlert> : null}

              <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-line-subtle pt-5">
                <Button type="button" variant="secondary" onClick={resetForm} disabled={submitting}>
                  Vaciar formulario
                </Button>
                <Button type="submit" aria-busy={submitting} className={cn(submitting && "pointer-events-none")}>
                  {submitting ? (
                    <Loader2 className="animate-spin" aria-hidden="true" />
                  ) : (
                    <UserPlus strokeWidth={1.75} aria-hidden="true" />
                  )}
                  {submitting ? "Creando cuenta…" : accountType === "worker" ? "Crear trabajador" : "Crear cliente"}
                </Button>
              </div>
            </form>
          </Panel>
        </div>

        <aside className={splitSideClass} aria-label="Cómo funciona el alta">
          <Panel title="Cómo funciona" className="h-full">
            <ol className="flex flex-col gap-4">
              {[
                {
                  title: "La cuenta se crea verificada",
                  body: "El correo queda confirmado y la persona puede entrar con la contraseña inicial.",
                },
                {
                  title: "Comparte el acceso por un canal seguro",
                  body: "La contraseña solo se muestra una vez, al terminar. Pídele que la cambie con «¿Has olvidado tu contraseña?».",
                },
                {
                  title: "Acepta los documentos legales al entrar",
                  body: "En su primer acceso acepta las Condiciones de Uso y la Información de Privacidad. Hasta entonces la cuenta está pendiente de activar.",
                },
                {
                  title: "Queda registrado quién la creó",
                  body: "Cada alta guarda la fecha y quién la hizo. Aparece en Altas recientes.",
                },
              ].map((step, index) => (
                <li key={step.title} className="flex gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface-2 text-xs font-semibold tabular-nums text-ink-2">
                    {index + 1}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[13px] font-semibold leading-[18px] text-ink">{step.title}</span>
                    <span className="mt-0.5 block text-xs leading-[17px] text-ink-muted">{step.body}</span>
                  </span>
                </li>
              ))}
            </ol>
          </Panel>
        </aside>
      </div>

      <Panel
        title="Altas recientes"
        count={logLoading || logError ? undefined : log.length}
        description="Cuentas creadas desde esta sección, de la más reciente a la más antigua."
        actions={<RefreshButton onClick={() => void loadLog()} loading={logLoading} />}
        flush
      >
        {logLoading && log.length === 0 ? (
          <LoadingState rows={3} label="Cargando altas recientes…" />
        ) : logError ? (
          <ErrorState compact title="No se han podido cargar las altas recientes" message={logError} onRetry={() => void loadLog()} />
        ) : log.length === 0 ? (
          <EmptyState
            compact
            icon={UserPlus}
            title="Todavía no hay altas"
            description="Cuando crees una cuenta desde el formulario aparecerá aquí con su estado de activación."
          />
        ) : (
          <TableScroll minWidth={820} label="Altas recientes">
            <table className={tableClasses.table}>
              <thead className={tableClasses.thead}>
                <tr className={tableClasses.headRow}>
                  <th scope="col" className={tableClasses.th}>Cuenta</th>
                  <th scope="col" className={tableClasses.th}>Tipo</th>
                  <th scope="col" className={tableClasses.th}>Empresa o roles</th>
                  <th scope="col" className={tableClasses.th}>Estado</th>
                  <th scope="col" className={tableClasses.th}>Creada por</th>
                  <th scope="col" className={tableClasses.th}>Fecha</th>
                </tr>
              </thead>
              <tbody className={tableClasses.tbody}>
                {log.map((entry) => {
                  const status = accountStatus(entry.account_status);
                  const detail =
                    entry.account_type === "client"
                      ? entry.company_name || "—"
                      : (entry.role_names ?? []).join(", ") || "—";
                  return (
                    <tr key={entry.id} className={tableClasses.row}>
                      <td className={cn(tableClasses.td, "max-w-[280px]")}>
                        <span className="block truncate font-medium text-ink">{entry.account_name || "Cuenta eliminada"}</span>
                        {entry.account_email ? (
                          <span className={cn(tableClasses.sub, "truncate")}>{entry.account_email}</span>
                        ) : null}
                      </td>
                      <td className={tableClasses.td}>
                        <StatusBadge tone="neutral">{entry.account_type === "worker" ? "Trabajador" : "Cliente"}</StatusBadge>
                      </td>
                      <td className={cn(tableClasses.td, "max-w-[260px] text-ink-2")}>
                        <span className="block truncate" title={detail}>{detail}</span>
                      </td>
                      <td className={tableClasses.td}>
                        <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                      </td>
                      <td className={cn(tableClasses.td, "text-ink-2")}>{entry.created_by_name || "—"}</td>
                      <td className={cn(tableClasses.td, tableClasses.tdDate)}>{formatDate(entry.created_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableScroll>
        )}
      </Panel>
    </Page>
  );
}

/* ------------------------------------------------------------------ */
/* Aviso de cuenta creada (credenciales, una sola vez)                 */
/* ------------------------------------------------------------------ */

function CreatedAccountNotice({ account, onDismiss }: { account: CreatedAccount; onDismiss: () => void }) {
  const [copied, setCopied] = React.useState(false);
  const [revealed, setRevealed] = React.useState(false);
  const destination = account.accountType === "worker" ? "el área de empleados" : "el portal de clientes";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`Usuario: ${account.email}\nContraseña inicial: ${account.password}`);
      setCopied(true);
      toast.success("Datos de acceso copiados.");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("No se han podido copiar. Selecciona el texto y cópialo a mano.");
    }
  };

  return (
    <InlineAlert
      tone="success"
      title={`${account.fullName} ya tiene cuenta de ${account.accountType === "worker" ? "trabajador" : "cliente"}`}
      onDismiss={onDismiss}
    >
      <p>
        Puede entrar en {destination} con estos datos. Compártelos por un canal seguro: la contraseña no se volverá a mostrar
        cuando cierres este aviso.
      </p>
      <dl className="mt-2.5 grid gap-x-6 gap-y-2 sm:grid-cols-[auto_1fr]">
        <dt className="m-label text-ink-muted">Usuario</dt>
        <dd className="break-all text-[13px] text-ink">{account.email}</dd>
        <dt className="m-label text-ink-muted">Contraseña inicial</dt>
        <dd className="flex flex-wrap items-center gap-2">
          <span className="break-all font-mono text-[13px] text-ink">
            {revealed ? account.password : "•".repeat(Math.min(account.password.length, 16))}
          </span>
          <Button type="button" variant="ghost" size="sm" onClick={() => setRevealed((value) => !value)}>
            {revealed ? <EyeOff strokeWidth={1.75} aria-hidden="true" /> : <Eye strokeWidth={1.75} aria-hidden="true" />}
            {revealed ? "Ocultar" : "Mostrar"}
          </Button>
        </dd>
      </dl>
      <div className="mt-3">
        <Button type="button" variant="secondary" size="sm" onClick={() => void copy()}>
          {copied ? <Check strokeWidth={1.75} aria-hidden="true" /> : <Copy strokeWidth={1.75} aria-hidden="true" />}
          {copied ? "Copiado" : "Copiar datos de acceso"}
        </Button>
      </div>
    </InlineAlert>
  );
}
