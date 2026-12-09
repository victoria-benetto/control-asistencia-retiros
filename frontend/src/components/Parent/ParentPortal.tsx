import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { CheckCircle2, Clock, AlertCircle, Bell, X } from 'lucide-react';
import { Student, AttendanceRecord, PaymentRecord, PaymentConcept, ClassCancellationParent, RsvpResponse } from '../../types';
import { isNonCuotaConcept, isClaseSueltaConcept, calculatePreviousUnpaidMonths, normalizeInactiveMonths, getMakeupWindowStartDate, formatShiftLabel } from '../../utils/plans';
import { getPayments, getPaymentConcepts, cancelMakeupClass, getStudentAttendances, getStudentById, acceptStudentTerms, getStudentClassCancellations, submitRecoveryRsvp } from '../../services/api';
import { TermsAndConditionsModal } from './TermsAndConditionsModal';
import { ParentHeader } from './ParentHeader';
import { BottomNav, ParentTab } from './BottomNav';
import { HomeTab } from './HomeTab';
import { PaymentsTab, MonthSummary } from './PaymentsTab';
import { AttendanceTab } from './AttendanceTab';
import { MakeupClassModal } from './MakeupClassModal';
import { ReceiptModal } from './ReceiptModal';
import { CancelMakeupModal, ToastNotification } from './CancelMakeupModal';
import { getPaymentReminderInfo, checkAndTriggerPaymentNotification, requestPaymentNotificationPermission, subscribeStudentToPush, PaymentReminderInfo } from '../../utils/paymentNotifications';

const SESSION_STORAGE_KEY = 'vulpiare_session_active';
const CURRENT_TERMS_VERSION = '2026.11';

interface ParentPortalProps {
  student: Student & {
    attendances: AttendanceRecord[];
  };
  onLogout: () => void;
}

