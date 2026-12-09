import React, { useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Clock,
  CheckCircle2,
  XCircle,
  Copy,
  RotateCcw,
  Users,
  Bell,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  UserCheck,
  Lock,
} from 'lucide-react';
import { ClassCancellationAdmin } from '../../types';
import { formatShiftLabel } from '../../utils/plans';
import { formatDateNiceAR, buildCancellationWhatsAppText } from './ClassCancellationModals';

interface ClassCancellationCardProps {
  cancellation: ClassCancellationAdmin;
  isSuperAdmin: boolean;
  onReschedule?: (c: ClassCancellationAdmin) => void;
  onRestore?: (c: ClassCancellationAdmin) => void;
  onOpenRecoveryAttendance?: (c: ClassCancellationAdmin) => void;
  onOpenRecoveryPickups?: (c: ClassCancellationAdmin) => void;
  onCopiedWhatsApp?: () => void;
}

export const ClassCancellationCard: React.FC<ClassCancellationCardProps> = ({
  cancellation: c,
  isSuperAdmin,
  onReschedule,
  onRestore,
  onOpenRecoveryAttendance,
  onOpenRecoveryPickups,
  onCopiedWhatsApp,
}) => {
  const [showRsvpList, setShowRsvpList] = useState(false);
  const [showWithoutPush, setShowWithoutPush] = useState(false);

  const statusMeta: Record<string, { label: string; cls: string }> = {
    PENDING_RESCHEDULE: {
      label: '⏳ Pendiente de reprogramar',
      cls: 'bg-amber-100 text-amber-900 border-amber-300',
    },
    RESCHEDULED: {
      label: '📅 Reprogramada',
      cls: 'bg-purple-100 text-purple-900 border-purple-300',
    },
    COMPLETED: {
      label: '✅ Recuperación dictada',
      cls: 'bg-emerald-100 text-emerald-900 border-emerald-300',
    },
    NO_RECOVERY: {
      label: '🚫 Suspendida sin recuperación',
      cls: 'bg-slate-100 text-slate-700 border-slate-300',
    },
    RESTORED: {
      label: '↩️ Restaurada',
      cls: 'bg-sky-100 text-sky-900 border-sky-300',
    },
  };

  const badge = statusMeta[c.status] || statusMeta.PENDING_RESCHEDULE;
  const lastPush = c.reschedulePushStats || c.cancelPushStats;

  const handleCopyWhatsApp = async () => {
    const text = buildCancellationWhatsAppText(c);
    try {
      await navigator.clipboard.writeText(text);
      onCopiedWhatsApp?.();
    } catch {
      // Fallback en navegadores sin Clipboard API
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      onCopiedWhatsApp?.();
    }
  };

  return (
    <div className="bg-white rounded-3xl border border-purple-200 shadow-sm p-4 sm:p-5 space-y-4">
      {/* Encabezado y Estado */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-black border ${badge.cls}`}>
              {badge.label}
            </span>
            {c.pickupEnabled && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-extrabold">
                <UserCheck className="w-3 h-3" />
                Con control de retiros
              </span>
            )}
          </div>
          <h4 className="text-sm sm:text-base font-black text-slate-900">
            Clase cancelada: {formatDateNiceAR(c.originalDate)}
          </h4>
          <p className="text-xs font-bold text-purple-800">{formatShiftLabel(c.originalShift)}</p>
          <p className="text-xs text-slate-600 font-medium">
            Motivo: <strong className="text-slate-900">{c.reason}</strong>
            {c.cancelledBy && (
              <span className="text-slate-400"> · Canceló {c.cancelledBy.fullName}</span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleCopyWhatsApp}
            className="px-3 py-2 rounded-2xl bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200 text-xs font-extrabold transition-all flex items-center gap-1.5"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>Copiar aviso WhatsApp</span>
          </button>
        </div>
      </div>

      {/* Datos de Reprogramación */}
      {c.rescheduledDate && c.rescheduledStartTime && (
        <div className="p-3.5 rounded-2xl bg-purple-50/80 border border-purple-200 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-purple-950 font-black text-xs sm:text-sm">
              <Calendar className="w-4 h-4 text-purple-700 shrink-0" />
              <span>
                Recuperación: {formatDateNiceAR(c.rescheduledDate)} · {c.rescheduledStartTime}
                {c.rescheduledEndTime ? ` a ${c.rescheduledEndTime} hs` : ' hs'}
              </span>
            </div>
            {c.status === 'RESCHEDULED' && (
              <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black border ${
                c.isVotingOpen
                  ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                  : 'bg-slate-100 text-slate-700 border-slate-300'
              }`}>
                {c.isVotingOpen ? (
                  <>
                    <Clock className="w-3 h-3" />
                    Votación abierta hasta {c.votingClosesAtLabel} hs
                  </>
                ) : (
                  <>
                    <Lock className="w-3 h-3" />
                    Votación cerrada ({c.votingClosesAtLabel} hs)
                  </>
                )}
              </span>
            )}
          </div>

          {c.rescheduledNotes && (
            <p className="text-xs font-semibold text-purple-900">
              📝 {c.rescheduledNotes}
            </p>
          )}

          {/* Resumen de Confirmaciones Sí/No */}
          <div className="pt-2 border-t border-purple-200/70 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-extrabold text-slate-700 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-purple-700" />
                Confirmaciones del grupo ({c.rsvpSummary.respondedCount} de {c.rsvpSummary.totalInvited} respondieron)
              </span>
              <button
                type="button"
                onClick={() => setShowRsvpList(!showRsvpList)}
                className="text-purple-700 hover:text-purple-900 font-black text-[11px] inline-flex items-center gap-1"
              >
                <span>{showRsvpList ? 'Ocultar detalle' : 'Ver quiénes respondieron'}</span>
                {showRsvpList ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </div>

            {/* Barras Sí / No (porcentaje sobre quienes respondieron) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="bg-white p-2.5 rounded-xl border border-emerald-200">
                <div className="flex items-center justify-between text-xs font-black text-emerald-900 mb-1">
                  <span className="flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    Sí asisten
                  </span>
                  <span>
                    {c.rsvpSummary.yesPercent}% ({c.rsvpSummary.yesCount})
                  </span>
                </div>
                <div className="h-2 rounded-full bg-emerald-100 overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 rounded-full transition-all"
                    style={{ width: `${c.rsvpSummary.yesPercent}%` }}
                  />
                </div>
              </div>

              <div className="bg-white p-2.5 rounded-xl border border-rose-200">
                <div className="flex items-center justify-between text-xs font-black text-rose-900 mb-1">
                  <span className="flex items-center gap-1">
                    <XCircle className="w-3.5 h-3.5 text-rose-600" />
                    No pueden ir
                  </span>
                  <span>
                    {c.rsvpSummary.noPercent}% ({c.rsvpSummary.noCount})
                  </span>
                </div>
                <div className="h-2 rounded-full bg-rose-100 overflow-hidden">
                  <div
                    className="h-full bg-rose-600 rounded-full transition-all"
                    style={{ width: `${c.rsvpSummary.noPercent}%` }}
                  />
                </div>
              </div>
            </div>

            {showRsvpList && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                <div className="bg-white p-2.5 rounded-xl border border-emerald-100 space-y-1">
                  <p className="text-[11px] font-black text-emerald-800 uppercase">
                    ✅ Confirman ({c.rsvpDetails.yes.length})
                  </p>
                  {c.rsvpDetails.yes.length === 0 ? (
                    <p className="text-[11px] text-slate-400">Ninguna aún</p>
                  ) : (
                    <ul className="space-y-0.5 text-xs font-semibold text-slate-700">
                      {c.rsvpDetails.yes.map((s) => (
                        <li key={s.id}>{s.lastName}, {s.firstName}</li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="bg-white p-2.5 rounded-xl border border-rose-100 space-y-1">
                  <p className="text-[11px] font-black text-rose-800 uppercase">
                    ❌ No asisten ({c.rsvpDetails.no.length})
                  </p>
                  {c.rsvpDetails.no.length === 0 ? (
                    <p className="text-[11px] text-slate-400">Ninguna</p>
                  ) : (
                    <ul className="space-y-0.5 text-xs font-semibold text-slate-700">
                      {c.rsvpDetails.no.map((s) => (
                        <li key={s.id}>{s.lastName}, {s.firstName}</li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="bg-white p-2.5 rounded-xl border border-slate-200 space-y-1">
                  <p className="text-[11px] font-black text-slate-600 uppercase">
                    ⏳ Sin responder ({c.rsvpDetails.pending.length})
                  </p>
                  {c.rsvpDetails.pending.length === 0 ? (
                    <p className="text-[11px] text-emerald-700 font-bold">¡Respondieron todas!</p>
                  ) : (
                    <ul className="space-y-0.5 text-xs font-semibold text-slate-500">
                      {c.rsvpDetails.pending.map((s) => (
                        <li key={s.id}>{s.lastName}, {s.firstName}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}

            {c.recoveryAttendanceStats.totalMarked > 0 && (
              <p className="text-[11px] font-extrabold text-emerald-800 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-xl">
                📋 Asistencia registrada en recuperación: {c.recoveryAttendanceStats.present} presentes · {c.recoveryAttendanceStats.absent} ausentes
              </p>
            )}
          </div>
        </div>
      )}

      {/* Trazabilidad de Push y familias sin notificaciones */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-slate-600 bg-slate-50 border border-slate-200/80 px-3 py-2 rounded-2xl">
        <div className="flex items-center gap-1.5">
          <Bell className="w-3.5 h-3.5 text-purple-600 shrink-0" />
          {lastPush ? (
            <span>
              Push enviado a <strong>{lastPush.studentsWithPush}</strong> de <strong>{lastPush.totalStudents}</strong> familias
              {c.withoutPushStudents.length > 0 && ` (${c.withoutPushStudents.length} sin push activo)`}
            </span>
          ) : (
            <span>
              {c.affectedCount} {c.affectedCount === 1 ? 'alumna afectada' : 'alumnas afectadas'}
              {c.withoutPushStudents.length > 0 && ` · ${c.withoutPushStudents.length} sin push activo`}
            </span>
          )}
        </div>
        {c.withoutPushStudents.length > 0 && (
          <button
            type="button"
            onClick={() => setShowWithoutPush(!showWithoutPush)}
            className="text-purple-700 hover:underline font-extrabold"
          >
            {showWithoutPush ? 'Ocultar lista' : 'Ver sin Push'}
          </button>
        )}
      </div>

      {showWithoutPush && c.withoutPushStudents.length > 0 && (
        <div className="p-3 rounded-2xl bg-amber-50/70 border border-amber-200 text-xs space-y-1">
          <p className="font-black text-amber-950 text-[11px] uppercase">
            Familias sin notificaciones Push activadas (avisar por WhatsApp):
          </p>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {c.withoutPushStudents.map((st) => (
              <span
                key={st.id}
                className="px-2.5 py-1 rounded-xl bg-white border border-amber-200 text-slate-800 font-bold text-[11px]"
              >
                {st.firstName} {st.lastName}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Acciones */}
      <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
        {isSuperAdmin && c.status !== 'COMPLETED' && c.status !== 'RESTORED' && onReschedule && (
          <button
            type="button"
            onClick={() => onReschedule(c)}
            className="px-3.5 py-2 rounded-2xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-black shadow-sm transition-all flex items-center gap-1.5"
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>{c.rescheduledDate ? 'Editar reprogramación' : 'Reprogramar clase'}</span>
          </button>
        )}

        {(c.status === 'RESCHEDULED' || c.status === 'COMPLETED') && onOpenRecoveryAttendance && (
          <button
            type="button"
            onClick={() => onOpenRecoveryAttendance(c)}
            className="px-3.5 py-2 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black shadow-sm transition-all flex items-center gap-1.5"
          >
            <ClipboardCheck className="w-3.5 h-3.5" />
            <span>Tomar asistencia de recuperación</span>
          </button>
        )}

        {(c.status === 'RESCHEDULED' || c.status === 'COMPLETED') && c.pickupEnabled && onOpenRecoveryPickups && (
          <button
            type="button"
            onClick={() => onOpenRecoveryPickups(c)}
            className="px-3.5 py-2 rounded-2xl bg-purple-100 hover:bg-purple-200 text-purple-900 border border-purple-200 text-xs font-extrabold transition-all flex items-center gap-1.5"
          >
            <UserCheck className="w-3.5 h-3.5" />
            <span>Retiros (16:45 a 18 hs.)</span>
          </button>
        )}

        {isSuperAdmin && c.status !== 'COMPLETED' && c.status !== 'RESTORED' && onRestore && (
          <button
            type="button"
            onClick={() => onRestore(c)}
            className="ml-auto px-3 py-2 rounded-2xl bg-slate-100 hover:bg-rose-50 hover:text-rose-700 text-slate-600 text-xs font-extrabold transition-all flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Restaurar clase</span>
          </button>
        )}
      </div>
    </div>
  );
};
