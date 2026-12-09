import { OFFICIAL_SHIFTS } from '../types';

export type StudentPlan = 'CLASE_SUELTA' | 'UNA_VEZ' | 'DOS_VECES' | 'TRES_VECES' | 'PASE_LIBRE' | 'LIBERADO';
export type ScheduleEntry = { day: string; shift: string };

// Inscripción: pago único anual, separado de la cuota mensual
export const ENROLLMENT_FEE = 20000;

export const STUDENT_PLANS: Record<StudentPlan, { label: string; fee: number; days: number }> = {
  CLASE_SUELTA: { label: 'Clase suelta', fee: 10000, days: 0 },
  UNA_VEZ: { label: '1 vez por semana', fee: 35000, days: 1 },
  DOS_VECES: { label: '2 veces por semana', fee: 37000, days: 2 },
  TRES_VECES: { label: '3 veces por semana', fee: 40000, days: 3 },
  PASE_LIBRE: { label: 'Pase libre', fee: 60000, days: 5 },
  LIBERADO: { label: 'Liberado / Beca', fee: 0, days: 0 },
};

export const WEEK_DAYS: { key: string; label: string }[] = [
  { key: 'LUNES', label: 'Lunes' },
  { key: 'MARTES', label: 'Martes' },
  { key: 'MIERCOLES', label: 'Miércoles' },
  { key: 'JUEVES', label: 'Jueves' },
  { key: 'VIERNES', label: 'Viernes' },
];

// Turnos oficiales disponibles por día, con etiqueta horaria corta
const S_1645 = { shift: OFFICIAL_SHIFTS[0], label: '16:45 a 18 hs.' };
const S_1730 = { shift: OFFICIAL_SHIFTS[1], label: '17:30 a 19 hs.' };
const S_MJ = { shift: OFFICIAL_SHIFTS[2], label: '16 a 18 hs.' };
const S_0800 = { shift: OFFICIAL_SHIFTS[3], label: '8 a 10 hs.' };

export const DAY_SHIFTS: Record<string, { shift: string; label: string }[]> = {
  LUNES: [S_0800, S_1645, S_1730],
  MARTES: [S_MJ],
  MIERCOLES: [S_0800, S_1645, S_1730],
  JUEVES: [S_MJ],
  VIERNES: [S_1645, S_1730],
};

const WEEKDAY_KEYS = ['DOMINGO', 'LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO'];

export function getWeekdayKey(dateStr: string): string {
  return WEEKDAY_KEYS[new Date(`${dateStr}T12:00:00`).getDay()];
}

export function studentAttendsShift(
  student: { shift: string; schedule?: any },
  targetShift: string,
  dateStr: string
): boolean {
  const dayKey = getWeekdayKey(dateStr);
  const isShiftRegularOnDay = Boolean(DAY_SHIFTS[dayKey]?.some((s) => s.shift === targetShift));
  const schedule = Array.isArray(student.schedule) ? (student.schedule as ScheduleEntry[]) : null;
  if (!schedule || schedule.length === 0) {
    // Si no tiene cronograma detallado por día, se compara por turno
    if (student.shift !== targetShift) return false;
    // En días especiales/no habituales para ese turno (ej. sábado o domingo), aceptar todas las alumnas del turno
    if (!isShiftRegularOnDay) return true;
    const day = new Date(`${dateStr}T12:00:00`).getDay();
    const s = (student.shift || '').toLowerCase();
    if (s.includes('martes') || s.includes('jueves')) {
      return day === 2 || day === 4;
    }
    if (s.includes('viernes')) {
      return day === 1 || day === 3 || day === 5;
    }
    return true;
  }
  if (!isShiftRegularOnDay) {
    return schedule.some((e) => e.shift === targetShift) || student.shift === targetShift;
  }
  return schedule.some((e) => e.day === dayKey && e.shift === targetShift);
}

/**
 * Turnos donde las clases de recuperación están deshabilitadas (ni para solicitar ni como destino).
 */
export function isMakeupDisabledShift(shift?: string | null): boolean {
  if (!shift) return false;
  return shift === OFFICIAL_SHIFTS[0] || shift.includes('16:45');
}

/**
 * Indica si la alumna pertenece al turno con recuperatorios deshabilitados (16:45 a 18).
 * Si tiene cronograma por días, aplica cuando todos sus horarios pertenecen a ese turno.
 */
export function isStudentMakeupDisabled(student: { shift?: string | null; schedule?: any }): boolean {
  const schedule = Array.isArray(student.schedule) ? (student.schedule as ScheduleEntry[]) : null;
  if (schedule && schedule.length > 0) {
    return schedule.every((e) => isMakeupDisabledShift(e.shift));
  }
  return isMakeupDisabledShift(student.shift);
}

/**
 * Formatea un nombre de turno para mostrar siempre "hs." al final del rango horario
 * (ej: "Lunes y miércoles de 8 a 10" -> "Lunes y miércoles de 8 a 10 hs.", "8 a 10" -> "8 a 10 hs.").
 * Mantiene intactos los valores internos almacenados en base de datos para 100% compatibilidad.
 */
export function formatShiftLabel(shift?: string | null): string {
  if (!shift) return '';
  const trimmed = shift.trim();
  if (!trimmed) return '';
  if (/\bhs\.?$/i.test(trimmed)) {
    return trimmed.replace(/\bhs\.?$/i, 'hs.');
  }
  if (/\d{1,2}(?::\d{2})?\s+a\s+\d{1,2}(?::\d{2})?$/i.test(trimmed)) {
    return `${trimmed} hs.`;
  }
  return trimmed;
}

export const MAKEUP_WINDOW_DAYS = 30;

/**
 * Devuelve la fecha límite (YYYY-MM-DD) de 30 días corridos hacia atrás desde la fecha de referencia (por defecto hoy).
 */
