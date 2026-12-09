import { ConfirmModal, ToastNotification } from '../Common/ConfirmModal';
import React, { useState, useEffect, useRef } from 'react';
import { CheckCircle2, XCircle, Clock, RefreshCw, UserCheck, Plus, Search, X, Calendar, UserPlus, AlertTriangle, ArrowLeft, Sparkles } from 'lucide-react';
import {
  getTodayAttendance,
  saveAttendance,
  getStudents,
  getPublicTeachers,
  getShiftAssistants,
  addShiftAssistant,
  removeShiftAssistant,
  getClassCancellations,
  createClassCancellation,
  rescheduleClassCancellation,
  restoreClassCancellation,
  TodayAttendanceResponse,
} from '../../services/api';
import { TodayStudentAttendance, AdminUser, Student, OFFICIAL_SHIFTS, ShiftAssistant, ClassCancellationAdmin } from '../../types';
import { getDefaultShiftForDate, isShiftMatchingDay } from '../../utils/shiftUtils';
import { studentAttendsShift, formatShiftLabel } from '../../utils/plans';
import { CancelClassModal, RescheduleClassModal, formatDateNiceAR } from './ClassCancellationModals';
import { ClassCancellationCard } from './ClassCancellationCard';

interface AttendanceViewProps {
  shift: string;
  user: AdminUser;
  onShiftChange?: (newShift: string) => void;
  onNavigateToPickups?: (options?: { date?: string; shift?: string; cancellationId?: string }) => void;
  initialRecoveryCancellationId?: string | null;
  onClearInitialRecovery?: () => void;
}