export const ParentPortal: React.FC<ParentPortalProps> = ({ student, onLogout }) => {
  const [activeTab, setActiveTab] = useState<ParentTab>('home');
  const [currentStudent, setCurrentStudent] = useState<Student & { attendances: AttendanceRecord[] }>(student);

  useEffect(() => {
    setCurrentStudent((prev) => ({ ...prev, ...student }));
  }, [student]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [concepts, setConcepts] = useState<PaymentConcept[]>([]);
  const [loadingPayments, setLoadingPayments] = useState<boolean>(true);
  const [viewingReceiptUrl, setViewingReceiptUrl] = useState<string | null>(null);
  const [makeupModalOpen, setMakeupModalOpen] = useState<boolean>(false);
  const [localAttendances, setLocalAttendances] = useState<AttendanceRecord[]>(student.attendances || []);
  const [recordToCancel, setRecordToCancel] = useState<AttendanceRecord | null>(null);
  const [isCancelling, setIsCancelling] = useState<boolean>(false);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [showTermsModal, setShowTermsModal] = useState<boolean>(false);
  const [isAcceptingTerms, setIsAcceptingTerms] = useState<boolean>(false);
  const [classCancellations, setClassCancellations] = useState<ClassCancellationParent[]>([]);
  const [votingCancellationId, setVotingCancellationId] = useState<string | null>(null);

  const isTermsAccepted = useMemo(() => {
    if (currentStudent.termsAcceptedAt && currentStudent.termsVersion === CURRENT_TERMS_VERSION) {
      return true;
    }
    try {
      const local = localStorage.getItem(`vulpiare_terms_accepted_${currentStudent.id}`);
      if (local === CURRENT_TERMS_VERSION) return true;
    } catch (e) {
      // ignore
    }
    return false;
  }, [currentStudent.termsAcceptedAt, currentStudent.termsVersion, currentStudent.id]);

  const handleAcceptTerms = async () => {
    try {
      setIsAcceptingTerms(true);
      await acceptStudentTerms(currentStudent.id, CURRENT_TERMS_VERSION).catch((e) => {
        console.warn('Backend terms acceptance fallback to localStorage:', e);
      });

      const nowIso = new Date().toISOString();
      try {
        localStorage.setItem(`vulpiare_terms_accepted_${currentStudent.id}`, CURRENT_TERMS_VERSION);
      } catch (e) {
        console.error('Error saving terms to localStorage:', e);
      }

      setCurrentStudent((prev) => ({
        ...prev,
        termsAcceptedAt: nowIso,
        termsVersion: CURRENT_TERMS_VERSION,
      }));

      try {
        const raw = localStorage.getItem(SESSION_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed.type === 'PARENT' && parsed.student) {
            parsed.student.termsAcceptedAt = nowIso;
            parsed.student.termsVersion = CURRENT_TERMS_VERSION;
            localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(parsed));
          }
        }
      } catch (err) {
        console.error('Error al sincronizar sesión persistente con términos:', err);
      }

      setToast({
        message: '¡Reglamento y Términos aceptados con éxito!',
        type: 'success',
      });
    } catch (err: any) {
      setToast({
        message: 'Error al registrar la aceptación de términos.',
        type: 'error',
      });
    } finally {
      setIsAcceptingTerms(false);
    }
  };

  const updatePersistentSessionAttendances = useCallback((updatedAttendances: AttendanceRecord[]) => {
    try {
      const raw = localStorage.getItem(SESSION_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.type === 'PARENT' && parsed.student) {
          parsed.student.attendances = updatedAttendances;
          localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(parsed));
        }
      }
    } catch (err) {
      console.error('Error al sincronizar sesión persistente:', err);
    }
  }, []);

  useEffect(() => {
    setLocalAttendances(student.attendances || []);
  }, [student.attendances]);

  // Fecha actual formateada
  const todayFormatted = useMemo(() => {
    const formatted = new Date().toLocaleDateString('es-AR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  }, []);

  const now = new Date();
  const todayDateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const currentMonthStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const currentDayOfMonth = now.getDate();

  // Cargar pagos y conceptos
  useEffect(() => {
    let isMounted = true;
    async function loadData() {
      try {
        setLoadingPayments(true);
        const [paymentData, conceptData, attendanceData, cancellationsData, freshStudent] = await Promise.all([
          getPayments(undefined, student.id).catch(() => []),
          getPaymentConcepts().catch(() => []),
          getStudentAttendances(student.id).catch(() => null),
          getStudentClassCancellations(student.id).catch(() => []),
          getStudentById(student.id).catch(() => null),
        ]);
        if (isMounted) {
          setPayments(paymentData || []);
          setConcepts(conceptData || []);
          setClassCancellations(Array.isArray(cancellationsData) ? cancellationsData : []);
          if (
            freshStudent &&
            typeof freshStudent === 'object' &&
            !Array.isArray(freshStudent) &&
            freshStudent.id === student.id
          ) {
            setCurrentStudent((prev) => ({
              ...prev,
              ...freshStudent,
              attendances: Array.isArray(attendanceData) ? attendanceData : prev.attendances,
            }));
            try {
              const raw = localStorage.getItem(SESSION_STORAGE_KEY);
              if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed.type === 'PARENT' && parsed.student) {
                  parsed.student = {
                    ...parsed.student,
                    ...freshStudent,
                    attendances: Array.isArray(attendanceData) ? attendanceData : parsed.student.attendances,
                  };
                  localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(parsed));
                }
              }
            } catch (err) {
              console.error('Error al sincronizar datos actualizados de alumna:', err);
            }
          }
          if (Array.isArray(attendanceData)) {
            setLocalAttendances(attendanceData);
            updatePersistentSessionAttendances(attendanceData);
          }
        }
      } catch (err) {
        console.error('Error al cargar datos del portal de alumna:', err);
      } finally {
        if (isMounted) setLoadingPayments(false);
      }
    }
    loadData();
    const handleVoteRecovery = async (cancellationId: string, response: RsvpResponse) => {
    setVotingCancellationId(cancellationId);
    try {
      const updated = await submitRecoveryRsvp(cancellationId, currentStudent.id, response);
      setClassCancellations((prev) =>
        prev.map((item) => (item.id === cancellationId ? updated : item))
      );
      setToast({
        message: response === 'YES' ? '¡Confirmaste tu asistencia a la recuperación!' : 'Registramos que no podrás asistir.',
        type: 'success',
      });
    } catch (err: any) {
      setToast({
        message: err?.message || 'No se pudo guardar tu respuesta.',
        type: 'error',
      });
      // Refrescar para reflejar cierre de votación si venció el horario
      getStudentClassCancellations(currentStudent.id)
        .then((fresh) => {
          if (Array.isArray(fresh)) setClassCancellations(fresh);
        })
        .catch(() => {});
    } finally {
      setVotingCancellationId(null);
    }
  };

  return () => {
      isMounted = false;
    };
  }, [student.id]);

  // Formateador de fechas (YYYY-MM-DD)
  const formatDateNice = (dateStr: string) => {
    if (!dateStr) return '';
    const [y, m, d] = dateStr.split('-').map(Number);
    if (!y || !m || !d) return dateStr;
    const dateObj = new Date(y, m - 1, d);
    const formatted = dateObj.toLocaleDateString('es-AR', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  };

  // Formateador de meses (YYYY-MM a "Noviembre 2026")
  const formatMonthNice = (monthStr: string) => {
    if (!monthStr) return '';
    const [y, m] = monthStr.split('-').map(Number);
    if (!y || !m) return monthStr;
    const dateObj = new Date(y, m - 1, 1);
    const formatted = dateObj.toLocaleDateString('es-AR', {
      month: 'long',
      year: 'numeric',
    });
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  };

  // Mes siguiente formateado para vencimiento
  const nextMonthFormatted = useMemo(() => {
    const nextDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const formatted = nextDate.toLocaleDateString('es-AR', {
      month: 'long',
      year: 'numeric',
    });
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  }, [now]);

  // Asistencias ordenadas descendentemente
  const sortedAttendances = useMemo(() => {
    const handleVoteRecovery = async (cancellationId: string, response: RsvpResponse) => {
    setVotingCancellationId(cancellationId);
    try {
      const updated = await submitRecoveryRsvp(cancellationId, currentStudent.id, response);
      setClassCancellations((prev) =>
        prev.map((item) => (item.id === cancellationId ? updated : item))
      );
      setToast({
        message: response === 'YES' ? '¡Confirmaste tu asistencia a la recuperación!' : 'Registramos que no podrás asistir.',
        type: 'success',
      });
    } catch (err: any) {
      setToast({
        message: err?.message || 'No se pudo guardar tu respuesta.',
        type: 'error',
      });
      // Refrescar para reflejar cierre de votación si venció el horario
      getStudentClassCancellations(currentStudent.id)
        .then((fresh) => {
          if (Array.isArray(fresh)) setClassCancellations(fresh);
        })
        .catch(() => {});
    } finally {
      setVotingCancellationId(null);
    }
  };

  return (localAttendances || [])
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [localAttendances]);

  // Registro de hoy o más reciente
  const todayRecord = useMemo(() => {
    return sortedAttendances.find((a) => a.date === todayDateStr);
  }, [sortedAttendances, todayDateStr]);

  const pastOrTodayAttendances = useMemo(() => {
    return sortedAttendances.filter((a) => a.date <= todayDateStr);
  }, [sortedAttendances, todayDateStr]);

  const mostRecentRecord = useMemo(() => {
    return todayRecord || (pastOrTodayAttendances.length > 0 ? pastOrTodayAttendances[0] : null);
  }, [todayRecord, pastOrTodayAttendances]);

  const isTodayClass = mostRecentRecord && mostRecentRecord.date === todayDateStr;

  // Cálculos financieros
  const defaultMonthlyFee = useMemo(() => {
    const activeConcept = concepts.find((c) => c.isActive && c.name.toLowerCase().includes('cuota'));
    return activeConcept?.amount || concepts[0]?.amount || 22000;
  }, [concepts]);

  const currentMonthCuotaPayments = useMemo(() => {
    return payments.filter(
      (p) =>
        p.month === currentMonthStr &&
        (!isNonCuotaConcept(p.concept) || isClaseSueltaConcept(p.concept))
    );
  }, [payments, currentMonthStr]);

  const currentMonthPaid = useMemo(() => {
    return currentMonthCuotaPayments.reduce((sum, p) => sum + (p.amount || 0), 0);
  }, [currentMonthCuotaPayments]);

  const currentExpectedFee = useMemo(() => {
    if (currentStudent.plan === 'LIBERADO') return 0;
    if (normalizeInactiveMonths(currentStudent.inactiveMonths).includes(currentMonthStr)) return 0;
    if (currentMonthCuotaPayments.length > 0 && currentMonthCuotaPayments[0].expectedAmount) {
      return currentMonthCuotaPayments[0].expectedAmount;
    }
    const baseFee = currentStudent.monthlyFee || defaultMonthlyFee;
    // El 10% de recargo rige a partir del día 11 (hasta las 23:59 del 10 se abona precio base)
    const isOverdue = currentDayOfMonth > 10;
    return isOverdue ? Math.round(baseFee * 1.1) : baseFee;
  }, [currentMonthCuotaPayments, currentStudent.plan, currentStudent.monthlyFee, currentStudent.inactiveMonths, currentMonthStr, defaultMonthlyFee, currentDayOfMonth]);

  const currentRemainingDebt = Math.max(0, currentExpectedFee - currentMonthPaid);

  // Meses previos al mes en curso con cuota adeudada (+10% de recargo por vencimiento)
  const previousUnpaidMonths = useMemo(() => {
    if (loadingPayments) return [];
    return calculatePreviousUnpaidMonths({
      studentPlan: currentStudent.plan,
      studentMonthlyFee: currentStudent.monthlyFee,
      studentCreatedAt: currentStudent.createdAt,
      inactiveMonths: currentStudent.inactiveMonths,
      defaultMonthlyFee,
      currentMonthStr,
      payments,
    });
  }, [
    loadingPayments,
    currentStudent.plan,
    currentStudent.monthlyFee,
    currentStudent.createdAt,
    currentStudent.inactiveMonths,
    defaultMonthlyFee,
    currentMonthStr,
    payments,
  ]);

  const currentMonthSurplusChild = useMemo(() => {
    const parentIds = currentMonthCuotaPayments.map((p) => p.id);
    return payments.find(
      (p) =>
        p.month > currentMonthStr &&
        parentIds.some(
          (pid) =>
            p.notes?.includes(`[ORIGIN:${pid}]`) || p.operationNumber === `SURPLUS:${pid}`
        )
    );
  }, [currentMonthCuotaPayments, payments, currentMonthStr]);

  const currentStatusInfo = useMemo(() => {
    if (currentMonthPaid >= currentExpectedFee) {
      return {
        status: 'UP_TO_DATE' as const,
        label: 'Pagado',
        badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
        icon: CheckCircle2,
      };
    }
    if (currentMonthPaid > 0) {
      return {
        status: 'PARTIAL' as const,
        label: 'Pago Parcial',
        badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
        icon: Clock,
      };
    }
    if (currentDayOfMonth <= 10) {
      return {
        status: 'PENDING' as const,
        label: 'Vence el 10',
        badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
        icon: Clock,
      };
    }
    return {
      status: 'OVERDUE' as const,
      label: 'Vencida (+10% recargo)',
      badgeClass: 'bg-rose-100 text-rose-800 border-rose-200',
      icon: AlertCircle,
    };
  }, [currentMonthPaid, currentExpectedFee, currentDayOfMonth]);

  const currentMonthConcept = currentMonthCuotaPayments[0]?.concept || 'Cuota Mensual';
  const currentMonthReceipt = currentMonthCuotaPayments.find((p) => p.receiptUrl)?.receiptUrl || null;
  const latestCurrentPayment = currentMonthCuotaPayments[0] || null;

  // Recordatorio de cuota para los días 9 y 10
  const reminderInfo = useMemo(() => {
    const isPaid = currentMonthPaid >= currentExpectedFee;
    return getPaymentReminderInfo(currentDayOfMonth, isPaid);
  }, [currentDayOfMonth, currentMonthPaid, currentExpectedFee]);

  const [notificationPermission, setNotificationPermission] = useState<string>(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      return Notification.permission;
    }
    return 'unsupported';
  });

  // Modal para solicitar permiso inmediatamente al entrar a la app si aún está en default
  const [showNotificationPromptModal, setShowNotificationPromptModal] = useState<boolean>(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      return Notification.permission === 'default';
    }
    return false;
  });

  useEffect(() => {
    // Intentar solicitar permiso del navegador inmediatamente al ingresar a la app
    if (typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'default') {
        try {
          Notification.requestPermission().then((perm) => {
            setNotificationPermission(perm);
            if (perm === 'granted') {
              setShowNotificationPromptModal(false);
              const isPaid = currentMonthPaid >= currentExpectedFee;
              checkAndTriggerPaymentNotification(student.id, currentDayOfMonth, isPaid, todayDateStr);
              subscribeStudentToPush(student.id).catch(() => {});
            }
          }).catch(() => {});
        } catch (e) {}
      } else if (Notification.permission === 'granted') {
        // Asegurar que el dispositivo esté registrado en segundo plano
        subscribeStudentToPush(student.id).catch(() => {});
      }
    }
  }, [student.id]);

  useEffect(() => {
    const isPaid = currentMonthPaid >= currentExpectedFee;
    checkAndTriggerPaymentNotification(student.id, currentDayOfMonth, isPaid, todayDateStr);
  }, [student.id, currentDayOfMonth, currentMonthPaid, currentExpectedFee, todayDateStr]);

  const handleRequestNotification = async () => {
    const isPaid = currentMonthPaid >= currentExpectedFee;
    const perm = await requestPaymentNotificationPermission(student.id, currentDayOfMonth, isPaid, todayDateStr);
    setNotificationPermission(perm);
    if (perm === 'granted') {
      subscribeStudentToPush(student.id).catch(() => {});
      setToast({
        message: '¡Notificaciones activadas! Te recordaremos el vencimiento de tu cuota incluso con la app cerrada.',
        type: 'success',
      });
    } else if (perm === 'denied') {
      setToast({
        message: 'Las notificaciones están bloqueadas en la configuración de tu navegador.',
        type: 'error',
      });
    }
  };

  // Historial de cuotas agrupadas por mes
  const monthSummaries = useMemo<MonthSummary[]>(() => {
    const monthsSet = new Set<string>();
    payments.forEach((p) => {
      if (p.month) monthsSet.add(p.month);
    });

    const sortedMonths = Array.from(monthsSet).sort((a, b) => b.localeCompare(a));

    return sortedMonths.map((m) => {
      const monthPayments = payments.filter((p) => p.month === m);
      const totalPaid = monthPayments.reduce((sum, p) => sum + (p.amount || 0), 0);
      const expectedFee = monthPayments[0]?.expectedAmount || currentStudent.monthlyFee || defaultMonthlyFee;
      const isCurrent = m === currentMonthStr;
      const isFuture = m > currentMonthStr;

      const isSurplusFromPrevious = monthPayments.some(
        (p) =>
          p.notes?.includes('[ORIGIN:') ||
          p.notes?.toLowerCase().includes('excedente acreditado')
      );

      const parentIds = monthPayments.map((p) => p.id);
      const generatedChild = payments.find(
        (p) =>
          p.month > m &&
          parentIds.some(
            (pid) =>
              p.notes?.includes(`[ORIGIN:${pid}]`) || p.operationNumber === `SURPLUS:${pid}`
          )
      );

      const receiptUrls = monthPayments
        .map((p) => p.receiptUrl)
        .filter(Boolean) as string[];

      const methods = Array.from(new Set(monthPayments.map((p) => p.paymentMethod)));
      const methodLabel =
        methods.length > 1
          ? 'Transferencia y Efectivo'
          : methods[0] === 'TRANSFER'
          ? 'Transferencia Bancaria'
          : 'Efectivo';

      const latestPayment = monthPayments[0];

      return {
        month: m,
        totalPaid,
        expectedFee,
        isCurrent,
        isFuture,
        isSurplusFromPrevious,
        generatedChild,
        payments: monthPayments,
        latestPayment,
        receiptUrls,
        methodLabel,
      };
    });
  }, [payments, currentMonthStr, defaultMonthlyFee, currentStudent.monthlyFee]);

  const monthlyMetrics = useMemo(() => {
    // 🔒 REGLA: Las ausencias se pueden recuperar desde hoy hasta 30 días corridos hacia atrás
    const makeupWindowStart = getMakeupWindowStartDate(now);
    const eligibleAbsences = localAttendances.filter((a) =>
      a.status === 'ABSENT' && !a.isMakeup && a.date >= makeupWindowStart && a.date <= todayDateStr
    );
    const completedMakeups = localAttendances.filter((a) =>
      a.isMakeup && a.status === 'PRESENT' && a.date >= makeupWindowStart
    );
    const pendingMakeup = localAttendances.find((a) => a.isMakeup && a.status === 'PENDING');
    const remainingToRecover = Math.max(0, eligibleAbsences.length - completedMakeups.length - (pendingMakeup ? 1 : 0));
    return {
      toRecoverClasses: remainingToRecover,
      hasPendingMakeup: Boolean(pendingMakeup),
      pendingMakeupRecord: pendingMakeup || null,
    };
  }, [localAttendances, todayDateStr]);

  const handleMakeupSuccess = (newRecord: AttendanceRecord) => {
    setLocalAttendances((prev) => {
      const updated = [newRecord, ...prev.filter((a) => a.id !== newRecord.id)];
      updatePersistentSessionAttendances(updated);
      return updated;
    });
    setToast({
      message: '¡Clase de recuperación agendada exitosamente!',
      type: 'success',
    });
    getStudentAttendances(student.id).then((fresh) => {
      if (Array.isArray(fresh)) {
        setLocalAttendances(fresh);
        updatePersistentSessionAttendances(fresh);
      }
    }).catch(() => {});
  };

  const handleCancelMakeup = (recordId: string) => {
    const target = localAttendances.find((a) => a.id === recordId) || ({ id: recordId } as AttendanceRecord);
    setRecordToCancel(target);
  };

  const executeCancelMakeup = async () => {
    if (!recordToCancel) return;
    setIsCancelling(true);
    try {
      await cancelMakeupClass(recordToCancel.id);
      const updated = localAttendances.filter((a) => a.id !== recordToCancel.id);
      setLocalAttendances(updated);
      updatePersistentSessionAttendances(updated);
      setRecordToCancel(null);
      setToast({
        message: 'Clase de recuperación cancelada exitosamente. Tu cupo ya está disponible nuevamente.',
        type: 'success',
      });
      getStudentAttendances(student.id).then((fresh) => {
        if (Array.isArray(fresh)) {
          setLocalAttendances(fresh);
          updatePersistentSessionAttendances(fresh);
        }
      }).catch(() => {});
    } catch (err: any) {
      setToast({
        message: err.message || 'Error al cancelar la clase de recuperación.',
        type: 'error',
      });
      setRecordToCancel(null);
    } finally {
      setIsCancelling(false);
    }
  };

  const handleSelectTab = (tab: ParentTab) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, behavior: tab === activeTab ? 'smooth' : 'auto' });
    }
  };

  const handleVoteRecovery = async (cancellationId: string, response: RsvpResponse) => {
    setVotingCancellationId(cancellationId);
    try {
      const updated = await submitRecoveryRsvp(cancellationId, currentStudent.id, response);
      setClassCancellations((prev) =>
        prev.map((item) => (item.id === cancellationId ? updated : item))
      );
      setToast({
        message: response === 'YES' ? '¡Confirmaste tu asistencia a la recuperación!' : 'Registramos que no podrás asistir.',
        type: 'success',
      });
    } catch (err: any) {
      setToast({
        message: err?.message || 'No se pudo guardar tu respuesta.',
        type: 'error',
      });
      // Refrescar para reflejar cierre de votación si venció el horario
      getStudentClassCancellations(currentStudent.id)
        .then((fresh) => {
          if (Array.isArray(fresh)) setClassCancellations(fresh);
        })
        .catch(() => {});
    } finally {
      setVotingCancellationId(null);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[#fdf7ff] text-slate-900 antialiased pb-28">
      {/* Header fijo superior modular */}
      <ParentHeader todayFormatted={todayFormatted} onLogout={onLogout} />

      {/* Contenedor Principal con las pestañas */}
      <main className="max-w-xl mx-auto px-4 sm:px-6 pt-5">
        {activeTab === 'home' && (
          <HomeTab
            student={{ ...student, attendances: localAttendances }}
            mostRecentRecord={mostRecentRecord}
            isTodayClass={Boolean(isTodayClass)}
            formatDateNice={formatDateNice}
            onSelectTab={handleSelectTab}
            onOpenMakeupModal={() => setMakeupModalOpen(true)}
            onCancelMakeup={handleCancelMakeup}
            reminderInfo={reminderInfo}
            notificationPermission={notificationPermission}
            onRequestNotification={handleRequestNotification}
            currentStatusInfo={currentStatusInfo}
            classCancellations={classCancellations}
            onVoteRecovery={handleVoteRecovery}
            votingCancellationId={votingCancellationId}
          />
        )}

        {activeTab === 'payments' && (
          <PaymentsTab
            student={student}
            payments={payments}
            monthSummaries={monthSummaries}
            currentStatusInfo={currentStatusInfo}
            currentExpectedFee={currentExpectedFee}
            currentMonthPaid={currentMonthPaid}
            currentRemainingDebt={currentRemainingDebt}
            previousUnpaidMonths={previousUnpaidMonths}
            currentMonthSurplusChild={currentMonthSurplusChild}
            currentMonthConcept={currentMonthConcept}
            currentMonthReceipt={currentMonthReceipt}
            latestCurrentPayment={latestCurrentPayment}
            nextMonthFormatted={nextMonthFormatted}
            onViewReceipt={setViewingReceiptUrl}
            formatMonthNice={formatMonthNice}
            formatDateNice={formatDateNice}
            reminderInfo={reminderInfo}
            notificationPermission={notificationPermission}
            onRequestNotification={handleRequestNotification}
          />
        )}

        {activeTab === 'attendance' && (
          <AttendanceTab
            student={student}
            sortedAttendances={sortedAttendances}
            formatDateNice={formatDateNice}
            onOpenMakeupModal={() => setMakeupModalOpen(true)}
            onCancelMakeup={handleCancelMakeup}
            toRecoverClasses={monthlyMetrics.toRecoverClasses}
            hasPendingMakeup={monthlyMetrics.hasPendingMakeup}
            classCancellations={classCancellations}
          />
        )}
        {/* Footer Institucional con accesos a términos */}
        <footer className="mt-10 mb-4 text-center text-xs text-slate-400 space-y-2 px-4">
          <div className="flex items-center justify-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setShowTermsModal(true)}
              className="font-bold text-purple-700 hover:text-purple-900 underline underline-offset-2 transition-colors cursor-pointer"
            >
              Términos y Condiciones
            </button>
            <span>•</span>
            <button
              type="button"
              onClick={() => setShowTermsModal(true)}
              className="font-bold text-purple-700 hover:text-purple-900 underline underline-offset-2 transition-colors cursor-pointer"
            >
              Reglamento Interno
            </button>
            <span>•</span>
            <button
              type="button"
              onClick={() => setShowTermsModal(true)}
              className="font-bold text-purple-700 hover:text-purple-900 underline underline-offset-2 transition-colors cursor-pointer"
            >
              Política de Privacidad
            </button>
          </div>
          <p className="text-[11px] text-slate-400">
            VULPIARE Acrobacia Aérea • Todos los derechos reservados
          </p>
        </footer>
      </main>

      {/* Barra de navegación inferior */}
      <BottomNav activeTab={activeTab} onSelectTab={handleSelectTab} />

      {/* Modal de Recuperatorio */}
      <MakeupClassModal
        isOpen={makeupModalOpen}
        onClose={() => setMakeupModalOpen(false)}
        student={{ ...student, attendances: localAttendances }}
        onSuccess={handleMakeupSuccess}
      />

      {/* Modal de Comprobante */}
      <ReceiptModal
        receiptUrl={viewingReceiptUrl}
        onClose={() => setViewingReceiptUrl(null)}
      />

      {/* Modal personalizado de Cancelación */}
      <CancelMakeupModal
        isOpen={Boolean(recordToCancel)}
        onClose={() => setRecordToCancel(null)}
        onConfirm={executeCancelMakeup}
        shiftName={formatShiftLabel(recordToCancel?.makeupShift || recordToCancel?.shift)}
        dateStr={recordToCancel?.date ? formatDateNice(recordToCancel.date) : undefined}
        isCancelling={isCancelling}
      />

      {/* Notificación Toast flotante personalizada */}
      {toast && (
        <ToastNotification
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}

{/* Modal Bloqueante de Aceptación Vinculante de Términos */}
      {!isTermsAccepted && (
        <TermsAndConditionsModal
          isOpen={true}
          onClose={() => {}}
          isBinding={true}
          onAccept={handleAcceptTerms}
          isSubmitting={isAcceptingTerms}
          studentName={`${currentStudent.firstName} ${currentStudent.lastName}`}
        />
      )}

      {/* Modal de Consulta Abierta de Términos */}
      {showTermsModal && (
        <TermsAndConditionsModal
          isOpen={showTermsModal}
          onClose={() => setShowTermsModal(false)}
          isBinding={false}
          acceptedAt={currentStudent.termsAcceptedAt}
          studentName={`${currentStudent.firstName} ${currentStudent.lastName}`}
        />
      )}

      {/* Modal Prominente de Permiso de Notificaciones al Ingresar */}
      {showNotificationPromptModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200"
        >
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-purple-100 text-center flex flex-col items-center gap-3 relative animate-in zoom-in-95 duration-200">
            {/* Botón cerrar X */}
            <button
              type="button"
              onClick={() => setShowNotificationPromptModal(false)}
              aria-label="Cerrar"
              className="absolute right-4 top-4 w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-400 hover:text-slate-700 flex items-center justify-center transition-all cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            {/* Icono de Campana Púrpura */}
            <div className="w-16 h-16 rounded-3xl bg-purple-50 border border-purple-200 text-purple-700 flex items-center justify-center shadow-inner mt-1">
              <span className="text-3xl">🔔</span>
            </div>

            {/* Textos explicativos */}
            <div className="space-y-1.5 px-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-purple-700 bg-purple-100/80 px-2.5 py-0.5 rounded-full border border-purple-200">
                Aviso Importante
              </span>
              <h3 className="text-lg font-black text-slate-900 leading-tight">
                Activá los avisos de tu cuota
              </h3>
              <p className="text-xs text-slate-600 font-medium leading-relaxed">
                Para que no se te pasen las fechas de pago y mantengas tu cuota al día, Vulpiare te avisará antes del vencimiento (días <strong>9 y 10</strong>) y enviará recordatorios los días <strong>15, 20 y 25</strong> si tu cuota aún está pendiente.
              </p>
            </div>

            <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 font-semibold w-full text-left flex items-start gap-2">
              <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>Recordá que hasta las 23:59 hs del día 10 pagás el precio base original; a partir del día 11 se aplica el 10% de recargo.</span>
            </div>

            {/* Acciones */}
            <div className="flex flex-col gap-2 w-full pt-1">
              <button
                type="button"
                onClick={async () => {
                  await handleRequestNotification();
                  setShowNotificationPromptModal(false);
                }}
                className="w-full py-3.5 px-4 rounded-2xl bg-purple-700 hover:bg-purple-800 text-white font-black text-xs sm:text-sm shadow-md shadow-purple-200 transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98"
              >
                <span>🔔 Permitir y Activar Notificaciones</span>
              </button>

              <button
                type="button"
                onClick={() => setShowNotificationPromptModal(false)}
                className="w-full py-2.5 px-4 rounded-2xl text-slate-500 hover:text-slate-800 font-bold text-xs transition-colors cursor-pointer"
              >
                Ahora no, recordarme más tarde
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
