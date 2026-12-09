import { ConfirmModal, ToastNotification } from '../Common/ConfirmModal';
import React, { useState, useEffect } from 'react';
import { History, Calendar, CheckCircle2, XCircle, ShieldCheck, Search, RefreshCw, Clock, Layers, UserCheck, X, AlertTriangle } from 'lucide-react';
import {
  getAttendanceHistory,
  getShiftAssistants,
  getClassCancellations,
  rescheduleClassCancellation,
  restoreClassCancellation,
} from '../../services/api';
import { AttendanceRecord, OFFICIAL_SHIFTS, ShiftAssistant, AdminUser, ClassCancellationAdmin } from '../../types';
import { formatShiftLabel } from '../../utils/plans';
import { ClassCancellationCard } from './ClassCancellationCard';
import { RescheduleClassModal, formatDateNiceAR } from './ClassCancellationModals';

interface HistoryViewProps {
  shift: string;
  user?: AdminUser;
  onShiftChange?: (newShift: string) => void;
  onOpenRecoveryAttendance?: (cancellationId: string) => void;
  onOpenRecoveryPickups?: (options: { date?: string; shift?: string; cancellationId?: string }) => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  shift: initialShift,
  user,
  onShiftChange,
  onOpenRecoveryAttendance,
  onOpenRecoveryPickups,
}) => {
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  // Fecha actual en formato YYYY-MM-DD
  const getTodayISO = () => {
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [assistants, setAssistants] = useState<ShiftAssistant[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedDate, setSelectedDate] = useState<string>(getTodayISO());
  const [selectedShift, setSelectedShift] = useState<string>(initialShift || 'ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PRESENT' | 'ABSENT'>('ALL');
  const [toast, setToast] = useState<{ message: string; type?: 'success' | 'error' | 'info' } | null>(null);
  const [historyMode, setHistoryMode] = useState<'ATTENDANCE' | 'CANCELLATIONS'>('ATTENDANCE');
  const [cancellations, setCancellations] = useState<ClassCancellationAdmin[]>([]);
  const [loadingCancellations, setLoadingCancellations] = useState(false);
  const [cancellationFilter, setCancellationFilter] = useState<string>('ALL');
  const [rescheduleTarget, setRescheduleTarget] = useState<ClassCancellationAdmin | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<ClassCancellationAdmin | null>(null);
  const [submittingCancelAction, setSubmittingCancelAction] = useState(false);

  const fetchCancellationsData = async () => {
    setLoadingCancellations(true);
    try {
      const list = await getClassCancellations({
        status: cancellationFilter === 'ALL' ? undefined : cancellationFilter,
        includeRestored: cancellationFilter === 'RESTORED',
      });
      setCancellations(Array.isArray(list) ? list : []);
    } catch {
      setCancellations([]);
    } finally {
      setLoadingCancellations(false);
    }
  };

  useEffect(() => {
    if (historyMode === 'CANCELLATIONS') {
      fetchCancellationsData();
    }
  }, [historyMode, cancellationFilter]);

  const fetchHistoryData = async () => {
    setLoading(true);
    try {
      const data = await getAttendanceHistory(
        selectedDate || undefined,
        selectedShift === 'ALL' ? undefined : selectedShift
      );
      setRecords(data);

      const astData = await getShiftAssistants(
        selectedDate || undefined,
        selectedShift === 'ALL' ? undefined : selectedShift
      );
      setAssistants(astData);
    } catch (err) {
      setToast({ message: 'Error al consultar historial.', type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHistoryData();
  }, [selectedShift, selectedDate]);

  const handleShiftSelect = (newShift: string) => {
    setSelectedShift(newShift);
    if (onShiftChange && newShift !== 'ALL') {
      onShiftChange(newShift);
    }
  };

  // 1. Filtrado General (búsqueda y estado)
  const filteredRecords = records.filter((r) => {
    if (!r.student) return false;

    if (statusFilter === 'PRESENT' && r.status !== 'PRESENT') return false;
    if (statusFilter === 'ABSENT' && r.status !== 'ABSENT') return false;

    const q = search.trim().toLowerCase();
    if (!q) return true;

    const fullName = `${r.student.firstName} ${r.student.lastName}`.toLowerCase();
    const dni = r.student.dni;
    return fullName.includes(q) || dni.includes(q);
  });

  const presentCount = filteredRecords.filter((r) => r.status === 'PRESENT').length;
  const absentCount = filteredRecords.filter((r) => r.status === 'ABSENT').length;

  // 2. Agrupación por Turno (Divs / Secciones para cada turno)
  const groupedByShift: Record<string, AttendanceRecord[]> = {};

  filteredRecords.forEach((rec) => {
    const recordShift = rec.isMakeup && rec.makeupShift ? rec.makeupShift : (rec.student?.shift || 'Sin Turno Asignado');
    if (!groupedByShift[recordShift]) {
      groupedByShift[recordShift] = [];
    }
    groupedByShift[recordShift].push(rec);
  });

  // Ordenar alumnas alfabéticamente dentro de cada turno por Apellido y Nombre
  Object.keys(groupedByShift).forEach((shiftKey) => {
    groupedByShift[shiftKey].sort((a, b) => {
      const nameA = `${a.student?.lastName || ''} ${a.student?.firstName || ''}`.toLowerCase();
      const nameB = `${b.student?.lastName || ''} ${b.student?.firstName || ''}`.toLowerCase();
      return nameA.localeCompare(nameB, 'es');
    });
  });

  // Ordenar la lista de turnos (respetando OFFICIAL_SHIFTS primero)
  const sortedShiftKeys = Object.keys(groupedByShift).sort((a, b) => {
    const indexA = OFFICIAL_SHIFTS.indexOf(a);
    const indexB = OFFICIAL_SHIFTS.indexOf(b);
    if (indexA !== -1 && indexB !== -1) return indexA - indexB;
    if (indexA !== -1) return -1;
    if (indexB !== -1) return 1;
    return a.localeCompare(b, 'es');
  });

  return (
    <div className="space-y-4 sm:space-y-6 pb-28 md:pb-8">
      {/* Header Superior */}
      <div className="bg-purple-900 border border-purple-800/80 rounded-3xl p-5 sm:p-6 text-white shadow-lg space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 text-slate-200 text-[11px] font-bold backdrop-blur-sm mb-2">
              <History className="w-3.5 h-3.5 text-purple-300" />
              <span>Registro Histórico VULPIARE</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-black">Historial de Clases y Retiros</h2>
            <p className="text-purple-100 text-xs sm:text-sm mt-0.5">
              Consulta asistencias y retiros agrupados por turno en orden alfabético.
            </p>
          </div>

          <button
            onClick={() => (historyMode === 'CANCELLATIONS' ? fetchCancellationsData() : fetchHistoryData())}
            className="self-start sm:self-center px-3.5 py-2 bg-white/10 hover:bg-white/20 active:scale-95 text-white rounded-2xl font-bold text-xs transition-all flex items-center gap-1.5 min-h-[38px]"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Actualizar</span>
          </button>
        </div>

        {/* Pestañas de Historial */}
        <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/15">
          <button
            type="button"
            onClick={() => setHistoryMode('ATTENDANCE')}
            className={`px-3 py-2 rounded-2xl text-xs font-extrabold transition-all flex items-center justify-center gap-1.5 ${
              historyMode === 'ATTENDANCE'
                ? 'bg-white text-purple-900 shadow-sm'
                : 'bg-white/10 text-purple-100 hover:bg-white/20'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Asistencias y Retiros</span>
          </button>
          <button
            type="button"
            onClick={() => setHistoryMode('CANCELLATIONS')}
            className={`px-3 py-2 rounded-2xl text-xs font-extrabold transition-all flex items-center justify-center gap-1.5 ${
              historyMode === 'CANCELLATIONS'
                ? 'bg-white text-purple-900 shadow-sm'
                : 'bg-white/10 text-purple-100 hover:bg-white/20'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>Clases Canceladas</span>
          </button>
        </div>
      </div>

      {historyMode === 'CANCELLATIONS' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-1.5 bg-white p-3 rounded-3xl border border-slate-200 shadow-xs">
            {[
              { id: 'ALL', label: 'Activas / Todas' },
              { id: 'PENDING_RESCHEDULE', label: '⏳ Pendientes' },
              { id: 'RESCHEDULED', label: '📅 Reprogramadas' },
              { id: 'COMPLETED', label: '✅ Completadas' },
              { id: 'NO_RECOVERY', label: '🚫 Sin recuperación' },
              { id: 'RESTORED', label: '↩️ Restauradas' },
            ].map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setCancellationFilter(chip.id)}
                className={`px-3 py-1.5 rounded-2xl text-xs font-extrabold transition-all ${
                  cancellationFilter === chip.id
                    ? 'bg-purple-700 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-purple-50 hover:text-purple-800'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          {loadingCancellations ? (
            <div className="flex flex-col items-center justify-center min-h-[180px] text-slate-500">
              <RefreshCw className="w-7 h-7 animate-spin text-purple-600 mb-2" />
              <p className="text-xs font-semibold">Cargando historial de clases canceladas...</p>
            </div>
          ) : cancellations.length === 0 ? (
            <div className="bg-white rounded-3xl p-8 text-center border border-slate-200 shadow-xs">
              <p className="text-sm font-bold text-slate-600">
                No hay clases canceladas registradas en esta categoría.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {cancellations.map((c) => (
                <ClassCancellationCard
                  key={c.id}
                  cancellation={c}
                  isSuperAdmin={Boolean(isSuperAdmin)}
                  onReschedule={(item) => setRescheduleTarget(item)}
                  onRestore={(item) => setRestoreTarget(item)}
                  onOpenRecoveryAttendance={
                    onOpenRecoveryAttendance ? (item) => onOpenRecoveryAttendance(item.id) : undefined
                  }
                  onOpenRecoveryPickups={
                    onOpenRecoveryPickups
                      ? (item) =>
                          onOpenRecoveryPickups({
                            date: item.rescheduledDate || undefined,
                            shift: item.originalShift,
                            cancellationId: item.id,
                          })
                      : undefined
                  }
                  onCopiedWhatsApp={() =>
                    setToast({ message: 'Aviso copiado para pegar en WhatsApp.', type: 'success' })
                  }
                />
              ))}
            </div>
          )}
        </div>
      ) : (
        <>

      {/* DISPOSICIÓN MOBILE PRIMARIA (De arriba a abajo estricto) */}
      <div className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-200 shadow-sm space-y-3 overflow-hidden">
        {/* Lupita de Búsqueda */}
        <div className="min-w-0">
          <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-400 mb-1">
            Buscar Alumna
          </label>
          <div className="relative">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nombre de alumna o DNI..."
              className="w-full px-3.5 py-2.5 pl-10 pr-10 rounded-2xl bg-slate-50 border border-slate-200 text-slate-900 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-indigo-600 min-h-[44px]"
            />
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Limpiar búsqueda"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Selección Fecha */}
        <div className="min-w-0">
          <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-400 mb-1">
            Fecha
          </label>
          <div className="relative w-full min-w-0 overflow-hidden rounded-2xl">
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="w-full max-w-full min-w-0 box-border appearance-none px-3.5 py-2.5 pl-10 rounded-2xl bg-slate-50 border border-slate-200 text-slate-900 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-indigo-600 min-h-[44px]"
            />
            <Calendar className="w-4 h-4 text-indigo-600 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        </div>

        {/* Selección Turno */}
        <div className="min-w-0">
          <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-400 mb-1">
            Turno
          </label>
          <div className="relative min-w-0">
            <select
              value={selectedShift}
              onChange={(e) => handleShiftSelect(e.target.value)}
              className="w-full max-w-full min-w-0 px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-slate-900 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-indigo-600 cursor-pointer min-h-[44px]"
            >
              <option value="ALL">✨ Todos los Turnos (Secciones Divididas)</option>
              {OFFICIAL_SHIFTS.map((sh) => (
                <option key={sh} value={sh}>
                  {formatShiftLabel(sh)}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Filtros Rápidos por Estado */}
        <div className="pt-2 border-t border-slate-100">
          <label className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-400 mb-2">
            Filtrar por Asistencia
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setStatusFilter('ALL')}
              className={`px-3.5 py-2 rounded-2xl text-xs font-extrabold transition-all active:scale-95 min-h-[38px] ${
                statusFilter === 'ALL'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              Todas ({filteredRecords.length})
            </button>
            <button
              onClick={() => setStatusFilter('PRESENT')}
              className={`px-3.5 py-2 rounded-2xl text-xs font-extrabold transition-all flex items-center gap-1.5 active:scale-95 min-h-[38px] ${
                statusFilter === 'PRESENT'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200/60'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Sólo Presentes ({presentCount})</span>
            </button>
            <button
              onClick={() => setStatusFilter('ABSENT')}
              className={`px-3.5 py-2 rounded-2xl text-xs font-extrabold transition-all flex items-center gap-1.5 active:scale-95 min-h-[38px] ${
                statusFilter === 'ABSENT'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'bg-rose-50 text-rose-800 hover:bg-rose-100 border border-rose-200/60'
              }`}
            >
              <XCircle className="w-3.5 h-3.5" />
              <span>Sólo Ausentes ({absentCount})</span>
            </button>
          </div>
        </div>
      </div>

      {/* RENDERIZADO DIVIDIDO POR SECCIONES/DIVS PARA CADA TURNO EN ORDEN ALFABÉTICO */}
      {loading ? (
        <div className="flex flex-col items-center justify-center py-12 text-slate-500">
          <RefreshCw className="w-7 h-7 animate-spin text-indigo-600 mb-2" />
          <p className="font-bold text-xs">Cargando registros del historial...</p>
        </div>
      ) : sortedShiftKeys.length === 0 ? (
        <div className="bg-white rounded-3xl p-8 border border-slate-200 shadow-xs text-center text-slate-400 text-xs font-bold">
          No hay registros de asistencias para la fecha y filtros seleccionados.
        </div>
      ) : (
        <div className="space-y-5">
          {sortedShiftKeys.map((shiftName) => {
            const shiftRecords = groupedByShift[shiftName];
            const shiftPresentCount = shiftRecords.filter((r) => r.status === 'PRESENT').length;
            const shiftAbsentCount = shiftRecords.filter((r) => r.status === 'ABSENT').length;

            return (
              <div
                key={shiftName}
                className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden"
              >
                {/* Encabezado del Div de Turno */}
                <div className="bg-slate-900 text-white p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800">
                  <div className="flex items-center gap-2">
                    <div className="p-2 rounded-xl bg-indigo-500/20 text-indigo-300">
                      <Layers className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="font-black text-sm sm:text-base text-white">
                        Turno: {formatShiftLabel(shiftName)}
                      </h3>
                      <p className="text-[11px] text-slate-400 font-medium">
                        {shiftRecords.length} alumnas registradas (Orden alfabético)
                      </p>
                    </div>
                  </div>

                  {/* Badges resumidos por Turno */}
                  <div className="flex items-center gap-2 self-start sm:self-center">
                    <span className="text-[11px] font-extrabold px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                      ✓ {shiftPresentCount} Presentes
                    </span>
                    <span className="text-[11px] font-extrabold px-2.5 py-1 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/30">
                      ✗ {shiftAbsentCount} Ausentes
                    </span>
                  </div>
                </div>

                {/* Profesoras Acompañantes en esta Fecha y Turno */}
                {(() => {
                  const shiftAsts = assistants.filter((a) => a.shift === shiftName);
                  if (shiftAsts.length === 0) return null;
                  return (
                    <div className="bg-pink-50/80 border-b border-pink-100 px-4 py-2.5 flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-extrabold text-pink-900 flex items-center gap-1">
                        👩‍🏫 Profesoras Acompañantes / Ayudantes:
                      </span>
                      {shiftAsts.map((ast) => (
                        <span key={ast.id} className="bg-white px-2.5 py-0.5 rounded-lg text-slate-800 font-extrabold border border-pink-200 text-[11px] shadow-2xs">
                          {ast.teacher.fullName}
                        </span>
                      ))}
                    </div>
                  );
                })()}

                {/* Lista de Alumnas en Orden Alfabético */}
                <div className="divide-y divide-slate-100">
                  {shiftRecords.map((rec) => {
                    const student = rec.student;
                    const hasPickup = rec.pickups && rec.pickups.length > 0;
                    const pickup = hasPickup ? rec.pickups![0] : null;
                    const hasAuthorizedPeople =
                      student?.authorizedPeople && student.authorizedPeople.length > 0;

                    return (
                      <div
                        key={rec.id}
                        className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/80 transition-colors"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-xs font-bold text-slate-400 bg-slate-100 px-2 py-0.5 rounded">
                              {rec.date}
                            </span>
                            <h4 className="font-black text-slate-900 text-sm sm:text-base">
                              {student ? `${student.lastName}, ${student.firstName}` : 'Alumna'}
                            </h4>
                            <span className="text-xs text-slate-500 font-medium">
                              (DNI: {student?.dni})
                            </span>
                            {(() => {
                              const isActuallyMakeup =
                                Boolean(rec.isMakeup) &&
                                Boolean(student && (rec.makeupShift || shiftName || rec.shift) !== student.shift);
                              return (
                                isActuallyMakeup && (
                                  <span className="bg-purple-600 text-white text-[10px] font-black px-2 py-0.5 rounded-full uppercase tracking-wider">
                                    Recuperatorio
                                  </span>
                                )
                              );
                            })()}
                          </div>

                          {(() => {
                            const isActuallyMakeup =
                              Boolean(rec.isMakeup) &&
                              Boolean(student && (rec.makeupShift || shiftName || rec.shift) !== student.shift);
                            return (
                              isActuallyMakeup && (
                                <p className="text-xs text-purple-800 font-extrabold mt-1 bg-purple-50 px-2.5 py-1 rounded-xl border border-purple-200 inline-block">
                                  🔄 Alumna recuperando clase en: <span className="underline">{formatShiftLabel(rec.makeupShift || shiftName)}</span> (Turno habitual: {formatShiftLabel(student?.shift)})
                                </p>
                              )
                            );
                          })()}

                          <div className="flex items-center gap-3 text-xs font-medium text-slate-500 pt-0.5">
                            <span>
                              Docente a cargo: <strong>{rec.recordedBy?.fullName || 'Profesora'}</strong>
                            </span>
                          </div>

                          {/* Detalle del Retiro si existió */}
                          {pickup ? (
                            <div className="mt-2 p-3 rounded-2xl bg-emerald-50 border border-emerald-200/60 text-xs space-y-1">
                              <p className="font-bold text-emerald-900 flex items-center gap-1.5">
                                <ShieldCheck className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                                Retirada por {pickup.authorizedPerson.fullName} ({pickup.authorizedPerson.relationship}) - DNI: {pickup.authorizedPerson.dni}
                              </p>
                              <div className="flex items-center justify-between text-slate-600 font-mono text-[11px] pt-1">
                                <span>
                                  Hora de retiro: <strong>{new Date(pickup.pickupTime).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })} hs</strong>
                                </span>
                                <span>
                                  Reg. por: <strong>{pickup.recordedBy?.fullName || 'Profe'}</strong>
                                </span>
                              </div>
                            </div>
                          ) : rec.status === 'PRESENT' && !hasAuthorizedPeople ? (
                            <p className="text-xs text-emerald-700 font-semibold mt-1">
                              ✓ Presente y listo (Sin persona a cargo registrada)
                            </p>
                          ) : null}
                        </div>

                        {/* Insignia Estado */}
                        <div className="self-end sm:self-center">
                          {rec.status === 'PRESENT' ? (
                            <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-emerald-100 text-emerald-800 font-extrabold text-xs">
                              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                              {!hasAuthorizedPeople && !hasPickup ? 'Presente y listo' : 'Presente'}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-rose-100 text-rose-800 font-extrabold text-xs">
                              <XCircle className="w-4 h-4 text-rose-600" />
                              Ausente
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
        </>
      )}

      <RescheduleClassModal
        open={Boolean(rescheduleTarget)}
        cancellation={rescheduleTarget}
        isSubmitting={submittingCancelAction}
        onClose={() => setRescheduleTarget(null)}
        onConfirm={async (id, payload) => {
          setSubmittingCancelAction(true);
          try {
            await rescheduleClassCancellation(id, payload);
            setRescheduleTarget(null);
            await fetchCancellationsData();
            setToast({ message: 'Clase reprogramada y notificación enviada.', type: 'success' });
          } catch (err: any) {
            setToast({ message: err?.message || 'Error al reprogramar la clase.', type: 'error' });
          } finally {
            setSubmittingCancelAction(false);
          }
        }}
      />

      <ConfirmModal
        isOpen={Boolean(restoreTarget)}
        title="¿Restaurar esta clase?"
        message={
          restoreTarget
            ? `Se reactivará la clase del ${formatDateNiceAR(restoreTarget.originalDate)} (${formatShiftLabel(restoreTarget.originalShift)}) y se notificará a las familias.`
            : ''
        }
        confirmText="Sí, restaurar clase"
        cancelText="Volver"
        isLoading={submittingCancelAction}
        onConfirm={async () => {
          if (!restoreTarget) return;
          setSubmittingCancelAction(true);
          try {
            await restoreClassCancellation(restoreTarget.id, true);
            setRestoreTarget(null);
            await fetchCancellationsData();
            setToast({ message: 'Clase restaurada con éxito.', type: 'success' });
          } catch (err: any) {
            setToast({ message: err?.message || 'Error al restaurar la clase.', type: 'error' });
          } finally {
            setSubmittingCancelAction(false);
          }
        }}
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
