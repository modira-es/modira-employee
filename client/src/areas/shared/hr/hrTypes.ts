/**
 * Tipos de Recursos Humanos (migraciones 196-197).
 * Todas las lecturas llegan como JSON desde funciones SECURITY DEFINER;
 * los campos que el nivel de acceso no permite ver no vienen en la
 * respuesta (no se ocultan en el cliente).
 */

export type HrAccessLevel = "self" | "manager" | "hr";

export type EmploymentStatus = "onboarding" | "active" | "on_leave" | "offboarding" | "terminated";
export type WorkMode = "onsite" | "remote" | "hybrid";
export type ContractType =
  | "indefinido"
  | "temporal"
  | "practicas"
  | "formacion"
  | "fijo_discontinuo"
  | "autonomo"
  | "otro";
export type ContractStatus = "draft" | "active" | "ended" | "cancelled";
export type LeaveType =
  | "vacation"
  | "personal"
  | "sick"
  | "medical_appointment"
  | "parental"
  | "marriage"
  | "bereavement"
  | "unpaid"
  | "training"
  | "other";
export type LeaveStatus = "pending" | "approved" | "rejected" | "cancelled";
export type DocumentCategory =
  | "contract"
  | "identity"
  | "certificate"
  | "medical"
  | "justification"
  | "training"
  | "review"
  | "payroll_other"
  | "other";
export type TrainingKind = "training" | "certification";
export type TrainingStatus = "planned" | "in_progress" | "completed" | "cancelled";
export type ReviewStatus = "draft" | "shared" | "acknowledged";
export type LifecycleProcess = "onboarding" | "offboarding";
export type EventType =
  | "hire"
  | "termination"
  | "status_change"
  | "promotion"
  | "department_change"
  | "contract"
  | "salary_change"
  | "note";

export type RoleRef = { code: string; name: string };

export type VacationBalance = {
  year: number;
  allowance: number;
  adjustments: number;
  used: number;
  pending: number;
  available: number;
};

export type HrProfile = {
  // Laboral (todos los niveles)
  employee_code: string | null;
  job_title: string | null;
  department: string | null;
  manager_worker_id: string | null;
  manager_name: string | null;
  employment_status: EmploymentStatus;
  hire_date: string | null;
  work_location: string | null;
  work_mode: WorkMode | null;
  weekly_hours: number;
  annual_vacation_days: number;
  // Personal (propio y RRHH)
  legal_name?: string | null;
  national_id?: string | null;
  social_security_number?: string | null;
  birth_date?: string | null;
  personal_email?: string | null;
  phone?: string | null;
  address?: string | null;
  postal_code?: string | null;
  city?: string | null;
  province?: string | null;
  country?: string | null;
  iban?: string | null;
  emergency_contact_name?: string | null;
  emergency_contact_phone?: string | null;
  emergency_contact_relation?: string | null;
  termination_date?: string | null;
  // Solo RRHH
  termination_reason?: string | null;
  hr_notes?: string | null;
  updated_at?: string | null;
};

export type HrCapabilities = {
  edit_personal: boolean;
  manage: boolean;
  view_salary: boolean;
  edit_salary: boolean;
  view_documents: boolean;
  manage_documents: boolean;
  upload_own_documents: boolean;
  approve_leave: boolean;
  record_leave: boolean;
  manage_time: boolean;
  manage_training: boolean;
  manage_reviews: boolean;
};

export type HrContract = {
  id: string;
  contract_type: ContractType;
  start_date: string;
  end_date: string | null;
  trial_period_end: string | null;
  weekly_hours: number | null;
  working_schedule: string | null;
  professional_category: string | null;
  collective_agreement: string | null;
  /** null si quien consulta no puede ver salarios */
  gross_annual_salary: number | null;
  salary_payments: number | null;
  status: ContractStatus;
  notes: string | null;
  updated_at: string;
};

export type HrDocument = {
  id: string;
  category: DocumentCategory;
  title: string;
  file_name: string;
  storage_path: string;
  mime_type: string;
  file_size: number;
  visible_to_employee: boolean;
  uploaded_by_employee: boolean;
  leave_request_id: string | null;
  created_at: string;
};

export type HrLeaveRequest = {
  id: string;
  leave_type: LeaveType;
  start_date: string;
  end_date: string;
  half_day: boolean;
  working_days: number;
  reason: string | null;
  status: LeaveStatus;
  review_comment: string | null;
  reviewed_at: string | null;
  reviewer_name: string | null;
  created_at: string;
  has_document: boolean;
};

/** Solicitud en listados de equipo / RRHH (incluye trabajador). */
export type HrLeaveRequestRow = HrLeaveRequest & {
  worker_id: string;
  worker_name: string;
  can_review: boolean;
};