export const AttendanceView: React.FC<AttendanceViewProps> = ({
  shift,
  user,
  onShiftChange,
  onNavigateToPickups,
  initialRecoveryCancellationId,
  onClearInitialRecovery,
}) => {
  const isSuperAdmin = user.role === 'SUPER_ADMIN';
  // Configuración de fecha por defecto (YYYY-MM-DD)
  const getTodayISO = () => {
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const [selectedDate, setSelectedDate] = useState<string>(getTodayISO());
  const [data, setData] = useState<TodayAttendanceResponse | null>(null);
  const [assistants, setAssistants] = useState<ShiftAssistant[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Cancelaciones y Reprogramaciones
  const [activeCancellation, setActiveCancellation] = useState<ClassCancellationAdmin | null>(null);
  const [pendingReschedules, setPendingReschedules] = useState<ClassCancellationAdmin[]>([]);
  const [activeRecoveryId, setActiveRecoveryId] = useState<string | null>(initialRecoveryCancellationId || null);
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [rescheduleTarget, setRescheduleTarget] = useState<ClassCancellationAdmin | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<ClassCancellationAdmin | null>(null);
  const [submittingCancellation, setSubmittingCancellation] = useState(false);

  // Modal de Recuperatorio
  const [makeupModalOpen, setMakeupModalOpen] = useState(false);
  const [allStudents, setAllStudents] = useState<Student[]>([]);
  const [searchMakeup, setSearchMakeup] = useState('');
  const [loadingAllStudents, setLoadingAllStudents] = useState(false);

  // Modal de Profesora Acompañante
  const [assistantModalOpen, setAssistantModalOpen] = useState(false);
  const [teachersList, setTeachersList] = useState<AdminUser[]>([]);
  const [loadingTeachers, setLoadingTeachers] = useState(false);
  const [toast, setToast] = useState<{ message: string; type?: 'success' | 'error' | 'info' } | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PRESENT' | 'ABSENT' | 'PENDING'>('ALL');

  // Caché en memoria para cambio instantáneo de turnos (0ms de retraso percibido)
  const cacheRef = useRef<Map<string, { data: any; assistants: ShiftAssistant[] }>>(new Map());
  const requestCounterRef = useRef(0);

  // Al montar, si el turno actual no pertenece al día de la fecha seleccionada, auto-seleccionar el turno del día
  useEffect(() => {
    if (onShiftChange && !isShiftMatchingDay(shift, selectedDate)) {
      onShiftChange(getDefaultShiftForDate(selectedDate));
    }
  }, []);

  useEffect(() => {
    if (initialRecoveryCancellationId) {
      setActiveRecoveryId(initialRecoveryCancellationId);
      onClearInitialRecovery?.();
    }
  }, [initialRecoveryCancellationId]);

  const loadPendingReschedules = async () => {
    if (!isSuperAdmin) return;
    try {
      const list = await getClassCancellations({ status: 'PENDING_RESCHEDULE' });
      setPendingReschedules(Array.isArray(list) ? list : []);
    } catch {
      // Silencioso para no interferir con la vista principal
    }
  };

  useEffect(() => {
    loadPendingReschedules();
  }, [isSuperAdmin]);

  const handleDateChange = (newDate: string) => {
    setActiveRecoveryId(null);
    setSelectedDate(newDate);
    if (onShiftChange && !isShiftMatchingDay(shift, newDate)) {
      const autoShift = getDefaultShiftForDate(newDate);
      onShiftChange(autoShift);
    }
  };

  const fetchActiveCancellationDetail = async (targetDate: string, targetShift: string) => {
    try {
      const list = await getClassCancellations({ originalDate: targetDate, shift: targetShift });
      const active = Array.isArray(list) ? list.find((c) => c.status !== 'RESTORED') || null : null;
      setActiveCancellation(active);
    } catch {
      setActiveCancellation(null);
    }
  };

  const fetchAttendance = async (forceFresh = false) => {
    const currentRequestId = ++requestCounterRef.current;
    const cacheKey = activeRecoveryId ? `recovery__${activeRecoveryId}` : `${selectedDate}__${shift}`;

    const cached = cacheRef.current.get(cacheKey);
    if (cached && !forceFresh && !activeRecoveryId) {
      setData(cached.data);
      setAssistants(cached.assistants);
      setLoading(false);
      getTodayAttendance(shift, selectedDate).then((fresh) => {
        if (requestCounterRef.current === currentRequestId && fresh) {
          setData(fresh);
          const astList = fresh.assistants || cached.assistants || [];
          setAssistants(astList);
          cacheRef.current.set(cacheKey, { data: fresh, assistants: astList });
          if (fresh.cancellation) {
            fetchActiveCancellationDetail(selectedDate, shift);
          } else {
            setActiveCancellation(null);
          }
        }
      }).catch(() => {});
      return;
    }

    setData(null);
    setLoading(true);
    setError(null);
    try {
      const res = activeRecoveryId
        ? await getTodayAttendance(shift, selectedDate, activeRecoveryId)
        : await getTodayAttendance(shift, selectedDate);
      if (requestCounterRef.current !== currentRequestId) return;
      const astList = res.assistants || [];
      setData(res);
      setAssistants(astList);
      cacheRef.current.set(cacheKey, { data: res, assistants: astList });

      if (!activeRecoveryId && res.cancellation) {
        await fetchActiveCancellationDetail(selectedDate, shift);
      } else {
        setActiveCancellation(null);
      }
    } catch (err: any) {
      if (requestCounterRef.current === currentRequestId) {
        setError('Error al cargar la lista de asistencia.');
      }
    } finally {
      if (requestCounterRef.current === currentRequestId) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    fetchAttendance();
  }, [shift, selectedDate, activeRecoveryId]);

  const handleToggleAttendance = async (
    studentId: string,
    currentStatus: 'PRESENT' | 'ABSENT' | 'PENDING' | null,
    targetStatus: 'PRESENT' | 'ABSENT',
    isMakeup: boolean = false
  ) => {
    setSavingId(studentId);
    const prevData = data;
    // Actualización optimista inmediata
    if (data) {
      const studentExists = data.students.some((item) => item.student.id === studentId);
      let updatedStudents: TodayStudentAttendance[];
      if (studentExists) {
        updatedStudents = data.students.map((item) => {
          if (item.student.id === studentId) {
            return {
              ...item,
              status: targetStatus,
              isMakeup: isMakeup || item.isMakeup,
              makeupShift: isMakeup ? (item.makeupShift || shift) : item.makeupShift,
            };
          }
          return item;
        });
      } else {
        const foundStudent = allStudents.find((s) => s.id === studentId);
        if (foundStudent) {
          updatedStudents = [
            {
              student: foundStudent,
              attendanceId: null,
              status: targetStatus,
              isMakeup: true,
              makeupShift: shift,
              date: selectedDate,
              recordedBy: { fullName: user.fullName, dni: user.dni },
              pickups: [],
            },
            ...data.students,
          ];
        } else {
          updatedStudents = data.students;
        }
      }
      const updatedData = { ...data, students: updatedStudents };
      setData(updatedData);
      cacheRef.current.set(`${selectedDate}__${shift}`, { data: updatedData, assistants });
    }

    try {
      const effectiveDate = activeRecoveryId && data?.date ? data.date : selectedDate;
      const effectiveShift = activeRecoveryId && data?.shift ? data.shift : shift;
      await saveAttendance(
        studentId,
        targetStatus,
        user.id,
        effectiveDate,
        activeRecoveryId ? false : isMakeup,
        effectiveShift,
        effectiveShift,
        activeRecoveryId || undefined
      );
      // Sincronización en segundo plano sin parpadeos
      const fresh = activeRecoveryId
        ? await getTodayAttendance(effectiveShift, effectiveDate, activeRecoveryId)
        : await getTodayAttendance(shift, selectedDate);
      if (fresh) {
        setData(fresh);
        const key = activeRecoveryId ? `recovery__${activeRecoveryId}` : `${selectedDate}__${shift}`;
        cacheRef.current.set(key, { data: fresh, assistants: fresh.assistants || assistants });
      }
    } catch (err) {
      if (prevData) setData(prevData);
      setToast({ message: 'Error al guardar asistencia.', type: 'error' });
    } finally {
      setSavingId(null);
    }
  };

  const handleConfirmCancelClass = async (payload: {
    originalDate: string;
    originalShift: string;
    reason: string;
    mode: 'PENDING_RESCHEDULE' | 'RESCHEDULED' | 'NO_RECOVERY';
    rescheduledDate?: string;
    rescheduledStartTime?: string;
    rescheduledEndTime?: string;
    rescheduledNotes?: string;
    sendPush: boolean;
  }) => {
    setSubmittingCancellation(true);
    try {
      const created = await createClassCancellation(payload);
      setCancelModalOpen(false);
      setActiveCancellation(created);
      cacheRef.current.delete(`${selectedDate}__${shift}`);
      await Promise.all([fetchAttendance(true), loadPendingReschedules()]);
      const pushSummary = created.cancelPushStats
        ? ` Push enviado a ${created.cancelPushStats.studentsWithPush}/${created.cancelPushStats.totalStudents} familias.`
        : '';
      setToast({
        message: `Clase cancelada correctamente.${pushSummary}`,
        type: 'success',
      });
    } catch (err: any) {
      setToast({ message: err?.message || 'Error al cancelar la clase.', type: 'error' });
    } finally {
      setSubmittingCancellation(false);
    }
  };

  const handleConfirmReschedule = async (
    id: string,
    payload: {
      rescheduledDate: string;
      rescheduledStartTime: string;
      rescheduledEndTime?: string;
      rescheduledNotes?: string;
      sendPush: boolean;
    }
  ) => {
    setSubmittingCancellation(true);
    try {
      const updated = await rescheduleClassCancellation(id, payload);
      setRescheduleTarget(null);
      if (activeCancellation?.id === id) {
        setActiveCancellation(updated);
      }
      cacheRef.current.clear();
      await Promise.all([fetchAttendance(true), loadPendingReschedules()]);
      setToast({
        message: 'Clase reprogramada y notificación enviada a las familias.',
        type: 'success',
      });
    } catch (err: any) {
      setToast({ message: err?.message || 'Error al reprogramar la clase.', type: 'error' });
    } finally {
      setSubmittingCancellation(false);
    }
  };

  const handleConfirmRestore = async () => {
    if (!restoreTarget) return;
    setSubmittingCancellation(true);
    try {
      await restoreClassCancellation(restoreTarget.id, true);
      setRestoreTarget(null);
      setActiveCancellation(null);
      cacheRef.current.clear();
      await Promise.all([fetchAttendance(true), loadPendingReschedules()]);
      setToast({ message: 'Clase restaurada con normalidad.', type: 'success' });
    } catch (err: any) {
      setToast({ message: err?.message || 'Error al restaurar la clase.', type: 'error' });
    } finally {
      setSubmittingCancellation(false);
    }
  };

  const openMakeupModal = async () => {
    setMakeupModalOpen(true);
    setLoadingAllStudents(true);
    try {
      const list = await getStudents();
      setAllStudents(list);
    } catch (e) {
      setToast({ message: 'Error al obtener lista de alumnas para recuperatorio.', type: 'error' });
    } finally {
      setLoadingAllStudents(false);
    }
  };

  const handleSelectMakeupStudent = async (student: Student) => {
    setMakeupModalOpen(false);
    await handleToggleAttendance(student.id, null, 'PRESENT', true);
  };

  const openAssistantModal = async () => {
    setAssistantModalOpen(true);
    setLoadingTeachers(true);
    try {
      const teachers = await getPublicTeachers();
      setTeachersList(teachers);
    } catch (e) {
      setToast({ message: 'Error al cargar lista de profesoras.', type: 'error' });
    } finally {
      setLoadingTeachers(false);
    }
  };

  const handleSelectAssistantTeacher = async (teacher: AdminUser) => {
    setAssistantModalOpen(false);
    try {
      await addShiftAssistant(selectedDate, shift, teacher.id);
      const updatedAssistants = await getShiftAssistants(selectedDate, shift);
      setAssistants(updatedAssistants);
      if (data) {
        cacheRef.current.set(`${selectedDate}__${shift}`, { data, assistants: updatedAssistants });
      }
    } catch (e) {
      setToast({ message: 'Error al agregar profesora acompañante.', type: 'error' });
    }
  };

  const handleRemoveAssistantTeacher = async (assistantId: string) => {
    try {
      await removeShiftAssistant(assistantId);
      const updated = assistants.filter(a => a.id !== assistantId);
      setAssistants(updated);
      if (data) {
        cacheRef.current.set(`${selectedDate}__${shift}`, { data, assistants: updated });
      }
    } catch (e) {
      setToast({ message: 'Error al quitar profesora acompañante.', type: 'error' });
    }
  };

  const currentDayLabel = new Date(selectedDate + 'T12:00:00').toLocaleDateString('es-AR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  const presentCount = data?.students.filter((s) => s.status === 'PRESENT').length || 0;
  const absentCount = data?.students.filter((s) => s.status === 'ABSENT').length || 0;
  const pendingCount = data?.students.filter((s) => !s.status || s.status === 'PENDING').length || 0;

  const filteredStudents = data?.students.filter((s) => {
    if (statusFilter === 'PRESENT' && s.status !== 'PRESENT') return false;
    if (statusFilter === 'ABSENT' && s.status !== 'ABSENT') return false;
    if (statusFilter === 'PENDING' && s.status !== null && s.status !== 'PENDING') return false;

    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const fullName = `${s.student.firstName} ${s.student.lastName}`.toLowerCase();
      return fullName.includes(q) || s.student.dni.includes(q);
    }
    return true;
  }) || [];

  const makeupStudentsList = allStudents.filter(
    (s) =>
      !data?.students.some((item) => item.student.id === s.id) &&
      (s.status === 'ACTIVE' || !s.status) &&
      (s.firstName.toLowerCase().includes(searchMakeup.toLowerCase()) ||
        s.lastName.toLowerCase().includes(searchMakeup.toLowerCase()) ||
        s.dni.includes(searchMakeup))
  );

  return (
    <div className="space-y-4 sm:space-y-6 pb-28 md:pb-8">
      {/* Banner Encabezado Mobile-First */}
      <div className="bg-purple-900 border border-purple-800/80 rounded-3xl p-5 sm:p-6 text-white shadow-lg space-y-4 overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/20 text-white text-[11px] font-bold backdrop-blur-sm mb-2 capitalize">
              <Calendar className="w-3.5 h-3.5" />
              <span>{currentDayLabel}</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-black">Tomar Asistencia</h2>
            <p className="text-purple-100 text-xs sm:text-sm mt-0.5">
              Marcá las alumnas presentes, ausentes o agregá de recuperatorio.
            </p>
          </div>

          <button
            onClick={() => fetchAttendance(true)}
            className="self-start sm:self-center px-3.5 py-2 bg-white/15 hover:bg-white/25 active:scale-95 text-white rounded-2xl font-bold text-xs transition-all flex items-center gap-1.5 min-h-[38px]"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Actualizar</span>
          </button>
        </div>

        {/* CONTROLES MOBILE-FIRST (De arriba a abajo: Lupita -> Fecha -> Turno -> Filtrar) */}
        <div className="space-y-3 pt-2 border-t border-white/20">
          {/* Lupita de Búsqueda */}
          <div>
            <label className="block text-[10px] font-extrabold uppercase tracking-wider text-purple-200 mb-1">
              Buscar Alumna
            </label>
            <div className="relative">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por nombre de alumna o DNI..."
                className="w-full px-3.5 py-2.5 pl-10 pr-10 rounded-2xl bg-white text-slate-900 text-xs font-bold focus:outline-none shadow-sm min-h-[42px]"
              />
              <Search className="w-4 h-4 text-purple-600 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Limpiar búsqueda"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* Selección Fecha & Selección Turno */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className="block text-[10px] font-extrabold uppercase tracking-wider text-purple-200 mb-1">
                Fecha
              </label>
              <div className="relative w-full min-w-0 overflow-hidden rounded-2xl">
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => handleDateChange(e.target.value)}
                  className="w-full max-w-full min-w-0 box-border appearance-none px-3.5 py-2.5 pl-10 rounded-2xl bg-white text-slate-900 text-xs font-bold focus:outline-none shadow-sm min-h-[42px]"
                />
                <Calendar className="w-4 h-4 text-purple-600 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            <div className="min-w-0">
              <label className="block text-[10px] font-extrabold uppercase tracking-wider text-purple-200 mb-1">
                Turno
              </label>
              <select
                value={shift}
                onChange={(e) => {
                  setActiveRecoveryId(null);
                  if (onShiftChange) onShiftChange(e.target.value);
                }}
                className="w-full max-w-full min-w-0 px-3.5 py-2.5 rounded-2xl bg-white text-slate-900 text-xs font-bold focus:outline-none shadow-sm cursor-pointer min-h-[42px]"
              >
                {OFFICIAL_SHIFTS.map((sh) => (
                  <option key={sh} value={sh}>
                    {formatShiftLabel(sh)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Parte de Filtrar (Filtros por Estado) */}
          <div className="pt-1">
            <label className="block text-[10px] font-extrabold uppercase tracking-wider text-purple-200 mb-1.5">
              Filtrar por Estado
            </label>
            <div className="grid grid-cols-3 gap-2 sm:gap-3">
              <button
                onClick={() => setStatusFilter(statusFilter === 'PRESENT' ? 'ALL' : 'PRESENT')}
                className={`rounded-2xl p-2 text-center transition-all cursor-pointer border ${
                  statusFilter === 'PRESENT'
                    ? 'bg-emerald-500 text-white border-white shadow-lg font-bold'
                    : 'bg-white/15 backdrop-blur-md text-white border-white/10 hover:bg-white/25'
                }`}
              >
                <p className="text-lg sm:text-xl font-black">{presentCount}</p>
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-200">Presentes</p>
              </button>

              <button
                onClick={() => setStatusFilter(statusFilter === 'ABSENT' ? 'ALL' : 'ABSENT')}
                className={`rounded-2xl p-2 text-center transition-all cursor-pointer border ${
                  statusFilter === 'ABSENT'
                    ? 'bg-rose-500 text-white border-white shadow-lg font-bold'
                    : 'bg-white/15 backdrop-blur-md text-white border-white/10 hover:bg-white/25'
                }`}
              >
                <p className="text-lg sm:text-xl font-black">{absentCount}</p>
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-rose-200">Ausentes</p>
              </button>

              <button
                onClick={() => setStatusFilter(statusFilter === 'PENDING' ? 'ALL' : 'PENDING')}
                className={`rounded-2xl p-2 text-center transition-all cursor-pointer border ${
                  statusFilter === 'PENDING'
                    ? 'bg-amber-500 text-white border-white shadow-lg font-bold'
                    : 'bg-white/15 backdrop-blur-md text-white border-white/10 hover:bg-white/25'
                }`}
              >
                <p className="text-lg sm:text-xl font-black">{pendingCount}</p>
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-amber-200">Pendientes</p>
              </button>
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
          {error}
        </div>
      )}

      {/* Aviso rápido para Super Admin si hay clases canceladas pendientes de reprogramar */}
      {isSuperAdmin && pendingReschedules.length > 0 && !activeRecoveryId && (
        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-2xs">
          <div className="flex items-center gap-2 text-xs font-extrabold text-amber-950">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              Tenés {pendingReschedules.length}{' '}
              {pendingReschedules.length === 1 ? 'clase cancelada pendiente' : 'clases canceladas pendientes'} de reprogramar.
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {pendingReschedules.slice(0, 2).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setRescheduleTarget(item)}
                className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-black transition-all"
              >
                Reprogramar {formatDateNiceAR(item.originalDate)}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Banner de clases reprogramadas para dictarse en la fecha seleccionada */}
      {!activeRecoveryId && data?.recoveryCancellations && data.recoveryCancellations.length > 0 && (
        <div className="space-y-2">
          {data.recoveryCancellations.map((rec) => (
            <div
              key={rec.id}
              className="p-4 rounded-3xl bg-purple-50 border border-purple-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs"
            >
              <div className="space-y-0.5">
                <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-purple-700 text-white">
                  <Sparkles className="w-3 h-3" />
                  Clase de recuperación programada hoy
                </span>
                <p className="text-sm font-black text-purple-950">
                  {formatShiftLabel(rec.originalShift)} · {rec.rescheduledStartTime}
                  {rec.rescheduledEndTime ? ` a ${rec.rescheduledEndTime} hs.` : ' hs.'}
                </p>
                <p className="text-xs font-semibold text-purple-800">
                  Recupera la clase cancelada del {formatDateNiceAR(rec.originalDate)} ({rec.reason})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveRecoveryId(rec.id)}
                className="self-start sm:self-center px-4 py-2.5 rounded-2xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-black shadow-sm transition-all"
              >
                Abrir asistencia de recuperación
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Banner cuando estamos tomando asistencia de una clase reprogramada */}
      {activeRecoveryId && data?.activeRecoveryCancellation && (
        <div className="p-4 rounded-3xl bg-purple-900 text-white border border-purple-700 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/15 text-[10px] font-black uppercase tracking-wider">
              <Sparkles className="w-3 h-3" />
              Modo Asistencia de Recuperación Grupal
            </span>
            <h3 className="text-base font-black">
              {formatDateNiceAR(data.activeRecoveryCancellation.rescheduledDate)} ·{' '}
              {data.activeRecoveryCancellation.rescheduledStartTime}
              {data.activeRecoveryCancellation.rescheduledEndTime
                ? ` a ${data.activeRecoveryCancellation.rescheduledEndTime} hs`
                : ' hs'}
            </h3>
            <p className="text-xs text-purple-200 font-semibold">
              Recupera: {formatDateNiceAR(data.activeRecoveryCancellation.originalDate)} · {formatShiftLabel(data.activeRecoveryCancellation.originalShift)}
              {!data.pickupEnabled && ' · Sin registro de retiros (solo turno 16:45 a 18 hs.)'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveRecoveryId(null)}
            className="self-start sm:self-center px-3.5 py-2 rounded-2xl bg-white/15 hover:bg-white/25 text-white text-xs font-extrabold flex items-center gap-1.5"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Volver a asistencia normal</span>
          </button>
        </div>
      )}

      {/* Acciones Superiores */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2">
          <h3 className="font-extrabold text-slate-800 text-sm sm:text-base">
            Alumnas ({filteredStudents.length} / {data?.students.length || 0})
          </h3>
          {statusFilter !== 'ALL' && (
            <button
              onClick={() => setStatusFilter('ALL')}
              className="text-[11px] font-extrabold text-purple-700 hover:underline bg-purple-50 px-2 py-0.5 rounded-lg"
            >
              Ver Todas
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Botón Cancelar Clase (EXCLUSIVO SUPER_ADMIN) */}
          {isSuperAdmin && !activeCancellation && !activeRecoveryId && (
            <button
              type="button"
              onClick={() => setCancelModalOpen(true)}
              className="px-3 py-2 bg-rose-50 hover:bg-rose-100 active:scale-95 text-rose-800 rounded-2xl text-xs font-extrabold transition-all flex items-center gap-1.5 min-h-[38px] border border-rose-200 shadow-xs"
            >
              <AlertTriangle className="w-4 h-4 text-rose-600" />
              <span>Cancelar clase</span>
            </button>
          )}

          {/* Botón Profesora Acompañante */}
          {!activeCancellation && (
            <button
              onClick={openAssistantModal}
              className="px-3 py-2 bg-pink-100 hover:bg-pink-200 active:scale-95 text-pink-900 rounded-2xl text-xs font-extrabold transition-all flex items-center gap-1.5 min-h-[38px] border border-pink-200 shadow-xs"
            >
              <UserPlus className="w-4 h-4 text-pink-700" />
              <span>Profesora Acompañante</span>
            </button>
          )}

          {/* Botón Alumna de Recuperatorio */}
          {!activeCancellation && !activeRecoveryId && (
            <button
              onClick={openMakeupModal}
              className="px-3 py-2 bg-purple-100 hover:bg-purple-200 active:scale-95 text-purple-900 rounded-2xl text-xs font-extrabold transition-all flex items-center gap-1.5 min-h-[38px] border border-purple-200"
            >
              <Plus className="w-4 h-4 text-purple-700" />
              <span>Alumna Recuperatorio</span>
            </button>
          )}

          {/* Retiros: en clase normal igual que siempre; en recuperación SOLO si el turno es 16:45 a 18 */}
          {!activeCancellation && presentCount > 0 && onNavigateToPickups && (!activeRecoveryId || data?.pickupEnabled) && (
            <button
              onClick={() =>
                onNavigateToPickups(
                  activeRecoveryId && data
                    ? { date: data.date, shift: data.shift, cancellationId: activeRecoveryId }
                    : undefined
                )
              }
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white rounded-2xl text-xs font-bold shadow-md shadow-emerald-200 transition-all flex items-center gap-1.5 min-h-[38px]"
            >
              <UserCheck className="w-4 h-4" />
              <span>Retiros ({presentCount})</span>
            </button>
          )}
        </div>
      </div>

      {/* Tarjeta de Clase Cancelada (reemplaza la lista de marcado si el turno/fecha fue cancelado) */}
      {!activeRecoveryId && activeCancellation && (
        <ClassCancellationCard
          cancellation={activeCancellation}
          isSuperAdmin={isSuperAdmin}
          onReschedule={(c) => setRescheduleTarget(c)}
          onRestore={(c) => setRestoreTarget(c)}
          onOpenRecoveryAttendance={(c) => setActiveRecoveryId(c.id)}
          onOpenRecoveryPickups={(c) =>
            onNavigateToPickups?.({
              date: c.rescheduledDate || undefined,
              shift: c.originalShift,
              cancellationId: c.id,
            })
          }
          onCopiedWhatsApp={() =>
            setToast({ message: 'Aviso copiado para pegar en WhatsApp.', type: 'success' })
          }
        />
      )}

      {/* Lista de Profesoras Acompañantes / Ayudantes Registradas */}
      {assistants.length > 0 && (
        <div className="bg-purple-50 border border-purple-200 p-3.5 rounded-2xl flex flex-wrap items-center gap-2 shadow-xs">
          <span className="text-xs font-extrabold text-pink-900 flex items-center gap-1">
            👩‍🏫 Profesoras Acompañantes en esta clase:
          </span>
          {assistants.map((ast) => (
            <span
              key={ast.id}
              className="inline-flex items-center gap-1.5 bg-white px-3 py-1 rounded-xl text-xs font-bold text-slate-800 border border-pink-200 shadow-2xs"
            >
              <span>{ast.teacher.fullName}</span>
              <button
                onClick={() => handleRemoveAssistantTeacher(ast.id)}
                className="p-0.5 text-slate-400 hover:text-rose-600 transition-colors rounded-full"
                title="Quitar profesora acompañante"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Lista de Alumnas */}
      {!activeRecoveryId && activeCancellation ? null : loading && !data ? (
        <div className="flex flex-col items-center justify-center min-h-[200px] text-slate-500">
          <RefreshCw className="w-8 h-8 animate-spin text-purple-600 mb-2" />
          <p className="font-semibold text-xs sm:text-sm">Cargando asistencia ({shift})...</p>
        </div>
      ) : data?.students.length === 0 ? (
        <div className="bg-white rounded-3xl p-8 sm:p-12 text-center border border-slate-200 shadow-xs">
          <p className="text-slate-600 font-bold text-sm">
            No hay alumnas registradas en este turno para la fecha seleccionada.
          </p>
        </div>
      ) : filteredStudents.length === 0 ? (
        <div className="bg-white rounded-3xl p-8 text-center border border-slate-200 shadow-xs">
          <p className="text-slate-500 font-bold text-xs sm:text-sm">
            No hay alumnas en esta categoría ({statusFilter === 'PRESENT' ? 'Presentes' : statusFilter === 'ABSENT' ? 'Ausentes' : 'Pendientes'}).
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {filteredStudents.map((item) => {
            const { student, status, isMakeup, makeupShift, rsvpResponse } = item;
            const isActuallyMakeup = activeRecoveryId
              ? false
              : Boolean(isMakeup) || (Boolean(student) && !studentAttendsShift(student, shift, selectedDate));
            const isSaving = savingId === student.id;

            return (
              <div
                key={student.id}
                className={`bg-white rounded-3xl p-4 sm:p-5 border shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-all ${
                  status === 'PENDING' ? 'border-amber-300 bg-amber-50/20 ring-1 ring-amber-300' : isActuallyMakeup ? 'border-purple-300 bg-purple-50/30' : 'border-slate-200'
                }`}
              >
                {/* Info Alumna */}
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-purple-100 text-purple-900 flex items-center justify-center font-black text-lg shadow-xs flex-shrink-0">
                    {student.firstName[0]}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="font-black text-slate-900 text-base leading-tight">
                        {student.firstName} {student.lastName}
                      </h4>
                      {isActuallyMakeup && (
                        <span className="bg-purple-600 text-white text-[10px] font-black px-2 py-0.5 rounded-full uppercase tracking-wider">
                          Recuperatorio
                        </span>
                      )}
                      {status === 'PENDING' && (
                        <span className="bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-black px-2 py-0.5 rounded-full uppercase tracking-wider">
                          🟡 Recuperatorio Pendiente
                        </span>
                      )}
                      {activeRecoveryId && rsvpResponse === 'YES' && (
                        <span className="bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] font-black px-2 py-0.5 rounded-full">
                          ✓ Confirmó asistencia
                        </span>
                      )}
                      {activeRecoveryId && rsvpResponse === 'NO' && (
                        <span className="bg-rose-100 text-rose-800 border border-rose-200 text-[10px] font-black px-2 py-0.5 rounded-full">
                          ✕ Avisó que no viene
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 font-medium">
                      DNI: <span className="font-mono text-slate-700 font-bold">{student.dni}</span>
                    </p>
                    {isActuallyMakeup && (
                      <p className="text-xs text-purple-800 font-extrabold mt-1 bg-purple-100/80 px-2.5 py-1 rounded-xl border border-purple-200">
                        🔄 La alumna recupera una clase en el turno: <span className="underline">{formatShiftLabel(makeupShift || shift)}</span> (Turno habitual: {formatShiftLabel(student.shift)})
                        {status === 'PENDING' && ' • ⏳ Marcá si asistió o faltó'}
                      </p>
                    )}
                    {student.notes && (
                      <p className="text-[11px] text-amber-800 bg-amber-50 px-2 py-0.5 rounded-md inline-block font-semibold mt-1">
                        ⚠️ {student.notes}
                      </p>
                    )}
                    {item.pickups && item.pickups.length > 0 && (
                      <div className="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-purple-100/90 text-purple-900 text-xs font-black border border-purple-200">
                        <UserCheck className="w-3.5 h-3.5 text-purple-700 shrink-0" />
                        <span>
                          Retirada por: <strong>{item.pickups[0].authorizedPerson?.fullName || item.pickups[0].notes || 'Adulto autorizado'}</strong>
                          {item.pickups[0].authorizedPerson?.relationship ? ` (${item.pickups[0].authorizedPerson.relationship})` : ''}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Botones de Marcación */}
                <div className="grid grid-cols-2 gap-2 w-full sm:w-auto">
                  <button
                    onClick={() => handleToggleAttendance(student.id, status, 'PRESENT', isActuallyMakeup)}
                    disabled={isSaving}
                    className={`py-3 px-4 rounded-2xl font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-all min-h-[48px] active:scale-95 ${
                      status === 'PRESENT'
                        ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-200 ring-2 ring-emerald-600 ring-offset-2'
                        : 'bg-slate-100 text-slate-700 hover:bg-emerald-50 hover:text-emerald-800'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Presente</span>
                  </button>

                  <button
                    onClick={() => handleToggleAttendance(student.id, status, 'ABSENT', isActuallyMakeup)}
                    disabled={isSaving}
                    className={`py-3 px-4 rounded-2xl font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-all min-h-[48px] active:scale-95 ${
                      status === 'ABSENT'
                        ? 'bg-rose-600 text-white shadow-lg shadow-rose-200 ring-2 ring-rose-600 ring-offset-2'
                        : 'bg-slate-100 text-slate-700 hover:bg-rose-50 hover:text-rose-800'
                    }`}
                  >
                    <XCircle className="w-4 h-4" />
                    <span>Ausente</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Agregar Alumna de Recuperatorio */}
      {makeupModalOpen && (
        <div
          className="fixed inset-x-0 bottom-0 top-16 md:top-[112px] z-40 bg-slate-900/40 backdrop-blur-sm flex items-start justify-center p-3 sm:p-6 overflow-y-auto pb-24 md:pb-8"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMakeupModalOpen(false);
          }}
        >
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-100 w-full max-w-lg my-3 sm:my-6 p-6 relative animate-fadeIn">
            <button
              onClick={() => setMakeupModalOpen(false)}
              className="absolute top-5 right-5 p-2 rounded-2xl text-slate-400 hover:text-slate-600 hover:bg-slate-100"
            >
              <X className="w-5 h-5" />
            </button>

            <h3 className="text-lg font-black text-slate-900 mb-1">
              Agregar Alumna de Recuperatorio
            </h3>
            <p className="text-xs text-slate-500 font-medium mb-4">
              Buscá una alumna de otro turno para agregarla a la asistencia de hoy en {formatShiftLabel(shift)}.
            </p>

            {/* Buscador */}
            <div className="relative mb-4">
              <input
                type="text"
                value={searchMakeup}
                onChange={(e) => setSearchMakeup(e.target.value)}
                placeholder="Buscar alumna por nombre o DNI..."
                className="w-full px-4 py-3 pl-10 pr-10 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-purple-600"
                autoFocus
              />
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              {searchMakeup && (
                <button
                  type="button"
                  onClick={() => setSearchMakeup('')}
                  aria-label="Limpiar búsqueda"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {loadingAllStudents ? (
              <p className="text-center py-6 text-xs text-slate-500 font-bold">Cargando alumnas...</p>
            ) : (
              <div className="max-h-[300px] overflow-y-auto divide-y divide-slate-100 rounded-2xl border border-slate-100">
                {makeupStudentsList.length === 0 ? (
                  <p className="p-4 text-center text-xs text-slate-400 font-semibold">
                    No se encontraron alumnas de otros turnos.
                  </p>
                ) : (
                  makeupStudentsList.map((st) => (
                    <div
                      key={st.id}
                      className="p-3.5 flex items-center justify-between hover:bg-purple-50/50 transition-colors"
                    >
                      <div>
                        <p className="font-extrabold text-slate-900 text-xs">
                          {st.firstName} {st.lastName}
                        </p>
                        <p className="text-[11px] text-slate-400 font-medium">
                          DNI: {st.dni} | Turno habitual: <span className="font-bold text-slate-600">{formatShiftLabel(st.shift)}</span>
                        </p>
                      </div>

                      <button
                        onClick={() => handleSelectMakeupStudent(st)}
                        className="px-3 py-1.5 bg-purple-600 hover:bg-purple-700 active:scale-95 text-white font-extrabold text-xs rounded-xl shadow-xs transition-all flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Sumar</span>
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal Agregar Profesora Acompañante */}
      {assistantModalOpen && (
        <div
          className="fixed inset-x-0 bottom-0 top-16 md:top-[112px] z-40 bg-slate-900/40 backdrop-blur-sm flex items-start justify-center p-3 sm:p-6 overflow-y-auto pb-24 md:pb-8"
          onClick={(e) => {
            if (e.target === e.currentTarget) setAssistantModalOpen(false);
          }}
        >
          <div className="bg-white rounded-3xl shadow-2xl border border-slate-100 w-full max-w-lg my-3 sm:my-6 p-6 relative animate-fadeIn">
            <button
              onClick={() => setAssistantModalOpen(false)}
              className="absolute top-5 right-5 p-2 rounded-2xl text-slate-400 hover:text-slate-600 hover:bg-slate-100"
            >
              <X className="w-5 h-5" />
            </button>

            <h3 className="text-lg font-black text-slate-900 mb-1 flex items-center gap-2">
              <UserPlus className="w-5 h-5 text-pink-600" />
              <span>Agregar Profesora Acompañante / Ayudante</span>
            </h3>
            <p className="text-xs text-slate-500 font-medium mb-4">
              Seleccioná una profesora para registrar que acompañó o ayudó en esta clase ({formatShiftLabel(shift)}).
            </p>

            {loadingTeachers ? (
              <p className="text-center py-6 text-xs text-slate-500 font-bold">Cargando profesoras...</p>
            ) : (
              <div className="max-h-[300px] overflow-y-auto divide-y divide-slate-100 rounded-2xl border border-slate-100">
                {teachersList.length === 0 ? (
                  <p className="p-4 text-center text-xs text-slate-400 font-semibold">
                    No hay profesoras registradas.
                  </p>
                ) : (
                  teachersList.map((tc) => {
                    const isAlreadyAdded = assistants.some(a => a.teacherId === tc.id);
                    return (
                      <div
                        key={tc.id}
                        className="p-3.5 flex items-center justify-between hover:bg-pink-50/50 transition-colors"
                      >
                        <div>
                          <p className="font-extrabold text-slate-900 text-xs">
                            {tc.fullName}
                          </p>
                          <p className="text-[11px] text-slate-400 font-medium">
                            DNI: {tc.dni} {tc.role === 'SUPER_ADMIN' ? ' (Super Admin)' : ''}
                          </p>
                        </div>

                        {isAlreadyAdded ? (
                          <span className="text-[11px] font-bold text-emerald-600 bg-emerald-50 px-2.5 py-1 rounded-xl">
                            Agregada
                          </span>
                        ) : (
                          <button
                            onClick={() => handleSelectAssistantTeacher(tc)}
                            className="px-3 py-1.5 bg-pink-600 hover:bg-pink-700 active:scale-95 text-white font-extrabold text-xs rounded-xl shadow-xs transition-all flex items-center gap-1"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Asignar</span>
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </div>
      )}
      {/* Modales de Cancelación, Reprogramación y Restauración */}
      <CancelClassModal
        open={cancelModalOpen}
        date={selectedDate}
        shift={shift}
        affectedStudentsCount={data?.students.length || 0}
        alreadyMarkedCount={presentCount + absentCount}
        isSubmitting={submittingCancellation}
        onClose={() => setCancelModalOpen(false)}
        onConfirm={handleConfirmCancelClass}
      />

      <RescheduleClassModal
        open={Boolean(rescheduleTarget)}
        cancellation={rescheduleTarget}
        isSubmitting={submittingCancellation}
        onClose={() => setRescheduleTarget(null)}
        onConfirm={handleConfirmReschedule}
      />

      <ConfirmModal
        isOpen={Boolean(restoreTarget)}
        title="¿Restaurar esta clase?"
        message={
          restoreTarget
            ? `Se reactivará la clase del ${formatDateNiceAR(restoreTarget.originalDate)} (${formatShiftLabel(restoreTarget.originalShift)}) y se notificará por Push a las familias que la clase se dicta con normalidad.`
            : ''
        }
        confirmText="Sí, restaurar clase"
        cancelText="Volver"
        isLoading={submittingCancellation}
        onConfirm={handleConfirmRestore}
        onClose={() => setRestoreTarget(null)}
      />

      {/* Toast Notificación */}
      {toast && (
        <ToastNotification
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}
    </div>
  );
};