export function getMakeupWindowStartDate(referenceDate: Date = new Date()): string {
  const d = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
  d.setDate(d.getDate() - MAKEUP_WINDOW_DAYS);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getTodayLocalIso(referenceDate: Date = new Date()): string {
  const year = referenceDate.getFullYear();
  const month = String(referenceDate.getMonth() + 1).padStart(2, '0');
  const day = String(referenceDate.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export const formatMoney = (n: number) => `$${n.toLocaleString('es-AR')}`;

export const describeSchedule = (schedule?: ScheduleEntry[] | null) =>
  (schedule || [])
    .map((e) => {
      const day = WEEK_DAYS.find((d) => d.key === e.day)?.label || e.day;
      const time = DAY_SHIFTS[e.day]?.find((s) => s.shift === e.shift)?.label || formatShiftLabel(e.shift);
      return `${day} ${time}`;
    })
    .join(' · ');

export const isNonCuotaConcept = (concept?: string | null): boolean => {
  if (!concept) return false;
  const c = concept.toLowerCase();
  return (
    c.includes('seguro') ||
    c.includes('inscrip') ||
    c.includes('matríc') ||
    c.includes('matric') ||
    c.includes('clase suelta') ||
    c.includes('suelta') ||
    c.includes('liberad') ||
    c.includes('beca')
  );
};

export const isClaseSueltaConcept = (concept?: string | null): boolean => {
  if (!concept) return false;
  const c = concept.toLowerCase();
  return c.includes('clase suelta') || c.includes('suelta');
};

export interface PreviousUnpaidMonth {
  month: string; // Formato YYYY-MM
  expectedAmount: number;
  paidAmount: number;
  remainingDebt: number;
}

// Primer mes desde el cual se registran y controlan cuotas mensuales en el sistema
export const PAYMENT_TRACKING_START_MONTH = '2026-11';

const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function normalizeInactiveMonths(raw?: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const set = new Set<string>();
  for (const item of raw) {
    if (typeof item === 'string') {
      const clean = item.trim();
      if (MONTH_KEY_RE.test(clean)) set.add(clean);
    }
  }
  return Array.from(set).sort();
}

/**
 * Calcula todos los meses previos al mes en curso en los que la alumna registra deuda.
 * - Comienza desde Noviembre 2026 o desde el mes de alta de la alumna (lo que sea posterior).
 * - Los meses previos sin pagos se calculan con el 10% de recargo por vencimiento.
 * - Excluye planes LIBERADO y CLASE_SUELTA.
 */
export function calculatePreviousUnpaidMonths(params: {
  studentPlan?: string | null;
  studentMonthlyFee?: number | null;
  studentCreatedAt?: string | null;
  inactiveMonths?: string[] | null;
  defaultMonthlyFee: number;
  currentMonthStr: string;
  payments: Array<{
    month: string;
    amount: number;
    expectedAmount?: number | null;
    concept?: string | null;
  }>;
}): PreviousUnpaidMonth[] {
  const {
    studentPlan,
    studentMonthlyFee,
    studentCreatedAt,
    inactiveMonths,
    defaultMonthlyFee,
    currentMonthStr,
    payments,
  } = params;

  const exemptMonths = new Set(normalizeInactiveMonths(inactiveMonths));

  if (studentPlan === 'LIBERADO' || studentPlan === 'CLASE_SUELTA') {
    return [];
  }

  const baseFee =
    studentMonthlyFee && studentMonthlyFee > 0
      ? studentMonthlyFee
      : studentPlan && STUDENT_PLANS[studentPlan as StudentPlan]
        ? STUDENT_PLANS[studentPlan as StudentPlan].fee
        : defaultMonthlyFee;

  if (!baseFee || baseFee <= 0) {
    return [];
  }

  let startMonth = PAYMENT_TRACKING_START_MONTH;
  if (studentCreatedAt) {
    const parsedDate = new Date(studentCreatedAt);
    if (!Number.isNaN(parsedDate.getTime())) {
      const createdMonth = `${parsedDate.getFullYear()}-${String(parsedDate.getMonth() + 1).padStart(2, '0')}`;
      if (createdMonth > startMonth) {
        startMonth = createdMonth;
      }
    }
  }

  if (startMonth >= currentMonthStr) {
    return [];
  }

  const [startYear, startM] = startMonth.split('-').map(Number);
  const [curYear, curM] = currentMonthStr.split('-').map(Number);
  if (!startYear || !startM || !curYear || !curM) {
    return [];
  }

  const result: PreviousUnpaidMonth[] = [];
  let y = startYear;
  let m = startM;

  while (y < curYear || (y === curYear && m < curM)) {
    const mStr = `${y}-${String(m).padStart(2, '0')}`;
    if (!exemptMonths.has(mStr)) {
      const monthPayments = payments.filter(
        (p) => p.month === mStr && (!isNonCuotaConcept(p.concept) || isClaseSueltaConcept(p.concept))
      );
      const paidAmount = monthPayments.reduce((sum, p) => sum + (p.amount || 0), 0);

      const expectedAmount =
        monthPayments.length > 0 && monthPayments[0].expectedAmount && monthPayments[0].expectedAmount > 0
          ? monthPayments[0].expectedAmount
          : Math.round(baseFee * 1.1);

      const remainingDebt = Math.max(0, expectedAmount - paidAmount);
      if (remainingDebt > 0) {
        result.push({
          month: mStr,
          expectedAmount,
          paidAmount,
          remainingDebt,
        });
      }
    }

    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }

  return result;
}

export const isLiberadoConcept = (concept?: string | null): boolean => {
  if (!concept) return false;
  const c = concept.toLowerCase();
  return c.includes('liberad') || c.includes('beca');
};
