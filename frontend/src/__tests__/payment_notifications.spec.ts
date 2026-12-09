import { describe, it, expect, vi, beforeEach } from 'vitest';
import { calculatePreviousUnpaidMonths } from '../utils/plans';
import {
  getPaymentReminderInfo,
  checkAndTriggerPaymentNotification,
  requestPaymentNotificationPermission,
  urlBase64ToUint8Array,
  subscribeStudentToPush,
} from '../utils/paymentNotifications';

describe('Payment Reminder Notifications (Días 9, 10, 15, 20 y 25)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('devuelve aviso de "hasta mañana" para el día 9 si la cuota no está paga', () => {
    const reminder = getPaymentReminderInfo(9, false);
    expect(reminder).not.toBeNull();
    expect(reminder?.day).toBe(9);
    expect(reminder?.urgency).toBe('tomorrow');
    expect(reminder?.body).toContain('hasta mañana');
    expect(reminder?.body).toContain('10% de recargo');
    expect(reminder?.inAppBadge).toContain('Vence mañana');
  });

  it('devuelve aviso de "hasta hoy" para el día 10 si la cuota no está paga', () => {
    const reminder = getPaymentReminderInfo(10, false);
    expect(reminder).not.toBeNull();
    expect(reminder?.day).toBe(10);
    expect(reminder?.urgency).toBe('today');
    expect(reminder?.body).toContain('hasta las 23:59 hs');
    expect(reminder?.body).toContain('10% de recargo');
    expect(reminder?.inAppBadge).toContain('Vence hoy');
  });

  it('devuelve recordatorio de cuota vencida con recargo para el día 15 si no ha pagado', () => {
    const reminder = getPaymentReminderInfo(15, false);
    expect(reminder).not.toBeNull();
    expect(reminder?.day).toBe(15);
    expect(reminder?.urgency).toBe('overdue');
    expect(reminder?.body).toContain('vencida con el 10% de recargo');
    expect(reminder?.inAppBadge).toBe('Cuota adeudada');
  });

  it('devuelve segundo aviso de cuota vencida para el día 20 si no ha pagado', () => {
    const reminder = getPaymentReminderInfo(20, false);
    expect(reminder).not.toBeNull();
    expect(reminder?.day).toBe(20);
    expect(reminder?.urgency).toBe('overdue');
    expect(reminder?.title).toContain('Segundo Aviso');
    expect(reminder?.inAppBadge).toBe('Cuota adeudada');
  });

  it('devuelve último aviso del mes para el día 25 si no ha pagado', () => {
    const reminder = getPaymentReminderInfo(25, false);
    expect(reminder).not.toBeNull();
    expect(reminder?.day).toBe(25);
    expect(reminder?.urgency).toBe('overdue');
    expect(reminder?.title).toContain('Último Aviso');
    expect(reminder?.inAppBadge).toBe('Cuota adeudada');
  });

  it('no devuelve recordatorio si la cuota ya está paga (isPaid: true) en ninguno de los días', () => {
    expect(getPaymentReminderInfo(9, true)).toBeNull();
    expect(getPaymentReminderInfo(10, true)).toBeNull();
    expect(getPaymentReminderInfo(15, true)).toBeNull();
    expect(getPaymentReminderInfo(20, true)).toBeNull();
    expect(getPaymentReminderInfo(25, true)).toBeNull();
  });

  it('no devuelve recordatorio en días no estipulados (ej. día 8, 11, 14, 16, 21, 26)', () => {
    expect(getPaymentReminderInfo(8, false)).toBeNull();
    expect(getPaymentReminderInfo(11, false)).toBeNull();
    expect(getPaymentReminderInfo(14, false)).toBeNull();
    expect(getPaymentReminderInfo(16, false)).toBeNull();
    expect(getPaymentReminderInfo(21, false)).toBeNull();
    expect(getPaymentReminderInfo(26, false)).toBeNull();
    expect(getPaymentReminderInfo(1, false)).toBeNull();
  });

  it('emite notificación web si los permisos están concedidos y evita duplicados en el mismo día', () => {
    const notificationMock = vi.fn();
    (globalThis as any).Notification = notificationMock;
    (globalThis.Notification as any).permission = 'granted';

    const emitted1 = checkAndTriggerPaymentNotification('student-1', 15, false, '2026-11-15');
    expect(emitted1).toBe(true);
    expect(notificationMock).toHaveBeenCalledTimes(1);

    // Segunda invocación en el mismo día no debe duplicar la notificación
    const emitted2 = checkAndTriggerPaymentNotification('student-1', 15, false, '2026-11-15');
    expect(emitted2).toBe(false);
    expect(notificationMock).toHaveBeenCalledTimes(1);
  });

  it('solicita permisos al usuario con requestPaymentNotificationPermission', async () => {
    const requestPermissionMock = vi.fn().mockResolvedValue('granted');
    const notificationMock = vi.fn();
    (globalThis as any).Notification = notificationMock;
    (globalThis.Notification as any).permission = 'granted';
    (globalThis.Notification as any).requestPermission = requestPermissionMock;

    const result = await requestPaymentNotificationPermission('student-1', 20, false, '2026-11-20');
    expect(result).toBe('granted');
    expect(requestPermissionMock).toHaveBeenCalledTimes(1);
    expect(notificationMock).toHaveBeenCalledTimes(1);
  });

  it('convierte claves VAPID en Base64 URL-safe a Uint8Array correctamente', () => {
    const vapidKey = 'BHmxWPouuCDLxiJPETYJqIKhaH4Sqcb6UiYmzhv8wFa7IqKdtZM_6XCiidHD1gLUIZFrpwiFRSM7i5Kedr7SZrk';
    const uint8 = urlBase64ToUint8Array(vapidKey);
    expect(uint8).toBeInstanceOf(Uint8Array);
    expect(uint8.length).toBeGreaterThan(30);
  });

  it('retorna false limpiamente si el entorno no soporta ServiceWorker o PushManager', async () => {
    const res = await subscribeStudentToPush('student-1');
    expect(res).toBe(false);
  });
});

