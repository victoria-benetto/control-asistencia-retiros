import { OFFICIAL_SHIFTS } from '../routes/student.routes';

// Valor de inscripción (pago único anual, separado de la cuota mensual)
export const ENROLLMENT_FEE = 20000;

export const STUDENT_PLANS: Record<string, { label: string; fee: number; days: number }> = {
  CLASE_SUELTA: { label: 'Clase suelta', fee: 10000, days: 0 },
  UNA_VEZ: { label: '1 vez por semana', fee: 35000, days: 1 },
  DOS_VECES: { label: '2 veces por semana', fee: 37000, days: 2 },
  TRES_VECES: { label: '3 veces por semana', fee: 40000, days: 3 },
  PASE_LIBRE: { label: 'Pase libre', fee: 60000, days: 5 },
  LIBERADO: { label: 'Liberado / Beca', fee: 0, days: 0 },
};

// Turnos oficiales disponibles por día (índices de OFFICIAL_SHIFTS)
export const DAY_SHIFTS: Record<string, string[]> = {
  LUNES: [OFFICIAL_SHIFTS[3], OFFICIAL_SHIFTS[0], OFFICIAL_SHIFTS[1]],
  MARTES: [OFFICIAL_SHIFTS[2]],
  MIERCOLES: [OFFICIAL_SHIFTS[3], OFFICIAL_SHIFTS[0], OFFICIAL_SHIFTS[1]],
  JUEVES: [OFFICIAL_SHIFTS[2]],
  VIERNES: [OFFICIAL_SHIFTS[0], OFFICIAL_SHIFTS[1]],
};

const WEEKDAY_KEYS = ['DOMINGO', 'LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO'];

export type ScheduleEntry = { day: string; shift: string };

export function getWeekdayKey(dateStr: string): string {
  return WEEKDAY_KEYS[new Date(`${dateStr}T12:00:00`).getDay()];
}

/**
 * Valida plan + cronograma. Devuelve el cronograma normalizado o un mensaje de error.
 * Soporta múltiples turnos en el mismo día (ej. Lunes mañana y Lunes tarde).
 */
export function validatePlanSchedule(plan: string, schedule: any): { schedule: ScheduleEntry[] } | { error: string } {
  const planDef = STUDENT_PLANS[plan];
  if (!planDef) return { error: 'Plan inválido.' };
  const list: ScheduleEntry[] = Array.isArray(schedule) ? schedule : [];
  if (planDef.days === 0 && plan !== 'LIBERADO') return { schedule: [] };

  const slots = new Set<string>();
  for (const entry of list) {
    if (!entry || !DAY_SHIFTS[entry.day] || !DAY_SHIFTS[entry.day].includes(entry.shift)) {
      return { error: `Turno inválido para el día ${entry?.day ?? ''}.` };
    }
    const slotKey = `${entry.day}__${entry.shift}`;
    if (slots.has(slotKey)) {
      return { error: `El turno de ${entry.day} (${entry.shift}) está repetido.` };
    }
    slots.add(slotKey);
  }

  // Si no es PASE_LIBRE ni LIBERADO, exigir la cantidad exacta de clases por semana
  if (plan !== 'PASE_LIBRE' && plan !== 'LIBERADO' && slots.size !== planDef.days) {
    return { error: `El plan "${planDef.label}" requiere exactamente ${planDef.days} clase(s)/turno(s) por semana.` };
  }

  return { schedule: list.map((e) => ({ day: e.day, shift: e.shift })) };
}

/**
 * Indica si la alumna debe figurar en la lista del turno para esa fecha.
 * Alumnas con cronograma: se usa el cronograma por día y turno. Alumnas sin cronograma (legado): se usa su turno fijo.
 */
export function studentAttendsShift(student: { shift: string; schedule?: any }, targetShift: string, dateStr: string): boolean {
  const schedule = Array.isArray(student.schedule) ? (student.schedule as ScheduleEntry[]) : null;
  if (!schedule || schedule.length === 0) {
    return student.shift === targetShift;
  }
  const dayKey = getWeekdayKey(dateStr);
  // Si el día elegido no es un día habitual de ese turno (ej. clase especial un Sábado o Domingo),
  // listar automáticamente a todas las alumnas que pertenecen al turno seleccionado.
  const isShiftRegularOnDay = Boolean(DAY_SHIFTS[dayKey]?.includes(targetShift));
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
 * Mantiene los valores internos almacenados en base de datos para 100% compatibilidad.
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
 * Devuelve la fecha límite (YYYY-MM-DD) de 30 días corridos hacia atrás desde todayDateStr (YYYY-MM-DD).
 */
export function getMakeupWindowStartDate(todayDateStr: string): string {
  const [y, m, d] = todayDateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() - MAKEUP_WINDOW_DAYS);
  const year = dt.getFullYear();
  const month = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isNonCuotaConcept(concept?: string | null): boolean {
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
}

export function isClaseSueltaConcept(concept?: string | null): boolean {
  if (!concept) return false;
  const c = concept.toLowerCase();
  return c.includes('clase suelta') || c.includes('suelta');
}

export function isLiberadoConcept(concept?: string | null): boolean {
  if (!concept) return false;
  const c = concept.toLowerCase();
  return c.includes('liberad') || c.includes('beca');
}
