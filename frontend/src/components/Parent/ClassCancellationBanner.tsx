import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  XCircle,
  Clock,
  Lock,
  Users,
  Loader2,
} from 'lucide-react';
import { ClassCancellationParent, RsvpResponse } from '../../types';
import { formatShiftLabel } from '../../utils/plans';

interface ClassCancellationBannerProps {
  cancellations: ClassCancellationParent[];
  onVote: (cancellationId: string, response: RsvpResponse) => Promise<void>;
  votingId?: string | null;
}

function formatDateNiceParent(dateStr?: string | null): string {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(y, m - 1, d, 12, 0, 0);
  const formatted = dt.toLocaleDateString('es-AR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

function isRecentEnoughForHome(c: ClassCancellationParent, todayStr: string): boolean {
  if (c.status === 'PENDING_RESCHEDULE') return true;
  if (c.status === 'NO_RECOVERY') {
    return c.originalDate >= todayStr;
  }
  if (c.status === 'RESCHEDULED' || c.status === 'COMPLETED') {
    const refDate = c.rescheduledDate || c.originalDate;
    if (!refDate) return true;
    const [y, m, d] = refDate.split('-').map(Number);
    const refDt = new Date(y, m - 1, d, 23, 59, 59);
    // Mostrar hasta 24 horas después de la fecha de recuperación para que puedan ver el resultado final
    return Date.now() <= refDt.getTime() + 24 * 60 * 60 * 1000;
  }
  return false;
}

export const ClassCancellationBanner: React.FC<ClassCancellationBannerProps> = ({
  cancellations,
  onVote,
  votingId,
}) => {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Actualizar cada 30s para cerrar automáticamente la votación si llega la hora límite con la pantalla abierta
  useEffect(() => {
    const hasOpenVote = cancellations.some((c) => c.status === 'RESCHEDULED' && c.votingClosesAt);
    if (!hasOpenVote) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, [cancellations]);

  const now = new Date(nowMs);
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  const visible = cancellations.filter((c) => isRecentEnoughForHome(c, todayStr));
  if (visible.length === 0) return null;

  return (
    <section aria-label="Avisos de clases canceladas y reprogramadas" className="space-y-3">
      {visible.map((c) => {
        const deadlineMs = c.votingClosesAt ? new Date(c.votingClosesAt).getTime() : null;
        const canVoteNow =
          c.status === 'RESCHEDULED' &&
          c.isVotingOpen &&
          (deadlineMs === null || nowMs < deadlineMs);
        const isSavingThis = votingId === c.id;
        const showPoll = Boolean(c.rescheduledDate && c.rescheduledStartTime);

        if (!showPoll) {
          return (
            <div
              key={c.id}
              role="alert"
              className="rounded-3xl p-4 sm:p-5 bg-amber-50 border border-amber-200 shadow-xs space-y-2"
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-rose-100 text-rose-800 border border-rose-200">
                    {c.status === 'NO_RECOVERY' ? 'Clase suspendida' : 'Clase cancelada'}
                  </span>
                  <h3 className="text-sm font-black text-slate-900 mt-1">
                    {formatDateNiceParent(c.originalDate)}
                  </h3>
                  <p className="text-xs font-bold text-purple-900">{formatShiftLabel(c.originalShift)}</p>
                  <p className="text-xs text-slate-700 font-medium mt-1 leading-relaxed">
                    Motivo: <strong>{c.reason}</strong>.{' '}
                    {c.status === 'NO_RECOVERY'
                      ? 'Esta fecha no cuenta con clase de recuperación.'
                      : 'Todavía no hay fecha de recuperación confirmada; te avisaremos por acá y por notificación apenas se defina.'}
                  </p>
                </div>
              </div>
            </div>
          );
        }

        const timeRange = c.rescheduledEndTime
          ? `${c.rescheduledStartTime} a ${c.rescheduledEndTime} hs.`
          : `${c.rescheduledStartTime} hs.`;

        return (
          <div
            key={c.id}
            className="rounded-3xl p-4 sm:p-5 bg-white border-2 border-purple-200 shadow-sm space-y-3.5"
          >
            {/* Cabecera Reprogramación */}
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-purple-100 text-purple-800 flex items-center justify-center shrink-0">
                <Calendar className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-purple-700 text-white">
                    📅 Clase reprogramada
                  </span>
                  {canVoteNow ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-900 border border-emerald-200">
                      <Clock className="w-3 h-3" />
                      Confirmá hasta {c.votingClosesAtLabel} hs
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-slate-100 text-slate-700 border border-slate-200">
                      <Lock className="w-3 h-3" />
                      Votación cerrada
                    </span>
                  )}
                </div>

                <h3 className="text-sm sm:text-base font-black text-slate-900">
                  {formatDateNiceParent(c.rescheduledDate)} · {timeRange}
                </h3>
                <p className="text-xs font-semibold text-slate-600">
                  Recupera la clase cancelada del <strong>{formatDateNiceParent(c.originalDate)}</strong> ({c.reason}).
                </p>
                {c.rescheduledNotes && (
                  <p className="text-xs font-bold text-purple-900 bg-purple-50 px-2.5 py-1.5 rounded-xl border border-purple-100">
                    📝 {c.rescheduledNotes}
                  </p>
                )}
              </div>
            </div>

            {/* Zona de Votación (Abierta vs Cerrada) */}
            {canVoteNow ? (
              <div className="space-y-2 pt-2 border-t border-purple-100">
                <p className="text-xs font-black text-slate-800">
                  ¿Vas a asistir a la clase de recuperación?
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={isSavingThis}
                    onClick={() => onVote(c.id, 'YES')}
                    className={`py-3 px-3 rounded-2xl text-xs sm:text-sm font-black flex items-center justify-center gap-1.5 transition-all active:scale-95 min-h-[46px] ${
                      c.myResponse === 'YES'
                        ? 'bg-emerald-600 text-white shadow-md shadow-emerald-200 ring-2 ring-emerald-600 ring-offset-2'
                        : 'bg-emerald-50 text-emerald-900 border border-emerald-200 hover:bg-emerald-100'
                    }`}
                  >
                    {isSavingThis && c.myResponse !== 'YES' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4" />
                    )}
                    <span>Sí, asisto</span>
                  </button>

                  <button
                    type="button"
                    disabled={isSavingThis}
                    onClick={() => onVote(c.id, 'NO')}
                    className={`py-3 px-3 rounded-2xl text-xs sm:text-sm font-black flex items-center justify-center gap-1.5 transition-all active:scale-95 min-h-[46px] ${
                      c.myResponse === 'NO'
                        ? 'bg-rose-600 text-white shadow-md shadow-rose-200 ring-2 ring-rose-600 ring-offset-2'
                        : 'bg-rose-50 text-rose-900 border border-rose-200 hover:bg-rose-100'
                    }`}
                  >
                    {isSavingThis && c.myResponse !== 'NO' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <XCircle className="w-4 h-4" />
                    )}
                    <span>No puedo ir</span>
                  </button>
                </div>
                <p className="text-[11px] font-medium text-slate-500">
                  {c.myResponse
                    ? `Tu respuesta actual: ${c.myResponse === 'YES' ? 'Sí, asisto' : 'No puedo ir'}. Podés cambiarla hasta 1 hora antes del inicio.`
                    : `Podés confirmar o cambiar tu respuesta hasta las ${c.votingClosesAtLabel} hs (1 hora antes de la clase).`}
                </p>
              </div>
            ) : (
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-600 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  {c.myResponse === 'YES'
                    ? 'Tu respuesta: Sí, asisto'
                    : c.myResponse === 'NO'
                      ? 'Tu respuesta: No puedo ir'
                      : `No respondiste antes del cierre (${c.votingClosesAtLabel || '1 hora antes'})`}
                </span>
                <span className="text-[10px] font-black uppercase text-slate-500 shrink-0">
                  Solo lectura
                </span>
              </div>
            )}

            {/* Resultados agregados anónimos (porcentaje sobre quienes respondieron) */}
            <div className="p-3.5 rounded-2xl bg-purple-50/70 border border-purple-100 space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11px] font-extrabold text-purple-950">
                <span className="flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-purple-700" />
                  {canVoteNow ? 'Respuestas del grupo (anónimo)' : 'Resultado final del grupo (anónimo)'}
                </span>
                <span className="text-slate-600">
                  {c.rsvpSummary.respondedCount} de {c.rsvpSummary.totalInvited} respondieron
                </span>
              </div>

              {c.rsvpSummary.respondedCount === 0 ? (
                <p className="text-xs font-semibold text-slate-500">
                  {canVoteNow
                    ? 'Todavía nadie respondió. ¡Sé la primera en confirmar!'
                    : 'No se registraron respuestas antes del cierre.'}
                </p>
              ) : (
                <div className="space-y-2">
                  <div>
                    <div className="flex items-center justify-between text-xs font-black text-emerald-900 mb-1">
                      <span>Sí asisten</span>
                      <span>
                        {c.rsvpSummary.yesPercent}% ({c.rsvpSummary.yesCount})
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full bg-white border border-emerald-200 overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 rounded-full transition-all"
                        style={{ width: `${c.rsvpSummary.yesPercent}%` }}
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-xs font-black text-rose-900 mb-1">
                      <span>No pueden ir</span>
                      <span>
                        {c.rsvpSummary.noPercent}% ({c.rsvpSummary.noCount})
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full bg-white border border-rose-200 overflow-hidden">
                      <div
                        className="h-full bg-rose-500 rounded-full transition-all"
                        style={{ width: `${c.rsvpSummary.noPercent}%` }}
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </section>
  );
};