describe('Cálculo de Meses Previos Adeudados (calculatePreviousUnpaidMonths)', () => {
  it('detecta Noviembre 2026 impago con +10% de recargo estando en Diciembre 2026', () => {
    const result = calculatePreviousUnpaidMonths({
      studentPlan: 'TRES_VECES',
      studentMonthlyFee: 40000,
      studentCreatedAt: '2026-10-05T02:01:54.872Z',
      defaultMonthlyFee: 37000,
      currentMonthStr: '2026-12',
      payments: [],
    });

    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({
      month: '2026-11',
      expectedAmount: 44000,
      paidAmount: 0,
      remainingDebt: 44000,
    });
  });

  it('no marca deuda previa si la alumna pagó Noviembre en término al valor base', () => {
    const result = calculatePreviousUnpaidMonths({
      studentPlan: 'DOS_VECES',
      studentMonthlyFee: 37000,
      studentCreatedAt: '2026-10-05T02:01:54.872Z',
      defaultMonthlyFee: 37000,
      currentMonthStr: '2026-12',
      payments: [{ month: '2026-11', amount: 37000, expectedAmount: 37000, concept: 'Cuota Mensual' }],
    });

    expect(result).toEqual([]);
  });

  it('no marca Noviembre adeudado si la alumna fue dada de alta en Diciembre 2026', () => {
    const result = calculatePreviousUnpaidMonths({
      studentPlan: 'TRES_VECES',
      studentMonthlyFee: 40000,
      studentCreatedAt: '2026-12-02T15:00:00.000Z',
      defaultMonthlyFee: 37000,
      currentMonthStr: '2026-12',
      payments: [],
    });

    expect(result).toEqual([]);
  });

  it('acumula múltiples meses previos impagos respetando meses pagos intermedios', () => {
    const result = calculatePreviousUnpaidMonths({
      studentPlan: 'TRES_VECES',
      studentMonthlyFee: 40000,
      studentCreatedAt: '2026-10-05T02:01:54.872Z',
      defaultMonthlyFee: 37000,
      currentMonthStr: '2027-02',
      payments: [{ month: '2026-12', amount: 40000, expectedAmount: 40000, concept: 'Cuota Mensual' }],
    });

    expect(result.map((r) => r.month)).toEqual(['2026-11', '2027-01']);
    const total = result.reduce((sum, r) => sum + r.remainingDebt, 0);
    expect(total).toBe(88000);
  });

  it('calcula saldo restante en pagos parciales de meses previos', () => {
    const result = calculatePreviousUnpaidMonths({
      studentPlan: 'TRES_VECES',
      studentMonthlyFee: 40000,
      studentCreatedAt: '2026-10-05T02:01:54.872Z',
      defaultMonthlyFee: 37000,
      currentMonthStr: '2026-12',
      payments: [{ month: '2026-11', amount: 20000, expectedAmount: 40000, concept: 'Cuota Mensual' }],
    });

    expect(result).toHaveLength(1);
    expect(result[0].remainingDebt).toBe(20000);
  });

  it('excluye planes LIBERADO y CLASE_SUELTA', () => {
    expect(
      calculatePreviousUnpaidMonths({
        studentPlan: 'LIBERADO',
        studentMonthlyFee: 0,
        studentCreatedAt: '2026-10-05T02:01:54.872Z',
        defaultMonthlyFee: 37000,
        currentMonthStr: '2026-12',
        payments: [],
      })
    ).toEqual([]);

    expect(
      calculatePreviousUnpaidMonths({
        studentPlan: 'CLASE_SUELTA',
        studentMonthlyFee: 10000,
        studentCreatedAt: '2026-10-05T02:01:54.872Z',
        defaultMonthlyFee: 37000,
        currentMonthStr: '2026-12',
        payments: [],
      })
    ).toEqual([]);
  });

  it('omite meses marcados en inactiveMonths (ej. inactiva temporal en Noviembre que retoma en Diciembre)', () => {
    const result = calculatePreviousUnpaidMonths({
      studentPlan: 'TRES_VECES',
      studentMonthlyFee: 40000,
      studentCreatedAt: '2026-10-05T02:01:54.872Z',
      inactiveMonths: ['2026-11'],
      defaultMonthlyFee: 40000,
      currentMonthStr: '2026-12',
      payments: [],
    });

    expect(result).toEqual([]);
  });
});
