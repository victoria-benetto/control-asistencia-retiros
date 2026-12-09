import {
  AdminUser,
  Student,
  TodayStudentAttendance,
  AttendanceRecord,
  PickupRecord,
  LoginResponse,
  ShiftAssistant,
  PaymentRecord,
  PaymentConcept,
  FixedExpense,
  ClassCancellationAdmin,
  ClassCancellationParent,
  RsvpResponse,
} from '../types';

const API_BASE = '/api';
const SESSION_STORAGE_KEY = 'vulpiare_session_active';

function getStoredAuthToken(): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return typeof parsed?.token === 'string' && parsed.token.trim() ? parsed.token.trim() : null;
  } catch {
    return null;
  }
}

function withAuthHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = { ...extra };
  const token = getStoredAuthToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

async function parseResponse<T>(res: Response, options?: { isLogin?: boolean }): Promise<T> {
  if (!res.ok) {
    if (res.status === 401 && !options?.isLogin && typeof window !== 'undefined') {
      try {
        window.localStorage?.removeItem(SESSION_STORAGE_KEY);
        window.dispatchEvent(new CustomEvent('vulpiare:session-expired'));
      } catch {
        // Ignorar errores de entorno sin window/localStorage
      }
    }
    let errorMsg = `Error ${res.status}: ${res.statusText}`;
    try {
      const data = await res.json();
      if (data && data.error) errorMsg = data.error;
    } catch (e) {
      // Ignorar fallo de parseo JSON
    }
    throw new Error(errorMsg);
  }
  return res.json();
}

// Autenticación Unificada (Profesores, Super Admin y Padres)
export async function loginWithDNI(dni: string, password?: string, roleChoice?: string): Promise<LoginResponse> {
  const res = await fetch(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dni, password, roleChoice }),
  });
  return parseResponse(res, { isLogin: true });
}

// Admins (Profesores)
export async function getTeachers(userDni: string): Promise<AdminUser[]> {
  const res = await fetch(`${API_BASE}/admin/teachers`, {
    headers: withAuthHeaders({ 'x-user-dni': userDni }),
  });
  return parseResponse(res);
}

export async function createTeacher(userDni: string, teacherData: { dni: string; fullName: string; password?: string; permissions: any }): Promise<AdminUser> {
  const res = await fetch(`${API_BASE}/admin/teachers`, {
    method: 'POST',
    headers: withAuthHeaders({
      'Content-Type': 'application/json',
      'x-user-dni': userDni,
    }),
    body: JSON.stringify(teacherData),
  });
  return parseResponse(res);
}

export async function updateTeacher(userDni: string, id: string, teacherData: { fullName?: string; password?: string; permissions?: any }): Promise<AdminUser> {
  const res = await fetch(`${API_BASE}/admin/teachers/${id}`, {
    method: 'PUT',
    headers: withAuthHeaders({
      'Content-Type': 'application/json',
      'x-user-dni': userDni,
    }),
    body: JSON.stringify(teacherData),
  });
  return parseResponse(res);
}

export async function deleteTeacher(userDni: string, id: string): Promise<void> {
  const res = await fetch(`${API_BASE}/admin/teachers/${id}`, {
    method: 'DELETE',
    headers: withAuthHeaders({ 'x-user-dni': userDni }),
  });
  return parseResponse(res);
}

// Alumnas
export async function getStudents(shift?: string, status?: string): Promise<Student[]> {
  const params = new URLSearchParams();
  if (shift) params.append('shift', shift);
  if (status) params.append('status', status);
  const queryString = params.toString();
  const url = queryString ? `${API_BASE}/students?${queryString}` : `${API_BASE}/students`;
  const res = await fetch(url, { headers: withAuthHeaders() });
  return parseResponse(res);
}

export async function getStudentById(id: string): Promise<Student> {
  const res = await fetch(`${API_BASE}/students/${id}`, { headers: withAuthHeaders() });
  return parseResponse(res);
}
export async function acceptStudentTerms(studentId: string, version: string = '2026.11'): Promise<{ success: boolean; student: Partial<Student> }> {
  const res = await fetch(`${API_BASE}/students/${studentId}/terms`, {
    method: 'POST',
    headers: withAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ version }),
  });
  return parseResponse(res);
}


