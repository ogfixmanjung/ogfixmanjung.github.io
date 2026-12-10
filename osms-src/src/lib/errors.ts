import type { MessageKey } from './messages';

/** Tukar ralat Supabase / rangkaian kepada mesej mesra pengguna */
export function errorKey(err: unknown): MessageKey {
  const e = err as { message?: string; code?: string; status?: number; name?: string } | null;
  const msg = `${e?.message || ''} ${e?.code || ''}`;
  if (!e) return 'error.generic';
  if (/Failed to fetch|NetworkError|network|ERR_INTERNET/i.test(msg)) return 'error.network';
  if (/OSMS_EMAIL_NOT_REGISTERED|Database error saving new user/i.test(msg)) return 'error.emailNotRegistered';
  if (/Invalid login credentials/i.test(msg)) return 'error.invalidLogin';
  if (/Email not confirmed/i.test(msg)) return 'error.emailNotConfirmed';
  if (/User already registered/i.test(msg)) return 'error.userExists';
  if (/Password should be|weak_password/i.test(msg)) return 'error.weakPassword';
  if (/rate limit|over_email_send_rate_limit|429/i.test(msg)) return 'error.rateLimit';
  if (/OSMS_CHECKLIST_INCOMPLETE/.test(msg)) return 'error.checklistIncomplete';
  if (/OSMS_PROOF_REQUIRED/.test(msg)) return 'error.proofRequired';
  if (/OSMS_REASON_REQUIRED/.test(msg)) return 'error.reasonRequired';
  if (/OSMS_QUALITY_REQUIRED/.test(msg)) return 'error.qualityRequired';
  if (/OSMS_FOLLOWUP_REQUIRED/.test(msg)) return 'error.followupRequired';
  if (/OSMS_BAD_DATE/.test(msg)) return 'error.badDate';
  if (/OSMS_LOCKED/.test(msg)) return 'error.locked';
  if (/OSMS_NOT_APPROVED/.test(msg)) return 'error.notApproved';
  if (/OSMS_ROSTER_EMPTY/.test(msg)) return 'error.rosterEmpty';
  if (/OSMS_BAD_TRANSITION/.test(msg)) return 'error.badTransition';
  if (/OSMS_RETURN_NOT_READY/.test(msg)) return 'error.returnNotReady';
  if (/OSMS_RETURN_RESOLUTION/.test(msg)) return 'error.returnResolution';
  if (/OSMS_REPORT_EMPTY/.test(msg)) return 'error.reportEmpty';
  if (/OSMS_PAYROLL_NOT_CONFIGURED/.test(msg)) return 'error.payrollNotConfigured';
  if (/OSMS_PAYROLL_INCOMPLETE/.test(msg)) return 'error.payrollIncomplete';
  if (/OSMS_DUPLICATE\b/.test(msg)) return 'error.duplicate';
  if (/OSMS_BAD_VALUE/.test(msg)) return 'error.badValue';
  if (/OSMS_FORBIDDEN_FIELD/.test(msg)) return 'error.forbiddenField';
  if (/OSMS_BAD_STATUS/.test(msg)) return 'error.badStatus';
  if (/OSMS_CANNOT_DEMOTE_SELF/.test(msg)) return 'error.cannotDemoteSelf';
  if (/OSMS_TASK_NOT_FOUND|PGRST116/.test(msg)) return 'error.notFound';
  if (/staff_email_key/.test(msg)) return 'error.duplicateEmail';
  if (/23505|duplicate key/.test(msg)) return 'error.duplicateName';
  if (/23503|foreign key/.test(msg)) return 'error.inUse';
  if (/42501|OSMS_FORBIDDEN|OSMS_NOT_YOUR_TASK|row-level security|permission denied/i.test(msg)) return 'error.forbidden';
  if (/exceeded the maximum allowed size|Payload too large|413/i.test(msg)) return 'error.fileTooBig';
  if (/mime type|invalid_mime_type/i.test(msg)) return 'error.fileType';
  return 'error.generic';
}
