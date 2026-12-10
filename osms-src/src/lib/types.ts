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
  created_at: string;
  updated_at: string;
}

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

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
  done_at: string | null;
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
  checklist: { text: string }[];
  requires_proof: boolean;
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
}
