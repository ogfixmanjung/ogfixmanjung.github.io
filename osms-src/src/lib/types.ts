export type Role = 'owner' | 'supervisor' | 'staff';
export type EmploymentStatus = 'active' | 'on_leave' | 'inactive' | 'resigned';
export type EmploymentType = 'full_time' | 'part_time' | 'contract' | 'intern';
export type Priority = 'low' | 'medium' | 'high' | 'urgent';
export type TaskStatus = 'not_started' | 'in_progress' | 'pending_review' | 'completed' | 'needs_revision' | 'on_hold';
/** Status paparan: termasuk "late" (terbitan daripada tarikh akhir) */
export type DisplayStatus = TaskStatus | 'late';
export type TaskType =
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'individual'
  | 'group'
  | 'department'
  | 'recurring'
  | 'special'
  | 'emergency'
  | 'idle'
  | 'sop';
export type Recurrence = 'none' | 'daily' | 'weekly' | 'monthly';
export type AssignMode = 'individual' | 'department' | 'all';

export interface Staff {
  id: string;
  user_id: string | null;
  email: string;
  full_name: string;
  display_name: string | null;
  employee_code: string;
  role: Role;
  position_id: string | null;
  branch_id: string | null;
  supervisor_id: string | null;
  phone: string | null;
  start_date: string | null;
  employment_status: EmploymentStatus;
  employment_type: EmploymentType;
  job_scope: string | null;
  work_schedule: string | null;
  skill_level: number | null;
  avatar_path: string | null;
  language: 'ms' | 'en';
  responsibilities: Responsibility[];
  created_at: string;
  updated_at: string;
}

export type Responsibility = 'roster' | 'supplier' | 'payroll' | 'frontdesk';
export const RESPONSIBILITIES: Responsibility[] = ['roster', 'supplier', 'payroll', 'frontdesk'];

export interface DirectoryEntry {
  id: string;
  full_name: string;
  display_name: string | null;
  employee_code: string;
  role: Role;
  branch_id: string | null;
  avatar_path: string | null;
  employment_status: EmploymentStatus;
  supervisor_id: string | null;
  position_id: string | null;
}

export interface RefItem {
  id: string;
  name: string;
  name_en: string | null;
  sort_order: number;
  is_active: boolean;
  color?: string | null;
}

export interface Branch {
  id: string;
  code: string;
  name: string;
  address: string | null;
  phone: string | null;
  manager_id: string | null;
  is_active: boolean;
}

export interface StaffDepartment {
  staff_id: string;
  department_id: string;
  is_primary: boolean;
}

export type ItemStatus = 'not_started' | 'in_progress' | 'done' | 'na' | 'deferred';
export const ITEM_STATUSES: ItemStatus[] = ['not_started', 'in_progress', 'done', 'na', 'deferred'];

export interface ChecklistItem {
  id: string;
  text: string;
  kind?: 'item' | 'heading';
  conditional?: boolean;
  status?: ItemStatus;
  done: boolean;
  done_at: string | null;
  done_by?: string | null;
  reason?: string | null;
  follow_up_date?: string | null;
  note?: string | null;
  updated_at?: string | null;
}

/** Item checklist dalam borang (template / tugasan) */
export interface DraftItem {
  text: string;
  kind?: 'item' | 'heading';
  conditional?: boolean;
}

export interface Task {
  id: string;
  branch_id: string | null;
  template_id: string | null;
  group_id: string | null;
  title: string;
  description: string | null;
  category_id: string | null;
  task_type: TaskType;
  priority: Priority;
  difficulty: number;
  points: number;
  estimated_minutes: number | null;
  assignee_id: string;
  department_id: string | null;
  assigned_by: string | null;
  assigned_date: string;
  occurrence_date: string | null;
  due_at: string | null;
  status: TaskStatus;
  checklist: ChecklistItem[];
  requires_proof: boolean;
  staff_note: string | null;
  admin_note: string | null;
  hold_reason: string | null;
  started_at: string | null;
  active_since: string | null;
  time_spent_seconds: number;
  submitted_at: string | null;
  submitted_late: boolean;
  completed_at: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  quality_rating: number | null;
  points_awarded: number | null;
  revision_count: number;
  excused: boolean;
  excuse_reason: string | null;
  requires_review: boolean;
  kpi_key: string | null;
  excused_auto: boolean;
  created_at: string;
  updated_at: string;
}

export interface TaskTemplate {
  id: string;
  branch_id: string | null;
  title: string;
  description: string | null;
  category_id: string | null;
  task_type: TaskType;
  priority: Priority;
  difficulty: number;
  points: number;
  estimated_minutes: number | null;
  checklist: DraftItem[];
  requires_proof: boolean;
  requires_review: boolean;
  skip_off_days: boolean;
  anchor: 'payroll_cutoff' | null;
  kpi_key: string | null;
  assign_mode: AssignMode;
  assignee_ids: string[];
  department_id: string | null;
  recurrence: Recurrence;
  recurrence_days: number[];
  due_time: string;
  due_offset_days: number;
  starts_on: string | null;
  ends_on: string | null;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
}

export interface TaskProof {
  id: string;
  task_id: string;
  storage_path: string;
  file_name: string | null;
  mime_type: string | null;
  note: string | null;
  uploaded_by: string | null;
  created_at: string;
}

export interface TaskEvent {
  id: number;
  task_id: string;
  actor_id: string | null;
  action: string;
  from_status: TaskStatus | null;
  to_status: TaskStatus | null;
  note: string | null;
  created_at: string;
}

export interface NotificationRow {
  id: string;
  recipient_id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  data: Record<string, unknown>;
  read_at: string | null;
  created_at: string;
}

