export interface CandidateDisplay {
  displayName: string;
  regNo: string;
  formatted: string;
  inlineLabel: string;
}

/**
 * Extracts a student registration/roll number from an institutional email address
 * when the local-part is strictly numeric (e.g. `2401020323@cgu-odisha.ac.in`).
 * Faculty or name-based emails (e.g. `shatarupa@cgu-odisha.ac.in`) return `""`.
 */
export function extractRegNoFromStudentEmail(email?: string | null): string {
  if (!email || typeof email !== 'string') return '';
  const local = email.trim().split('@')[0]?.trim() ?? '';
  if (/^\d{6,16}$/.test(local)) {
    return local.toUpperCase();
  }
  return '';
}

export function isGenericRollPlaceholder(rollNo?: string | null): boolean {
  const clean = (rollNo ?? '').trim().toLowerCase();
  return !clean || clean === 'cgu-student' || clean === 'student' || clean === 'unknown';
}

export function isNamePlaceholderOrRegNo(
  name?: string | null,
  regNo?: string | null,
  email?: string | null
): boolean {
  const cleanName = (name ?? '').trim();
  if (!cleanName) return true;
  const lower = cleanName.toLowerCase();
  if (lower === 'student' || lower === 'cgu-student') return true;

  const cleanReg = (regNo ?? '').trim().toLowerCase();
  if (cleanReg && !isGenericRollPlaceholder(cleanReg) && lower === cleanReg) {
    return true;
  }

  const emailReg = extractRegNoFromStudentEmail(email).toLowerCase();
  if (emailReg && lower === emailReg) {
    return true;
  }

  return false;
}

export function resolveCandidateDisplay(
  name?: string | null,
  rollNo?: string | null,
  email?: string | null
): CandidateDisplay {
  const rawRoll = (rollNo ?? '').trim();
  const inferredRoll = extractRegNoFromStudentEmail(email);
  const regNo =
    rawRoll && !isGenericRollPlaceholder(rawRoll)
      ? rawRoll
      : inferredRoll || rawRoll;

  const cleanName = (name ?? '').trim();
  const hasDistinctRealName =
    cleanName.length > 0 &&
    !isNamePlaceholderOrRegNo(cleanName, regNo, email);

  const displayName = hasDistinctRealName ? cleanName : 'Student';
  const hasVisibleReg = regNo.length > 0 && !isGenericRollPlaceholder(regNo);

  const formatted = hasVisibleReg ? `${displayName} (${regNo})` : displayName;
  const inlineLabel = hasVisibleReg ? `${displayName} · Roll No: ${regNo}` : displayName;

  return {
    displayName,
    regNo: hasVisibleReg ? regNo : '',
    formatted,
    inlineLabel,
  };
}