export async function createStudent(userDni: string, studentData: any): Promise<Student> {
  const res = await fetch(`${API_BASE}/admin/students`, {
    method: 'POST',
    headers: withAuthHeaders({
      'Content-Type': 'application/json',
      'x-user-dni': userDni,
    }),
    body: JSON.stringify(studentData),
  });
  return parseResponse(res);
}

export async function updateStudent(userDni: string, id: string, studentData: any): Promise<Student> {
  const res = await fetch(`${API_BASE}/admin/students/${id}`, {
    method: 'PUT',
    headers: withAuthHeaders({
      'Content-Type': 'application/json',
      'x-user-dni': userDni,
    }),
    body: JSON.stringify(studentData),
  });
  return parseResponse(res);
}

export async function deleteStudent(userDni: string, id: string): Promise<void> {
  const res = await fetch(`${API_BASE}/admin/students/${id}`, {
    method: 'DELETE',
    headers: withAuthHeaders({ 'x-user-dni': userDni }),
  });
  return parseResponse(res);
}

// Turnos
export async function getShifts(): Promise<string[]> {
  const res = await fetch(`${API_BASE}/students/shifts`);
  return parseResponse(res);
}

// Asistencia
export interface TodayAttendanceResponse {
  date: string;
  shift: string;
  todayDayName: string;
  students: TodayStudentAttendance[];
  assistants?: ShiftAssistant[];
  isRecoverySession?: boolean;
  pickupEnabled?: boolean;
  activeRecoveryCancellation?: {
    id: string;
    originalDate: string;
    originalShift: string;
    status: string;
    reason: string;
    rescheduledDate?: string | null;
    rescheduledStartTime?: string | null;
    rescheduledEndTime?: string | null;
    rescheduledNotes?: string | null;
    pickupEnabled: boolean;
  } | null;
  cancellation?: {
    id: string;
    originalDate: string;
    originalShift: string;
    status: string;
    reason: string;
    rescheduledDate?: string | null;
    rescheduledStartTime?: string | null;
    rescheduledEndTime?: string | null;
  } | null;
  recoveryCancellations?: Array<{
    id: string;
    originalDate: string;
    originalShift: string;
    status: string;
    reason: string;
    rescheduledDate?: string | null;
    rescheduledStartTime?: string | null;
    rescheduledEndTime?: string | null;
    pickupEnabled: boolean;
  }>;
}

export async function getTodayAttendance(
  shift?: string,
  date?: string,
  cancellationId?: string
): Promise<TodayAttendanceResponse> {
  const params = new URLSearchParams();
  if (shift) params.append('shift', shift);
  if (date) params.append('date', date);
  if (cancellationId) params.append('cancellationId', cancellationId);
  const url = `${API_BASE}/attendance/today?${params.toString()}`;
  const res = await fetch(url, { headers: withAuthHeaders() });
  return parseResponse(res);
}

export async function saveAttendance(
  studentId: string,
  status: 'PRESENT' | 'ABSENT' | 'PENDING',
  recordedByAdminId?: string,
  date?: string,
  isMakeup?: boolean,
  makeupShift?: string,
  shift?: string,
  classCancellationId?: string
): Promise<any> {
  const res = await fetch(`${API_BASE}/attendance`, {
    method: 'POST',
    headers: withAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      studentId,
      status,
      recordedByAdminId,
      date,
      isMakeup,
      makeupShift,
      shift,
      ...(classCancellationId ? { classCancellationId } : {}),
    }),
  });
  return parseResponse(res);
}

export async function requestMakeupClass(studentId: string, date: string, shift: string): Promise<AttendanceRecord> {
  const res = await fetch(`${API_BASE}/attendance/makeup-request`, {
    method: 'POST',
    headers: withAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ studentId, date, shift }),
  });
  return parseResponse(res);
}

export async function cancelMakeupClass(id: string): Promise<{ success: boolean; message: string }> {
  const res = await fetch(`${API_BASE}/attendance/makeup-request/${id}`, {
    method: 'DELETE',
    headers: withAuthHeaders(),
  });
  return parseResponse(res);
}

export async function getAttendanceHistory(date?: string, shift?: string): Promise<AttendanceRecord[]> {
  const params = new URLSearchParams();
  if (date) params.append('date', date);
  if (shift) params.append('shift', shift);
  const res = await fetch(`${API_BASE}/attendance/history?${params.toString()}`, {
    headers: withAuthHeaders(),
  });
  return parseResponse(res);
}

