import React, { useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  XCircle,
  RotateCw,
  ShieldCheck,
  UserCheck,
  Clock,
  X,
  Sparkles,
} from 'lucide-react';
import { Student, AttendanceRecord } from '../../types';
import { isStudentMakeupDisabled } from '../../utils/plans';

interface AttendanceTabProps {
  student: Student;
  sortedAttendances: AttendanceRecord[];
  formatDateNice: (dateStr: string) => string;
  onOpenMakeupModal: () => void;
  onCancelMakeup?: (id: string) => void;
  toRecoverClasses?: number;
  hasPendingMakeup?: boolean;
}

const SHORT_MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

function formatMonthYearShort(ym: string): string {
  const [year, month] = ym.split('-');
  const idx = Number(month) - 1;
  if (!year || Number.isNaN(idx) || idx < 0 || idx > 11) return ym;
  return `${SHORT_MONTHS[idx]} - ${year}`;
}

export const AttendanceTab: React.FC<AttendanceTabProps> = ({
  student,
  sortedAttendances,
  formatDateNice,
  onOpenMakeupModal,
  onCancelMakeup,
  toRecoverClasses = 0,
  hasPendingMakeup = false,
}) => {
  const [selectedMonth, setSelectedMonth] = useState<string>('ALL');

  const availableMonths = useMemo(() => {
    const months = new Set<string>();
    for (const a of sortedAttendances) {
      if (a.date && a.date.length >= 7) {
        months.add(a.date.slice(0, 7));
      }
    }
    return Array.from(months).sort((a, b) => b.localeCompare(a));
  }, [sortedAttendances]);

  const effectiveMonth =
    selectedMonth === 'ALL' || availableMonths.includes(selectedMonth) ? selectedMonth : 'ALL';

  const filteredAttendances = useMemo(() => {
    if (effectiveMonth === 'ALL') return sortedAttendances;
    return sortedAttendances.filter((a) => a.date?.startsWith(effectiveMonth));
  }, [sortedAttendances, effectiveMonth]);

  const allMakeupRecords = useMemo(() => {
    return sortedAttendances.filter((a) => a.isMakeup);
  }, [sortedAttendances]);

  const makeupDisabled = isStudentMakeupDisabled(student);
  const canRecover = !makeupDisabled && toRecoverClasses > 0 && !hasPendingMakeup;

  return (
    <div className="space-y-4">
      {/* Encabezado y Acción */}
      <div className="flex items-center justify-between gap-3 px-1">
        <div className="flex items-center gap-1.5">
          <Calendar className="w-4 h-4 text-purple-700" />
          <h2 className="text-xs font-black uppercase tracking-wider text-slate-500">
            Historial de Asistencias ({filteredAttendances.length})
          </h2>
        </div>

        {!makeupDisabled && (canRecover ? (
          <button
            type="button"
            onClick={onOpenMakeupModal}
            className="px-3.5 py-1.5 rounded-2xl bg-purple-700 hover:bg-purple-800 text-white font-black text-xs shadow-xs transition-all active:scale-95 flex items-center gap-1.5"
          >
            <RotateCw className="w-3.5 h-3.5" />
            <span>Recuperar clase ({toRecoverClasses})</span>
          </button>
        ) : (
          <button
            type="button"
            disabled
            title={
              hasPendingMakeup
                ? 'Ya tenés una clase de recuperación agendada pendiente.'
                : 'No tenés clases de recuperación pendientes (0)'
            }
            className="px-3.5 py-1.5 rounded-2xl bg-slate-100 border border-slate-200 text-slate-400 font-extrabold text-xs cursor-not-allowed flex items-center gap-1.5 select-none"
          >
            <RotateCw className="w-3.5 h-3.5 text-slate-400" />
            <span>
              {hasPendingMakeup ? 'Recuperatorio ya agendado' : 'Sin clases a recuperar (0)'}
            </span>
          </button>
        ))}
      </div>

      {/* Filtro por Mes y Año */}
      {availableMonths.length > 0 && (
        <div className="flex items-center justify-between gap-2 bg-white px-3.5 py-2.5 rounded-2xl border border-purple-100 shadow-2xs">
          <label
            htmlFor="attendance-month-filter"
            className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 shrink-0"
          >
            <Calendar className="w-3.5 h-3.5 text-purple-600" />
            <span>Período</span>
          </label>
          <select
            id="attendance-month-filter"
            aria-label="Filtrar asistencias por mes y año"
            value={effectiveMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="min-w-0 max-w-full px-3 py-1.5 rounded-xl bg-purple-50/70 border border-purple-200/80 text-xs font-black text-purple-900 focus:outline-none focus:ring-2 focus:ring-purple-500 cursor-pointer"
          >
            <option value="ALL">Todos los meses ({sortedAttendances.length})</option>
            {availableMonths.map((ym) => (
              <option key={ym} value={ym}>
                {formatMonthYearShort(ym)}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Sección destacada: TODAS las clases de recuperación agendadas */}
      {!makeupDisabled && allMakeupRecords.length > 0 && (
        <section aria-label="Clases de recuperación agendadas" className="bg-purple-50/80 rounded-3xl p-4 sm:p-5 border border-purple-200 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-xl bg-purple-600 text-white flex items-center justify-center shadow-xs">
                <RotateCw className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs sm:text-sm font-black text-purple-950 uppercase tracking-wide">
                  Clases de Recuperación Agendadas
                </h3>
                <p className="text-[11px] text-purple-800 font-medium">
                  {allMakeupRecords.length === 1
                    ? '1 clase registrada'
                    : `${allMakeupRecords.length} clases registradas`}
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            {allMakeupRecords.map((makeup) => {
              const isPending = makeup.status === 'PENDING';
              const isPresent = makeup.status === 'PRESENT';

              return (
                <div
                  key={`makeup-highlight-${makeup.id}`}
                  className="bg-white rounded-2xl p-3 sm:p-3.5 border border-purple-100 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-black text-slate-900 text-xs sm:text-sm">
                        {formatDateNice(makeup.date)}
                      </span>
                      {isPending ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 font-extrabold text-[10px] border border-amber-300">
                          <Clock className="w-3 h-3 text-amber-600" />
                          Pendiente de asistencia
                        </span>
                      ) : isPresent ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-black text-[10px]">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                          Asistida / Completada
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800 font-extrabold text-[10px]">
                          <XCircle className="w-3 h-3 text-rose-600" />
                          No asistió
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 font-medium">
                      Turno recuperatorio: <strong>{makeup.makeupShift || makeup.shift || student.shift}</strong>
                    </p>
                  </div>

                  {isPending && onCancelMakeup && (
                    <button
                      type="button"
                      onClick={() => onCancelMakeup(makeup.id)}
                      className="self-start sm:self-auto px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-black transition-all shadow-2xs active:scale-95 flex items-center gap-1.5"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Cancelar / Cambiar Fecha</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Listado general del historial */}
      {filteredAttendances.length === 0 ? (
        <div className="bg-white rounded-3xl p-8 text-center border border-purple-50 shadow-xs">
          <p className="text-xs font-bold text-slate-500">
            Aún no hay registros de asistencia para esta alumna.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredAttendances.map((record) => {
            const isPresent = record.status === 'PRESENT';
            const isPending = record.status === 'PENDING';
            const pickup = record.pickups && record.pickups.length > 0 ? record.pickups[0] : null;

            return (
              <div
                key={record.id}
                className="p-4 rounded-3xl bg-white border border-purple-50 shadow-[0_4px_16px_-2px_rgba(30,27,38,0.04)] space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="font-black text-slate-900 text-sm sm:text-base">
                      {formatDateNice(record.date)}
                    </h4>
                    <p className="text-xs text-slate-500 font-medium">
                      Turno: <strong>{record.makeupShift || record.shift || student.shift}</strong>
                    </p>
                  </div>

                  {isPending ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 font-extrabold text-[11px] shrink-0 border border-amber-300">
                      <Clock className="w-3.5 h-3.5 text-amber-600" />
                      Recuperatorio Agendado (Pendiente)
                    </span>
                  ) : isPresent ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 font-black text-[11px] shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      Presente
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-100 text-rose-800 font-extrabold text-[11px] shrink-0">
                      <XCircle className="w-3.5 h-3.5 text-rose-600" />
                      Ausente
                    </span>
                  )}
                </div>

                {/* Si es recuperatorio */}
                {record.isMakeup && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-2xl bg-purple-50/90 border border-purple-200">
                    <div>
                      <p className="text-xs text-purple-950 font-black flex items-center gap-1.5">
                        <RotateCw className="w-3.5 h-3.5 text-purple-700" />
                        <span>Clase de Recuperación Agendada</span>
                      </p>
                      <p className="text-[11px] text-purple-800 font-medium mt-0.5">
                        Turno: <strong>{record.makeupShift || record.shift}</strong>
                        {isPending && ' • Pendiente de marcar asistencia por la profesora'}
                      </p>
                    </div>
                    {isPending && onCancelMakeup && (
                      <button
                        type="button"
                        onClick={() => onCancelMakeup(record.id)}
                        className="self-start sm:self-auto px-3 py-1.5 rounded-xl bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 text-xs font-black transition-all shadow-2xs active:scale-95 flex items-center gap-1"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Cancelar / Cambiar Fecha</span>
                      </button>
                    )}
                  </div>
                )}

                {/* Info de registro docente */}
                <div className="text-[11px] text-slate-400 font-medium flex items-center justify-between pt-1 border-t border-slate-100">
                  <span>
                    Docente: <strong>{record.recordedBy?.fullName || 'Profesora a cargo'}</strong>
                  </span>
                  {record.createdAt && (
                    <span>
                      Hora:{' '}
                      <strong>
                        {new Date(record.createdAt).toLocaleTimeString('es-AR', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}{' '}
                        hs
                      </strong>
                    </span>
                  )}
                </div>

                {/* Info de retiro */}
                {pickup && (
                  <div className="p-2.5 rounded-xl bg-purple-50/70 border border-purple-100 text-[11px] text-purple-900 space-y-0.5">
                    <p className="font-extrabold flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5 text-purple-700" />
                      Retirada por {pickup.authorizedPerson?.fullName || pickup.notes || 'Adulto autorizado'}
                      {pickup.authorizedPerson?.relationship ? ` (${pickup.authorizedPerson.relationship})` : ''}
                    </p>
                    <p className="text-slate-500">
                      {pickup.authorizedPerson?.dni && `DNI: ${pickup.authorizedPerson.dni} • `}Hora:{' '}
                      <strong>
                        {new Date(pickup.pickupTime).toLocaleTimeString('es-AR', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}{' '}
                        hs
                      </strong>
                      {pickup.recordedBy?.fullName && (
                        <span> | Docente: <strong>{pickup.recordedBy.fullName}</strong></span>
                      )}
                    </p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