export type HrTraining = {
  id: string;
  kind: TrainingKind;
  title: string;
  provider: string | null;
  start_date: string | null;
  end_date: string | null;
  hours: number | null;
  status: TrainingStatus;
  expires_on: string | null;
  notes: string | null;
  document_id: string | null;
};

export type HrReview = {
  id: string;
  period_label: string;
  review_date: string;
  reviewer_worker_id: string | null;
  reviewer_name: string | null;
  overall_rating: number | null;
  strengths: string | null;
  improvements: string | null;
  goals: string | null;
  status: ReviewStatus;
  employee_comment: string | null;
  shared_at: string | null;
  acknowledged_at: string | null;
};

export type HrLifecycleTask = {
  id: string;
  process: LifecycleProcess;
  title: string;
  due_date: string | null;
  position: number;
  is_done: boolean;
  done_at: string | null;
};

export type HrEvent = {
  id: string;
  event_type: EventType;
  effective_date: string;
  title: string;
  description: string | null;
  visible_to_employee?: boolean;
  created_at?: string;
};

export type HrAuditEntry = {
  created_at: string;
  entity: string;
  action: string;
  changed_fields: string[];
  actor_name: string | null;
};

export type HrEmployee = {
  access: HrAccessLevel;
  worker: {
    worker_id: string;
    name: string;
    email: string | null;
    is_active: boolean;
    account_status: string | null;
    roles: RoleRef[];
  };
  has_profile: boolean;
  profile: HrProfile;
  capabilities: HrCapabilities;
  vacation: VacationBalance;
  open_time_entry: { id: string; clock_in: string; notes: string | null } | null;
  direct_reports: Array<{ worker_id: string; name: string; job_title: string | null }>;
  leave_requests: HrLeaveRequest[];
  trainings: HrTraining[];
  contracts: HrContract[];
  documents: HrDocument[];
  reviews: HrReview[];
  /** Solo RRHH */
  lifecycle_tasks?: HrLifecycleTask[];
  /** RRHH: todos · propio: los visibles para el trabajador */
  events?: HrEvent[];
  /** Solo RRHH */
  audit?: HrAuditEntry[];
};

export type HrEmployeeRow = {
  worker_id: string;
  name: string;
  email: string | null;
  is_active: boolean;
  account_status: string | null;
  roles: RoleRef[];
  has_profile: boolean;
  employee_code: string | null;
  job_title: string | null;
  department: string | null;
  manager_name: string | null;
  employment_status: EmploymentStatus;
  hire_date: string | null;
  termination_date: string | null;
  contract_type: ContractType | null;
  contract_end_date: string | null;
  clocked_in: boolean;
  on_leave_today: boolean;
  pending_requests: number;
};

export type HrDashboard = {
  headcount: number;
  onboarding: number;
  offboarding: number;
  missing_profiles: number;
  pending_requests: number;
  on_leave_today: number;
  clocked_in_now: number;
  upcoming_absences: Array<{
    id: string;
    worker_id: string;
    name: string;
    leave_type: LeaveType;
    start_date: string;
    end_date: string;
    working_days: number;
  }>;
  contracts_ending: Array<{
    id: string;
    worker_id: string;
    name: string;
    contract_type: ContractType;
    end_date: string | null;
    trial_period_end: string | null;
  }>;
  certifications_expiring: Array<{
    id: string;
    worker_id: string;
    name: string;
    title: string;
    expires_on: string;
  }>;
  reviews_pending_ack: number;
  open_lifecycle_tasks: number;
};

export type HrTimeEntry = {
  id: string;
  worker_id: string;
  worker_name: string;
  work_date: string;
  clock_in: string;
  clock_out: string | null;
  break_minutes: number;
  worked_minutes: number | null;
  source: "self" | "hr";
  notes: string | null;
  is_corrected: boolean;
  correction_reason: string | null;
  original_clock_in: string | null;
  original_clock_out: string | null;
  corrected_at: string | null;
};

export type HrTeamMember = {
  worker_id: string;
  name: string;
  job_title: string | null;
  department: string | null;
  employment_status: EmploymentStatus;
  clocked_in: boolean;
  on_leave_today: boolean;
  pending_requests: number;
  vacation: VacationBalance;
};

export type HrHoliday = { holiday_date: string; name: string };

export type HrPayrollRecord = {
  id: string;
  period_year: number;
  period_month: number;
  gross_salary: number;
  employee_deductions: number;
  net_salary: number;
  status: "approved" | "paid";
  payment_date: string | null;
  documents: Array<{ id: string; file_name: string; storage_path: string; created_at: string }>;
};

export type HrWorkerOption = { worker_id: string; name: string; is_active: boolean };