export async function getStudentAttendances(studentId: string): Promise<AttendanceRecord[]> {
  const res = await fetch(`${API_BASE}/attendance/student/${studentId}`, {
    headers: withAuthHeaders(),
  });
  return parseResponse(res);
}

export async function deleteAttendance(id: string, userDni?: string): Promise<{ success: boolean; message: string }> {
  const extra: Record<string, string> = {};
  if (userDni) extra['x-user-dni'] = userDni;
  const res = await fetch(`${API_BASE}/attendance/${id}`, {
    method: 'DELETE',
    headers: withAuthHeaders(extra),
  });
  return parseResponse(res);
}

// Retiros
export interface SavePickupPayload {
  attendanceId: string;
  authorizedPersonId?: string;
  newAuthorizedPerson?: {
    fullName: string;
    relationship: string;
    dni?: string;
    phone?: string;
  };
  recordedByAdminId?: string;
  notes?: string;
}

export async function savePickup(data: SavePickupPayload): Promise<PickupRecord> {
  const res = await fetch(`${API_BASE}/pickups`, {
    method: 'POST',
    headers: withAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(data),
  });
  return parseResponse(res);
}

// Profesoras Acompañantes / Ayudantes
export async function getPublicTeachers(): Promise<AdminUser[]> {
  const res = await fetch(`${API_BASE}/attendance/teachers`, { headers: withAuthHeaders() });
  return parseResponse(res);
}

export async function getShiftAssistants(date?: string, shift?: string): Promise<ShiftAssistant[]> {
  const params = new URLSearchParams();
  if (date) params.append('date', date);
  if (shift) params.append('shift', shift);
  const res = await fetch(`${API_BASE}/attendance/assistants?${params.toString()}`, {
    headers: withAuthHeaders(),
  });
  return parseResponse(res);
}

export async function addShiftAssistant(date: string, shift: string, teacherId: string): Promise<ShiftAssistant> {
  const res = await fetch(`${API_BASE}/attendance/assistants`, {
    method: 'POST',
    headers: withAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ date, shift, teacherId }),
  });
  return parseResponse(res);
}

export async function removeShiftAssistant(id: string): Promise<void> {
  const res = await fetch(`${API_BASE}/attendance/assistants/${id}`, {
    method: 'DELETE',
    headers: withAuthHeaders(),
  });
  return parseResponse(res);
}

// =========================================================================
// ABM Conceptos de Pago (Gestión de Aranceles)
// =========================================================================

export async function getPaymentConcepts(): Promise<PaymentConcept[]> {
  const res = await fetch(`${API_BASE}/payments/concepts`);
  return parseResponse(res);
}

export async function createPaymentConcept(data: { name: string; amount: number; description?: string }): Promise<PaymentConcept> {
  const res = await fetch(`${API_BASE}/payments/concepts`, {
    method: 'POST',
    headers: withAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(data),
  });
  return parseResponse(res);
}

export async function updatePaymentConcept(
  id: string,
  data: { name?: string; amount?: number; description?: string; isActive?: boolean }
): Promise<PaymentConcept> {
  const res = await fetch(`${API_BASE}/payments/concepts/${id}`, {
    method: 'PUT',
    headers: withAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(data),
  });
  return parseResponse(res);
}

export async function deletePaymentConcept(id: string): Promise<{ success: boolean; message: string }> {
  const res = await fetch(`${API_BASE}/payments/concepts/${id}`, {
    method: 'DELETE',
    headers: withAuthHeaders(),
  });
  return parseResponse(res);
}

// =========================================================================
// Control de Pagos
// =========================================================================

export async function getPayments(month?: string, studentId?: string): Promise<PaymentRecord[]> {
  const params = new URLSearchParams();
  if (month) params.append('month', month);
  if (studentId) params.append('studentId', studentId);
  const queryString = params.toString();
  const url = queryString ? `${API_BASE}/payments?${queryString}` : `${API_BASE}/payments`;
  const res = await fetch(url, { headers: withAuthHeaders() });
  return parseResponse(res);
}

