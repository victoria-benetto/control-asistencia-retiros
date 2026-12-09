import { formatShiftLabel } from './plans';

export const PICKUP_ENABLED_SHIFT_FRAGMENT = '16:45';

export function isPickupEnabledForShift(shift?: string | null): boolean {
  if (!shift) return false;
  return shift.includes(PICKUP_ENABLED_SHIFT_FRAGMENT);
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidIsoDate(value?: string | null): boolean {
  if (!value || !DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isValidTimeHHmm(value?: string | null): boolean {
  return Boolean(value && TIME_RE.test(value));
}

/**
 * Calcula la fecha/hora de inicio de la clase reprogramada en zona horaria Argentina (UTC-3).
 */
export function getClassStartDateTime(
  rescheduledDate?: string | null,
  rescheduledStartTime?: string | null
): Date | null {
  if (!isValidIsoDate(rescheduledDate) || !isValidTimeHHmm(rescheduledStartTime)) {
    return null;
  }
  const dt = new Date(`${rescheduledDate}T${rescheduledStartTime}:00-03:00`);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

/**
 * La confirmación (Sí/No) se cierra exactamente 1 hora antes del inicio de la clase reprogramada.
 */
export function getVotingDeadline(
  rescheduledDate?: string | null,
  rescheduledStartTime?: string | null
): Date | null {
  const start = getClassStartDateTime(rescheduledDate, rescheduledStartTime);
  if (!start) return null;
  return new Date(start.getTime() - 60 * 60 * 1000);
}

export function isRsvpVotingOpen(
  rescheduledDate?: string | null,
  rescheduledStartTime?: string | null,
  now: Date = new Date()
): boolean {
  const deadline = getVotingDeadline(rescheduledDate, rescheduledStartTime);
  if (!deadline) return false;
  return now.getTime() < deadline.getTime();
}

export function formatTimeAR(dt: Date): string {
  return dt.toLocaleTimeString('es-AR', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'America/Argentina/Buenos_Aires',
  });
}

export function formatDateShortAR(dateStr: string): string {
  if (!isValidIsoDate(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d, 12, 0, 0);
  const weekday = dt.toLocaleDateString('es-AR', { weekday: 'short' }).replace('.', '');
  const capWeekday = weekday.charAt(0).toUpperCase() + weekday.slice(1);
  return `${capWeekday} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
}

export interface RsvpSummary {
  totalInvited: number;
  respondedCount: number;
  yesCount: number;
  noCount: number;
  pendingCount: number;
  yesPercent: number;
  noPercent: number;
}

/**
 * Calcula porcentajes estrictamente sobre quienes respondieron (yesCount + noCount).
 * Si aún nadie respondió, yesPercent = 0 y noPercent = 0.
 */
export function computeRsvpSummary(
  totalInvited: number,
  rsvps: Array<{ response: 'YES' | 'NO' | string }>
): RsvpSummary {
  let yesCount = 0;
  let noCount = 0;

  for (const r of rsvps) {
    if (r.response === 'YES') yesCount++;
    else if (r.response === 'NO') noCount++;
  }

  const respondedCount = yesCount + noCount;
  const effectiveInvited = Math.max(totalInvited, respondedCount);
  const pendingCount = Math.max(0, effectiveInvited - respondedCount);

  let yesPercent = 0;
  let noPercent = 0;
  if (respondedCount > 0) {
    yesPercent = Math.round((yesCount / respondedCount) * 100);
    noPercent = noCount === 0 ? 0 : yesCount === 0 ? 100 : 100 - yesPercent;
  }

  return {
    totalInvited: effectiveInvited,
    respondedCount,
    yesCount,
    noCount,
    pendingCount,
    yesPercent,
    noPercent,
  };
}

export function buildCancellationPushPayload(params: {
  originalDate: string;
  originalShift: string;
  reason: string;
  status: string;
  rescheduledDate?: string | null;
  rescheduledStartTime?: string | null;
  rescheduledEndTime?: string | null;
}) {
  const origLabel = formatDateShortAR(params.originalDate);
  const shiftShort = formatShiftLabel(params.originalShift.replace(/^.*?\bde\s+/i, ''));

  if (params.status === 'RESCHEDULED' && params.rescheduledDate && params.rescheduledStartTime) {
    const recLabel = formatDateShortAR(params.rescheduledDate);
    const timeRange = params.rescheduledEndTime
      ? `${params.rescheduledStartTime} a ${params.rescheduledEndTime} hs.`
      : `${params.rescheduledStartTime} hs.`;
    const deadline = getVotingDeadline(params.rescheduledDate, params.rescheduledStartTime);
    const deadlineStr = deadline ? formatTimeAR(deadline) : null;

    return {
      title: `⚠️ Clase cancelada y reprogramada (${shiftShort})`,
      body: `Se canceló la clase del ${origLabel} (${params.reason}). Se recupera el ${recLabel} de ${timeRange}${deadlineStr ? ` Confirmá si asistís hasta las ${deadlineStr} hs.` : ''}`,
      url: '/',
      tag: `vulpiare-cancel-${params.originalDate}`,
      data: { type: 'CLASS_RESCHEDULED', originalDate: params.originalDate },
    };
  }

  if (params.status === 'NO_RECOVERY') {
    return {
      title: `⚠️ Clase cancelada — ${origLabel} (${shiftShort})`,
      body: `La clase del ${origLabel} fue suspendida (${params.reason}). Esta fecha no tiene clase de recuperación.`,
      url: '/',
      tag: `vulpiare-cancel-${params.originalDate}`,
      data: { type: 'CLASS_CANCELLED', originalDate: params.originalDate },
    };
  }

  return {
    title: `⚠️ Clase cancelada — ${origLabel} (${shiftShort})`,
    body: `La clase del ${origLabel} fue cancelada (${params.reason}). Te avisaremos por acá cuando se confirme el día y horario de recuperación.`,
    url: '/',
    tag: `vulpiare-cancel-${params.originalDate}`,
    data: { type: 'CLASS_CANCELLED', originalDate: params.originalDate },
  };
}

export function buildReschedulePushPayload(params: {
  originalDate: string;
  originalShift: string;
  rescheduledDate: string;
  rescheduledStartTime: string;
  rescheduledEndTime?: string | null;
}) {
  const origLabel = formatDateShortAR(params.originalDate);
  const recLabel = formatDateShortAR(params.rescheduledDate);
  const timeRange = params.rescheduledEndTime
    ? `${params.rescheduledStartTime} a ${params.rescheduledEndTime} hs.`
    : `${params.rescheduledStartTime} hs.`;
  const deadline = getVotingDeadline(params.rescheduledDate, params.rescheduledStartTime);
  const deadlineStr = deadline ? formatTimeAR(deadline) : null;

  return {
    title: `📅 Recuperación confirmada — ${recLabel}`,
    body: `La clase cancelada del ${origLabel} se recupera el ${recLabel} de ${timeRange}${deadlineStr ? ` Tocá para confirmar Sí/No hasta las ${deadlineStr} hs.` : ''}`,
    url: '/',
    tag: `vulpiare-reschedule-${params.originalDate}`,
    data: { type: 'CLASS_RESCHEDULED', originalDate: params.originalDate },
  };
}

export function buildRestorePushPayload(params: {
  originalDate: string;
  originalShift: string;
}) {
  const origLabel = formatDateShortAR(params.originalDate);
  const shiftShort = formatShiftLabel(params.originalShift.replace(/^.*?\bde\s+/i, ''));

  return {
    title: `✅ Clase confirmada — ${origLabel} (${shiftShort})`,
    body: `¡Buenas noticias! La clase del ${origLabel} (${shiftShort}) fue restaurada y se dictará con normalidad.`,
    url: '/',
    tag: `vulpiare-restore-${params.originalDate}`,
    data: { type: 'CLASS_RESTORED', originalDate: params.originalDate },
  };
}
