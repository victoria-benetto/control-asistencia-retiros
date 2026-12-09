import React, { useState, useEffect } from 'react';
import { X, AlertTriangle, Calendar, Clock, Bell, Loader2 } from 'lucide-react';
import { ClassCancellationAdmin } from '../../types';
import { formatShiftLabel } from '../../utils/plans';

const QUICK_REASONS = [
  'Motivo personal de la profesora',
  'Clima / Lluvia intensa',
  'Feriado',
  'Problema edilicio / Corte de luz',
];

export function formatDateNiceAR(dateStr?: string | null): string {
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

export function buildCancellationWhatsAppText(c: ClassCancellationAdmin): string {
  const origDate = formatDateNiceAR(c.originalDate);
  const shiftLabel = formatShiftLabel(c.originalShift);
  const lines = [
    '💜 *VULPIARE Acrobacia Aérea*',
    '',
  ];

  if (c.status === 'RESCHEDULED' && c.rescheduledDate && c.rescheduledStartTime) {
    const recDate = formatDateNiceAR(c.rescheduledDate);
    const timeRange = c.rescheduledEndTime
      ? `${c.rescheduledStartTime} a ${c.rescheduledEndTime} hs.`
      : `${c.rescheduledStartTime} hs.`;
    lines.push('📅 *CLASE REPROGRAMADA*');
    lines.push(`• Clase original cancelada: *${origDate}* (${shiftLabel})`);
    lines.push(`• Motivo: ${c.reason}`);
    lines.push(`• Nueva fecha de recuperación: *${recDate} de ${timeRange}*`);
    if (c.rescheduledNotes) {
      lines.push(`• Nota: ${c.rescheduledNotes}`);
    }
    if (c.votingClosesAtLabel) {
      lines.push('');
      lines.push(`📲 Ingresá a la app para confirmar *Sí / No* si asistís (hay tiempo hasta las *${c.votingClosesAtLabel} hs.*).`);
    }
  } else if (c.status === 'NO_RECOVERY') {
    lines.push('⚠️ *AVISO DE CLASE SUSPENDIDA*');
    lines.push(`• Fecha: *${origDate}*`);
    lines.push(`• Turno: ${shiftLabel}`);
    lines.push(`• Motivo: ${c.reason}`);
    lines.push('• Esta fecha no cuenta con clase de recuperación.');
  } else {
    lines.push('⚠️ *AVISO DE CLASE CANCELADA*');
    lines.push(`• Fecha: *${origDate}*`);
    lines.push(`• Turno: ${shiftLabel}`);
    lines.push(`• Motivo: ${c.reason}`);
    lines.push('');
    lines.push('📌 Apenas confirmemos el día y horario de recuperación les avisamos por la app y por acá.');
  }

  lines.push('');
  lines.push('¡Gracias por la comprensión! 💜');
  return lines.join('\n');
}

interface CancelClassModalProps {
  open: boolean;
  date: string;
  shift: string;
  affectedStudentsCount: number;
  alreadyMarkedCount: number;
  isSubmitting: boolean;
  onClose: () => void;
  onConfirm: (payload: {
    originalDate: string;
    originalShift: string;
    reason: string;
    mode: 'PENDING_RESCHEDULE' | 'RESCHEDULED' | 'NO_RECOVERY';
    rescheduledDate?: string;
    rescheduledStartTime?: string;
    rescheduledEndTime?: string;
    rescheduledNotes?: string;
    sendPush: boolean;
  }) => Promise<void>;
}

export const CancelClassModal: React.FC<CancelClassModalProps> = ({
  open,
  date,
  shift,
  affectedStudentsCount,
  alreadyMarkedCount,
  isSubmitting,
  onClose,
  onConfirm,
}) => {
  const [reason, setReason] = useState('');
  const [mode, setMode] = useState<'PENDING_RESCHEDULE' | 'RESCHEDULED' | 'NO_RECOVERY'>('PENDING_RESCHEDULE');
  const [rescheduledDate, setRescheduledDate] = useState('');
  const [rescheduledStartTime, setRescheduledStartTime] = useState('10:00');
  const [rescheduledEndTime, setRescheduledEndTime] = useState('11:30');
  const [rescheduledNotes, setRescheduledNotes] = useState('');
  const [sendPush, setSendPush] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setReason('');
      setMode('PENDING_RESCHEDULE');
      setRescheduledDate('');
      setRescheduledStartTime('10:00');
      setRescheduledEndTime('11:30');
      setRescheduledNotes('');
      setSendPush(true);
      setFormError(null);
    }
  }, [open, date, shift]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!reason.trim()) {
      setFormError('Indicá el motivo de la cancelación.');
      return;
    }

    if (mode === 'RESCHEDULED') {
      if (!rescheduledDate) {
        setFormError('Elegí la fecha de recuperación.');
        return;
      }
      if (!rescheduledStartTime) {
        setFormError('Indicá la hora de inicio de la recuperación.');
        return;
      }
      if (rescheduledEndTime && rescheduledEndTime <= rescheduledStartTime) {
        setFormError('La hora de fin debe ser posterior a la hora de inicio.');
        return;
      }
    }

    await onConfirm({
      originalDate: date,
      originalShift: shift,
      reason: reason.trim(),
      mode,
      ...(mode === 'RESCHEDULED'
        ? {
            rescheduledDate,
            rescheduledStartTime,
            rescheduledEndTime: rescheduledEndTime || undefined,
            rescheduledNotes: rescheduledNotes.trim() || undefined,
          }
        : {}),
      sendPush,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-start sm:items-center justify-center p-3 sm:p-6 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-3xl shadow-2xl border border-slate-100 w-full max-w-lg my-4 p-5 sm:p-6 relative space-y-4"
      >
        <button
          type="button"
          onClick={onClose}
          disabled={isSubmitting}
          aria-label="Cerrar modal"
          className="absolute top-4 right-4 p-2 rounded-2xl text-slate-400 hover:text-slate-600 hover:bg-slate-100"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-start gap-3 pr-8">
          <div className="w-11 h-11 rounded-2xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-lg font-black text-slate-900">Cancelar clase</h3>
            <p className="text-xs font-bold text-slate-600 mt-0.5">
              {formatDateNiceAR(date)} · <span className="text-purple-800">{formatShiftLabel(shift)}</span>
            </p>
            <p className="text-[11px] font-semibold text-slate-500 mt-0.5">
              Afecta a <strong>{affectedStudentsCount}</strong> {affectedStudentsCount === 1 ? 'alumna' : 'alumnas'} (no genera ausencias ni impacta cuotas).
            </p>
          </div>
        </div>

        {alreadyMarkedCount > 0 && (
          <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold">
            ⚠️ Atención: ya hay {alreadyMarkedCount} {alreadyMarkedCount === 1 ? 'asistencia registrada' : 'asistencias registradas'} en esta clase. Verificá que realmente querés cancelarla.
          </div>
        )}

        {/* Motivo */}
        <div className="space-y-2">
          <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-600">
            Motivo (visible para familias)
          </label>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_REASONS.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => setReason(chip)}
                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-all ${
                  reason === chip
                    ? 'bg-purple-700 text-white border-purple-700'
                    : 'bg-purple-50 text-purple-900 border-purple-200 hover:bg-purple-100'
                }`}
              >
                {chip}
              </button>
            ))}
          </div>
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Escribí el motivo de la cancelación..."
            className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-200 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-purple-500"
          />
        </div>

        {/* Modalidad de recuperación */}
        <div className="space-y-2">
          <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-600">
            ¿Cómo se recupera esta clase?
          </label>
          <div className="space-y-2">
            {[
              {
                value: 'PENDING_RESCHEDULE' as const,
                title: 'Definir fecha de recuperación más adelante',
                desc: 'Queda pendiente y podés fijar día y horario después con otro aviso Push.',
              },
              {
                value: 'RESCHEDULED' as const,
                title: 'Ya tengo fecha y horario de recuperación',
                desc: 'Se abre la votación Sí/No para el grupo hasta 1 hora antes del inicio.',
              },
              {
                value: 'NO_RECOVERY' as const,
                title: 'No se recupera (ej. feriado)',
                desc: 'Se informa la suspensión sin abrir recuperación.',
              },
            ].map((opt) => (
              <label
                key={opt.value}
                className={`flex items-start gap-2.5 p-3 rounded-2xl border cursor-pointer transition-all ${
                  mode === opt.value
                    ? 'bg-purple-50 border-purple-400 ring-1 ring-purple-300'
                    : 'bg-white border-slate-200 hover:bg-slate-50'
                }`}
              >
                <input
                  type="radio"
                  name="cancel-mode"
                  checked={mode === opt.value}
                  onChange={() => setMode(opt.value)}
                  className="mt-0.5 accent-purple-700"
                />
                <div className="min-w-0">
                  <p className="text-xs font-black text-slate-900">{opt.title}</p>
                  <p className="text-[11px] font-medium text-slate-500 mt-0.5">{opt.desc}</p>
                </div>
              </label>
            ))}
          </div>
        </div>

        {/* Datos de reprogramación inmediata */}
        {mode === 'RESCHEDULED' && (
          <div className="p-3.5 rounded-2xl bg-purple-50/70 border border-purple-200 space-y-3">
            <div className="min-w-0">
              <label className="block text-[11px] font-extrabold uppercase tracking-wider text-purple-900 mb-1">
                Nueva fecha de recuperación
              </label>
              <div className="relative w-full overflow-hidden rounded-xl">
                <input
                  type="date"
                  value={rescheduledDate}
                  onChange={(e) => setRescheduledDate(e.target.value)}
                  className="w-full max-w-full box-border px-3 py-2 pl-9 rounded-xl bg-white border border-purple-200 text-xs font-bold text-slate-900"
                />
                <Calendar className="w-4 h-4 text-purple-600 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-extrabold uppercase tracking-wider text-purple-900 mb-1">
                  Hora inicio
                </label>
                <div className="relative">
                  <input
                    type="time"
                    value={rescheduledStartTime}
                    onChange={(e) => setRescheduledStartTime(e.target.value)}
                    className="w-full px-3 py-2 pl-8 rounded-xl bg-white border border-purple-200 text-xs font-bold text-slate-900"
                  />
                  <Clock className="w-3.5 h-3.5 text-purple-600 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-extrabold uppercase tracking-wider text-purple-900 mb-1">
                  Hora fin
                </label>
                <div className="relative">
                  <input
                    type="time"
                    value={rescheduledEndTime}
                    onChange={(e) => setRescheduledEndTime(e.target.value)}
                    className="w-full px-3 py-2 pl-8 rounded-xl bg-white border border-purple-200 text-xs font-bold text-slate-900"
                  />
                  <Clock className="w-3.5 h-3.5 text-purple-600 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-extrabold uppercase tracking-wider text-purple-900 mb-1">
                Nota adicional (opcional)
              </label>
              <input
                type="text"
                value={rescheduledNotes}
                onChange={(e) => setRescheduledNotes(e.target.value)}
                placeholder="Ej: Traer agua y calza larga"
                className="w-full px-3 py-2 rounded-xl bg-white border border-purple-200 text-xs font-semibold text-slate-900"
              />
            </div>
          </div>
        )}

        {/* Checkbox Push */}
        <label className="flex items-center gap-2.5 p-3 rounded-2xl bg-slate-50 border border-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={sendPush}
            onChange={(e) => setSendPush(e.target.checked)}
            className="w-4 h-4 accent-purple-700"
          />
          <Bell className="w-4 h-4 text-purple-700 shrink-0" />
          <span className="text-xs font-bold text-slate-800">
            Enviar notificación Push a las familias del turno ahora
          </span>
        </label>

        {formError && (
          <p className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2 rounded-xl">
            {formError}
          </p>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="px-4 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold transition-all"
          >
            Volver
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="px-4 py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-black shadow-md shadow-rose-200 transition-all flex items-center gap-1.5"
          >
            {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>Confirmar cancelación</span>
          </button>
        </div>
      </form>
    </div>
  );
};

interface RescheduleClassModalProps {
  open: boolean;
  cancellation: ClassCancellationAdmin | null;
  isSubmitting: boolean;
  onClose: () => void;
  onConfirm: (
    id: string,
    payload: {
      rescheduledDate: string;
      rescheduledStartTime: string;
      rescheduledEndTime?: string;
      rescheduledNotes?: string;
      sendPush: boolean;
    }
  ) => Promise<void>;
}

export const RescheduleClassModal: React.FC<RescheduleClassModalProps> = ({
  open,
  cancellation,
  isSubmitting,
  onClose,
  onConfirm,
}) => {
  const [rescheduledDate, setRescheduledDate] = useState('');
  const [rescheduledStartTime, setRescheduledStartTime] = useState('10:00');
  const [rescheduledEndTime, setRescheduledEndTime] = useState('11:30');
  const [rescheduledNotes, setRescheduledNotes] = useState('');
  const [sendPush, setSendPush] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (open && cancellation) {
      setRescheduledDate(cancellation.rescheduledDate || '');
      setRescheduledStartTime(cancellation.rescheduledStartTime || '10:00');
      setRescheduledEndTime(cancellation.rescheduledEndTime || '11:30');
      setRescheduledNotes(cancellation.rescheduledNotes || '');
      setSendPush(true);
      setFormError(null);
    }
  }, [open, cancellation]);

  if (!open || !cancellation) return null;

  const isEditingExisting = Boolean(cancellation.rescheduledDate);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!rescheduledDate) {
      setFormError('Elegí la fecha de recuperación.');
      return;
    }
    if (!rescheduledStartTime) {
      setFormError('Indicá el horario de inicio.');
      return;
    }
    if (rescheduledEndTime && rescheduledEndTime <= rescheduledStartTime) {
      setFormError('La hora de fin debe ser posterior a la hora de inicio.');
      return;
    }

    await onConfirm(cancellation.id, {
      rescheduledDate,
      rescheduledStartTime,
      rescheduledEndTime: rescheduledEndTime || undefined,
      rescheduledNotes: rescheduledNotes.trim() || undefined,
      sendPush,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-start sm:items-center justify-center p-3 sm:p-6 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-3xl shadow-2xl border border-slate-100 w-full max-w-lg my-4 p-5 sm:p-6 relative space-y-4"
      >
        <button
          type="button"
          onClick={onClose}
          disabled={isSubmitting}
          aria-label="Cerrar modal"
          className="absolute top-4 right-4 p-2 rounded-2xl text-slate-400 hover:text-slate-600 hover:bg-slate-100"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-start gap-3 pr-8">
          <div className="w-11 h-11 rounded-2xl bg-purple-100 text-purple-800 flex items-center justify-center shrink-0">
            <Calendar className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-lg font-black text-slate-900">
              {isEditingExisting ? 'Editar reprogramación' : 'Reprogramar clase'}
            </h3>
            <p className="text-xs font-bold text-slate-600 mt-0.5">
              Cancelada: {formatDateNiceAR(cancellation.originalDate)} · {formatShiftLabel(cancellation.originalShift)}
            </p>
          </div>
        </div>

        {isEditingExisting && cancellation.rsvpSummary.respondedCount > 0 && (
          <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold">
            ℹ️ Si cambiás la fecha o el horario de inicio, las confirmaciones Sí/No anteriores ({cancellation.rsvpSummary.respondedCount}) se reiniciarán para que las familias vuelvan a confirmar.
          </div>
        )}

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-600 mb-1">
              Fecha de recuperación
            </label>
            <div className="relative w-full overflow-hidden rounded-2xl">
              <input
                type="date"
                value={rescheduledDate}
                onChange={(e) => setRescheduledDate(e.target.value)}
                className="w-full max-w-full box-border px-3.5 py-2.5 pl-10 rounded-2xl border border-slate-200 text-xs font-bold text-slate-900"
              />
              <Calendar className="w-4 h-4 text-purple-600 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-600 mb-1">
                Hora inicio
              </label>
              <input
                type="time"
                value={rescheduledStartTime}
                onChange={(e) => setRescheduledStartTime(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-200 text-xs font-bold text-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-600 mb-1">
                Hora fin
              </label>
              <input
                type="time"
                value={rescheduledEndTime}
                onChange={(e) => setRescheduledEndTime(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-200 text-xs font-bold text-slate-900"
              />
            </div>
          </div>

          <p className="text-[11px] font-semibold text-purple-800 bg-purple-50 px-3 py-2 rounded-xl border border-purple-100">
            ⏳ Las familias podrán confirmar <strong>Sí / No</strong> en la app hasta <strong>1 hora antes</strong> del horario de inicio.
          </p>

          <div>
            <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-600 mb-1">
              Nota para las familias (opcional)
            </label>
            <input
              type="text"
              value={rescheduledNotes}
              onChange={(e) => setRescheduledNotes(e.target.value)}
              placeholder="Ej: Traer agua y llegar 5 min antes"
              className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-200 text-xs font-semibold text-slate-900"
            />
          </div>
        </div>

        <label className="flex items-center gap-2.5 p-3 rounded-2xl bg-slate-50 border border-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={sendPush}
            onChange={(e) => setSendPush(e.target.checked)}
            className="w-4 h-4 accent-purple-700"
          />
          <Bell className="w-4 h-4 text-purple-700 shrink-0" />
          <span className="text-xs font-bold text-slate-800">
            Enviar notificación Push con el nuevo día y horario ahora
          </span>
        </label>

        {formError && (
          <p className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2 rounded-xl">
            {formError}
          </p>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="px-4 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold transition-all"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="px-4 py-2.5 rounded-2xl bg-purple-700 hover:bg-purple-800 disabled:opacity-60 text-white text-xs font-black shadow-md shadow-purple-200 transition-all flex items-center gap-1.5"
          >
            {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>Guardar y avisar</span>
          </button>
        </div>
      </form>
    </div>
  );
};