export async function savePayment(paymentData: {
  studentId: string;
  month: string;
  amount: number;
  expectedAmount?: number;
  concept?: string;
  operationNumber?: string;
  paymentMethod: 'TRANSFER' | 'CASH';
  receiptUrl?: string | null;
  notes?: string | null;
  recordedByAdminId?: string;
  paidAt?: string;
}): Promise<PaymentRecord> {
  const res = await fetch(`${API_BASE}/payments`, {
    method: 'POST',
    headers: withAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(paymentData),
  });
  return parseResponse(res);
}

export async function updatePayment(
  id: string,
  paymentData: {
    month?: string;
    amount?: number;
    expectedAmount?: number;
    concept?: string;
    operationNumber?: string;
    paymentMethod?: 'TRANSFER' | 'CASH';
    receiptUrl?: string | null;
    notes?: string | null;
    paidAt?: string;
  }
): Promise<PaymentRecord> {
  const res = await fetch(`${API_BASE}/payments/${id}`, {
    method: 'PUT',
    headers: withAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(paymentData),
  });
  return parseResponse(res);
}

export async function deletePayment(id: string): Promise<{ success: boolean; message: string }> {
  const res = await fetch(`${API_BASE}/payments/${id}`, {
    method: 'DELETE',
    headers: withAuthHeaders(),
  });
  return parseResponse(res);
}

export async function resetMonthPayments(studentId: string, month: string): Promise<{ success: boolean; message: string }> {
  const params = new URLSearchParams({ studentId, month });
  const res = await fetch(`${API_BASE}/payments/reset-month?${params.toString()}`, {
    method: 'DELETE',
    headers: withAuthHeaders(),
  });
  return parseResponse(res);
}


// =========================================================================
// Gastos Fijos (Super Admin)
// =========================================================================

export async function getExpenses(month?: string): Promise<FixedExpense[]> {
  const params = new URLSearchParams();
  if (month) params.append('month', month);
  const queryString = params.toString();
  const url = queryString ? `${API_BASE}/expenses?${queryString}` : `${API_BASE}/expenses`;
  const res = await fetch(url, {
    headers: withAuthHeaders(),
  });
  return parseResponse(res);
}

export async function createExpense(expenseData: {
  title: string;
  amount: number;
  date?: string;
  month?: string;
  category?: string;
  receiptUrl?: string | null;
  notes?: string | null;
  isRecurring?: boolean;
  recordedByAdminId?: string;
}): Promise<FixedExpense> {
  const res = await fetch(`${API_BASE}/expenses`, {
    method: 'POST',
    headers: withAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(expenseData),
  });
  return parseResponse(res);
}

export async function updateExpense(
  id: string,
  expenseData: Partial<FixedExpense>
): Promise<FixedExpense> {
  const res = await fetch(`${API_BASE}/expenses/${id}`, {
    method: 'PUT',
    headers: withAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(expenseData),
  });
  return parseResponse(res);
}

export async function deleteExpense(id: string): Promise<{ success: boolean; message: string }> {
  const res = await fetch(`${API_BASE}/expenses/${id}`, {
    method: 'DELETE',
    headers: withAuthHeaders(),
  });
  return parseResponse(res);
}

export async function replicateExpense(
  id: string,
  targetMonth: string,
  amount?: number
): Promise<FixedExpense> {
  const res = await fetch(`${API_BASE}/expenses/${id}/replicate`, {
    method: 'POST',
    headers: withAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ targetMonth, amount }),
  });
  return parseResponse(res);
}

export async function replicateMonthExpenses(
  fromMonth: string,
  toMonth: string,
  expenseIds?: string[],
  customAmounts?: Record<string, number>
): Promise<{ success: boolean; message: string; expenses: FixedExpense[] }> {
  const res = await fetch(`${API_BASE}/expenses/replicate-month`, {
    method: 'POST',
    headers: withAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ fromMonth, toMonth, expenseIds, customAmounts }),
  });
  return parseResponse(res);
}

// Notificaciones Web Push (Alertas en segundo plano)
export async function getVapidPublicKey(): Promise<string> {
  const res = await fetch(`${API_BASE}/notifications/vapid-public-key`);
  const data = await parseResponse<{ publicKey: string }>(res);
  return data.publicKey;
}