export interface Settings {
  company: { name: string; system_name: string };
  locale: { default_language: 'ms' | 'en'; time_format: '12h' | '24h'; timezone: string; currency: string };
  tasks: { supervisor_can_approve: boolean; require_checklist_complete: boolean };
  payroll: { cutoff_day: number | null; submit_days: number };
}

export type OffKind = 'off' | 'annual' | 'mc' | 'emergency' | 'unpaid' | 'other';
export const OFF_KINDS: OffKind[] = ['off', 'annual', 'mc', 'emergency', 'unpaid', 'other'];

export interface OffDay {
  id: string;
  staff_id: string;
  off_date: string;
  kind: OffKind;
  note: string | null;
  source: 'manual' | 'roster';
  roster_id: string | null;
  created_by: string | null;
  created_at: string;
}

export interface Followup {
  id: string;
  task_id: string;
  item_id: string;
  item_text: string;
  staff_id: string;
  reason: string;
  follow_up_date: string;
  status: 'open' | 'resolved' | 'cancelled';
  resolution: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
}

export type ApprovalStatus = 'draft' | 'pending_approval' | 'approved' | 'rejected';
export type RosterStatus = ApprovalStatus | 'published';

export interface Roster {
  id: string;
  branch_id: string | null;
  week_start: string;
  status: RosterStatus;
  notes: string | null;
  prepared_by: string | null;
  submitted_at: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  published_by: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

export type ShiftKind = 'work' | OffKind;
export interface RosterShift {
  id: string;
  roster_id: string;
  staff_id: string;
  work_date: string;
  kind: ShiftKind;
  start_time: string | null;
  end_time: string | null;
  break_minutes: number;
  ot_hours: number;
  note: string | null;
}

export interface Supplier {
  id: string;
  name: string;
  contact_person: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  is_active: boolean;
}

export type ReturnStatus = 'belum_diproses' | 'menunggu_supplier' | 'diluluskan' | 'ditolak' | 'dalam_penghantaran' | 'selesai';
export const RETURN_STATUSES: ReturnStatus[] = ['belum_diproses', 'menunggu_supplier', 'diluluskan', 'ditolak', 'dalam_penghantaran', 'selesai'];

export interface SupplierReturn {
  id: string;
  supplier_id: string;
  period: string;
  product_name: string;
  quantity: number;
  reason: 'rosak' | 'salah_item' | 'lain';
  reason_note: string | null;
  status: ReturnStatus;
  contacted_on: string | null;
  supplier_ref: string | null;
  tracking_no: string | null;
  resolution: 'refund' | 'credit_note' | 'ganti' | 'tiada' | null;
  refund_amount: number | null;
  credit_note_no: string | null;
  credit_amount: number | null;
  photo_paths: string[];
  notes: string | null;
  created_by: string | null;
  updated_by: string | null;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SupplierStatement {
  id: string;
  supplier_id: string;
  period: string;
  received_on: string | null;
  notes: string | null;
}

export interface StatementLine {
  id: string;
  statement_id: string;
  invoice_no: string;
  invoice_date: string | null;
  invoice_amount: number;
  paid_amount: number;
  credit_amount: number;
  due_date: string | null;
  verification: 'belum_disemak' | 'disahkan' | 'tidak_sepadan';
  notes: string | null;
}

export interface SupplierReport {
  id: string;
  period: string;
  status: ApprovalStatus;
  total_outstanding: number | null;
  notes: string | null;
  submitted_by: string | null;
  submitted_at: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
}

export interface StaffPay {
  staff_id: string;
  pay_type: 'monthly' | 'hourly';
  basic_salary: number | null;
  hourly_rate: number | null;
  ot_rate: number | null;
  fixed_allowance: number;
  notes: string | null;
  updated_by: string | null;
  updated_at: string;
}

export interface PayrollRun {
  id: string;
  period: string;
  period_start: string;
  period_end: string;
  status: ApprovalStatus;
  notes: string | null;
  created_by: string | null;
  submitted_by: string | null;
  submitted_at: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  created_at: string;
}

export interface MoneyLine {
  name: string;
  amount: number;
}

export interface PayrollItem {
  id: string;
  run_id: string;
  staff_id: string;
  pay_type: 'monthly' | 'hourly';
  hourly_rate: number | null;
  planned_hours: number | null;
  planned_ot_hours: number | null;
  days_worked: number | null;
  hours_worked: number | null;
  leave_days: number;
  mc_days: number;
  absent_days: number;
  unpaid_leave_days: number;
  basic_pay: number | null;
  ot_hours: number;
  ot_rate: number | null;
  ot_amount: number;
  allowances: MoneyLine[];
  deductions: MoneyLine[];
  epf_employee: number | null;
  epf_employer: number | null;
  socso_employee: number | null;
  socso_employer: number | null;
  eis_employee: number | null;
  eis_employer: number | null;
  pcb: number | null;
  gross_pay: number;
  total_deductions: number;
  net_pay: number;
  notes: string | null;
  updated_by: string | null;
  updated_at: string;
}

export interface PayrollChange {
  id: number;
  run_id: string | null;
  item_id: string | null;
  staff_id: string | null;
  actor_id: string | null;
  action: string;
  reason: string;
  changes: Record<string, { from: unknown; to: unknown }>;
  created_at: string;
}

export interface IdleTask {
  id: string;
  title: string;
  description: string | null;
  assignee_ids: string[];
  sort_order: number;
  is_active: boolean;
}

export interface IdleLog {
  id: string;
  idle_task_id: string;
  staff_id: string;
  log_date: string;
  note: string | null;
  created_at: string;
}

export interface KpiRow {
  key: string;
  target: number;
  value: number | null;
  num?: number;
  den?: number;
  status: 'ok' | 'below' | 'pending' | 'no_data';
  detail?: Record<string, unknown>;
}