export async function subscribeToPushNotifications(
  studentId: string,
  subscription: PushSubscription | any
): Promise<{ success: boolean; message: string }> {
  const subJson = typeof subscription.toJSON === 'function' ? subscription.toJSON() : subscription;
  const res = await fetch(`${API_BASE}/notifications/subscribe`, {
    method: 'POST',
    headers: withAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      studentId,
      subscription: subJson,
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : undefined,
    }),
  });
  return parseResponse(res);
}

export async function unsubscribeFromPushNotifications(
  endpoint: string
): Promise<{ success: boolean; message: string }> {
  const res = await fetch(`${API_BASE}/notifications/unsubscribe`, {
    method: 'POST',
    headers: withAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ endpoint }),
  });
  return parseResponse(res);
}

export async function subscribeSuperAdminToPushNotifications(
  subscription: PushSubscription | any
): Promise<{ success: boolean; message: string }> {
  const subJson = typeof subscription.toJSON === 'function' ? subscription.toJSON() : subscription;
  const res = await fetch(`${API_BASE}/notifications/admin/subscribe`, {
    method: 'POST',
    headers: withAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      subscription: subJson,
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : undefined,
    }),
  });
  return parseResponse(res);
}

export async function unsubscribeSuperAdminFromPushNotifications(
  endpoint: string
): Promise<{ success: boolean; message: string }> {
  const res = await fetch(`${API_BASE}/notifications/admin/unsubscribe`, {
    method: 'POST',
    headers: withAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ endpoint }),
  });
  return parseResponse(res);
}

// Cancelaciones y Reprogramaciones de Clases (Gestión + Votación Sí/No)
export async function getClassCancellations(filters?: {
  status?: string;
  shift?: string;
  date?: string;
  originalDate?: string;
  rescheduledDate?: string;
  includeRestored?: boolean;
}): Promise<ClassCancellationAdmin[]> {
  const params = new URLSearchParams();
  if (filters?.status) params.append('status', filters.status);
  if (filters?.shift) params.append('shift', filters.shift);
  if (filters?.date) params.append('date', filters.date);
  if (filters?.originalDate) params.append('originalDate', filters.originalDate);
  if (filters?.rescheduledDate) params.append('rescheduledDate', filters.rescheduledDate);
  if (filters?.includeRestored) params.append('includeRestored', 'true');
  const qs = params.toString();
  const res = await fetch(`${API_BASE}/class-cancellations${qs ? `?${qs}` : ''}`, {
    headers: withAuthHeaders(),
  });
  return parseResponse(res);
}

export async function createClassCancellation(payload: {
  originalDate: string;
  originalShift: string;
  reason: string;
  mode: 'PENDING_RESCHEDULE' | 'RESCHEDULED' | 'NO_RECOVERY';
  rescheduledDate?: string;
  rescheduledStartTime?: string;
  rescheduledEndTime?: string;
  rescheduledNotes?: string;
  sendPush?: boolean;
}): Promise<ClassCancellationAdmin> {
  const res = await fetch(`${API_BASE}/class-cancellations`, {
    method: 'POST',
    headers: withAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

export async function rescheduleClassCancellation(
  id: string,
  payload: {
    rescheduledDate: string;
    rescheduledStartTime: string;
    rescheduledEndTime?: string;
    rescheduledNotes?: string;
    sendPush?: boolean;
    resetRsvps?: boolean;
  }
): Promise<ClassCancellationAdmin> {
  const res = await fetch(`${API_BASE}/class-cancellations/${id}/reschedule`, {
    method: 'PATCH',
    headers: withAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

export async function restoreClassCancellation(
  id: string,
  sendPush: boolean = true
): Promise<ClassCancellationAdmin> {
  const res = await fetch(`${API_BASE}/class-cancellations/${id}/restore`, {
    method: 'PATCH',
    headers: withAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ sendPush }),
  });
  return parseResponse(res);
}

export async function getStudentClassCancellations(studentId: string): Promise<ClassCancellationParent[]> {
  const res = await fetch(`${API_BASE}/class-cancellations/student/${studentId}`, {
    headers: withAuthHeaders(),
  });
  return parseResponse(res);
}

export async function submitRecoveryRsvp(
  cancellationId: string,
  studentId: string,
  response: RsvpResponse
): Promise<ClassCancellationParent> {
  const res = await fetch(`${API_BASE}/class-cancellations/${cancellationId}/rsvp`, {
    method: 'POST',
    headers: withAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ studentId, response }),
  });
  return parseResponse(res);
}

