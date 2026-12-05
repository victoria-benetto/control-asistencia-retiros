import React, { useMemo, useState } from 'react';
import {
  Wallet,
  Clock,
  CheckCircle2,
  AlertCircle,
  FileText,
  CalendarClock,
  Info,
  CreditCard,
  Sparkles,
  Copy,
  Check,
} from 'lucide-react';
import { Student, PaymentRecord } from '../../types';
import { PreviousUnpaidMonth } from '../../utils/plans';
import { PaymentReminderInfo } from '../../utils/paymentNotifications';

export interface MonthSummary {
  month: string;
  totalPaid: number;
  expectedFee: number;
  isCurrent: boolean;
  isFuture: boolean;
  isSurplusFromPrevious: boolean;
  generatedChild: any;
  payments: PaymentRecord[];
  latestPayment: PaymentRecord | undefined;
  receiptUrls: string[];
  methodLabel: string;
}

interface PaymentsTabProps {
  student: Student;
  payments: PaymentRecord[];
  monthSummaries: MonthSummary[];
  currentStatusInfo: {
    status: 'UP_TO_DATE' | 'PARTIAL' | 'PENDING' | 'OVERDUE';
    label: string;
    badgeClass: string;
    icon: any;
  };
  currentExpectedFee: number;
  currentMonthPaid: number;
  currentRemainingDebt: number;
  previousUnpaidMonths?: PreviousUnpaidMonth[];
  currentMonthSurplusChild: any;
  currentMonthConcept: string;
  currentMonthReceipt: string | null;
  latestCurrentPayment: PaymentRecord | null;
  nextMonthFormatted: string;
  onViewReceipt: (url: string) => void;
  formatMonthNice: (monthStr: string) => string;
  formatDateNice: (dateStr: string) => string;
  reminderInfo?: PaymentReminderInfo | null;
  notificationPermission?: string;
  onRequestNotification?: () => void;
}

export const PaymentsTab: React.FC<PaymentsTabProps> = ({
  student,
  payments,
  monthSummaries,
  currentStatusInfo,
  currentExpectedFee,
  currentMonthPaid,
  currentRemainingDebt,
  previousUnpaidMonths = [],
  currentMonthSurplusChild,
  currentMonthConcept,
  currentMonthReceipt,
  latestCurrentPayment,
  nextMonthFormatted,
  onViewReceipt,
  formatMonthNice,
  formatDateNice,
  reminderInfo,
  notificationPermission,
  onRequestNotification,
}) => {
  const StatusIcon = currentStatusInfo.icon;
  const TRANSFER_ALIAS = 'victoria.benetto.mp';
  const [aliasCopied, setAliasCopied] = useState(false);

  const handleCopyAlias = async () => {
    try {
      await navigator.clipboard?.writeText(TRANSFER_ALIAS);
      setAliasCopied(true);
      setTimeout(() => setAliasCopied(false), 2000);
    } catch {
      // Ignorar si el navegador bloquea el portapapeles
    }
  };

  const currentMonthFormatted = useMemo(() => {
    const now = new Date();
    const mStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    return formatMonthNice(mStr);
  }, [formatMonthNice]);

  return (
    <div className="space-y-6">
      {/* 1. SECCIÓN: ESTADO DE CUENTA Y CUOTAS */}
      <section className="space-y-3">
        <div className="flex items-center gap-1.5 px-1">
          <Wallet className="w-4 h-4 text-purple-700" />
          <h2 className="text-xs font-black uppercase tracking-wider text-slate-500">
            Estado de Cuenta y Cuotas
          </h2>
        </div>

        {/* Banner de Recordatorio de Vencimiento de Cuota (Día 9 y 10) */}
        {reminderInfo && (
          <div
            className={`rounded-3xl p-4 sm:p-5 border shadow-sm flex flex-col gap-2.5 animate-in fade-in slide-in-from-top-2 ${
              reminderInfo.day === 10
                ? 'bg-rose-50/90 border-rose-200 text-rose-950'
                : 'bg-amber-50/90 border-amber-200 text-amber-950'
            }`}
          >
            <div className="flex items-start gap-3">
              <div
                className={`w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 shadow-xs ${
                  reminderInfo.day === 10 ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-700'
                }`}
              >
                {reminderInfo.day === 10 ? (
                  <AlertCircle className="w-5 h-5 text-rose-600" />
                ) : (
                  <Clock className="w-5 h-5 text-amber-600" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <span
                  className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full border inline-block mb-1 ${
                    reminderInfo.day === 10
                      ? 'bg-rose-100 text-rose-800 border-rose-300'
                      : 'bg-amber-100 text-amber-800 border-amber-300'
                  }`}
                >
                  {reminderInfo.inAppBadge}
                </span>
                <p className="text-xs text-slate-800 font-bold leading-relaxed">
                  {reminderInfo.inAppMessage}
                </p>
              </div>
            </div>
            {notificationPermission !== 'granted' && onRequestNotification && (
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={onRequestNotification}
                  className="px-3 py-1.5 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-[11px] font-extrabold shadow-xs transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
                >
                  <span>🔔 Activar avisos en mi celular</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Recuadro de Meses Previos Adeudados (arriba del período en curso) */}
        {previousUnpaidMonths.length > 0 && (() => {
          const totalPreviousDebt = previousUnpaidMonths.reduce((sum, item) => sum + item.remainingDebt, 0);
          const formattedMonthsList = previousUnpaidMonths
            .map((item) => formatMonthNice(item.month))
            .join(', ');
          const hasPartialPayment = previousUnpaidMonths.some((item) => item.paidAmount > 0);

          return (
            <div
              role="alert"
              aria-label="Meses previos adeudados"
              className="rounded-3xl bg-rose-50 border border-rose-200 p-4 sm:p-5 shadow-[0_4px_20px_-2px_rgba(225,29,72,0.08)] space-y-3"
            >
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0 shadow-2xs">
                  <AlertCircle className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-black uppercase tracking-wider text-rose-700">
                    {previousUnpaidMonths.length === 1 ? 'Adeuda mes:' : 'Adeuda meses:'}
                  </p>
                  <p className="text-sm sm:text-base font-black text-rose-950 leading-snug mt-0.5">
                    {formattedMonthsList}
                  </p>
                </div>
              </div>

              {previousUnpaidMonths.length > 1 && (
                <div className="space-y-1.5 pl-1">
                  {previousUnpaidMonths.map((item) => (
                    <div
                      key={item.month}
                      className="flex items-center justify-between text-xs font-bold text-rose-900 bg-white/60 px-3 py-1.5 rounded-xl border border-rose-200/60"
                    >
                      <span>{formatMonthNice(item.month)}</span>
                      <span className="font-black text-rose-700">
                        ${item.remainingDebt.toLocaleString('es-AR')}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="bg-white/85 rounded-2xl px-4 py-3 border border-rose-200/80 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <span className="text-[10px] font-black uppercase tracking-wider text-rose-600 block">
                    Total adeudado hasta la fecha
                  </span>
                  <span className="text-[11px] text-rose-800/80 font-medium block">
                    {hasPartialPayment
                      ? 'Saldo pendiente de meses anteriores'
                      : 'Incluye 10% de recargo por vencimiento'}
                  </span>
                </div>
                <p className="text-xl sm:text-2xl font-black text-rose-700 whitespace-nowrap shrink-0">
                  ${totalPreviousDebt.toLocaleString('es-AR')}
                </p>
              </div>
            </div>
          );
        })()}

        {/* Tarjeta Destacada de Cuota del Período en Curso */}
        <div className="bg-white rounded-3xl p-5 sm:p-6 shadow-[0_4px_20px_-2px_rgba(30,27,38,0.06)] border border-purple-50 space-y-3.5">
          {/* Cabecera: Arriba mes en curso, abajo pastilla de estado */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-black uppercase tracking-wider text-purple-700 bg-purple-100/70 px-2.5 py-0.5 rounded-md border border-purple-200">
                {currentMonthFormatted}
              </span>
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                • Período en curso
              </span>
            </div>

            <div>
              <div
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black border shadow-2xs ${currentStatusInfo.badgeClass}`}
              >
                <StatusIcon className="w-3.5 h-3.5" />
                <span>{currentStatusInfo.label}</span>
              </div>
            </div>
          </div>

          {/* Línea divisoria */}
          <div className="border-b border-purple-100/80 pt-0.5" />

          {/* Lo que ya sigue normal a ancho completo */}
          <div className="space-y-0.5 pt-0.5">
            <h3 className="text-xl sm:text-2xl font-black text-slate-900 leading-tight">
              {currentMonthConcept}
            </h3>
            <p className="text-xs text-slate-500 font-medium">
              Cuota Mensual Regular: <strong>${currentExpectedFee.toLocaleString('es-AR')}</strong>
            </p>
          </div>

          {/* Montos y Detalles del Pago del Mes */}
          <div className="p-4 rounded-2xl bg-purple-50/50 border border-purple-100 flex items-center justify-between">
            <div>
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                Monto Abonado
              </span>
              <p className="text-2xl font-black text-slate-900 mt-0.5">
                ${currentMonthPaid.toLocaleString('es-AR')}
              </p>
              {latestCurrentPayment && (
                <p className="text-[11px] text-slate-500 font-medium">
                  {latestCurrentPayment.paymentMethod === 'TRANSFER'
                    ? 'Transferencia bancaria'
                    : 'Efectivo en caja'}{' '}
                  • {formatDateNice(latestCurrentPayment.paidAt.slice(0, 10))}
                </p>
              )}
            </div>

            {currentRemainingDebt > 0 && (
              <div className="text-right">
                <span className="text-[10px] font-bold text-amber-600 uppercase tracking-wider">
                  Resta Abonar
                </span>
                <p className="text-xl font-black text-amber-700 mt-0.5">
                  ${currentRemainingDebt.toLocaleString('es-AR')}
                </p>
              </div>
            )}
          </div>

          {/* Alias para transferencias */}
          <div className="p-3.5 rounded-2xl bg-purple-50/70 border border-purple-100 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="text-[10px] font-black uppercase tracking-wider text-purple-700 block">
                Alias para transferencias
              </span>
              <p className="text-sm font-black text-slate-900 font-mono truncate mt-0.5">
                {TRANSFER_ALIAS}
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopyAlias}
              className="px-3 py-1.5 rounded-xl bg-white hover:bg-purple-100/70 text-purple-700 border border-purple-200 text-xs font-black shadow-2xs transition-all active:scale-95 flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              {aliasCopied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="text-emerald-700">Copiado</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copiar</span>
                </>
              )}
            </button>
          </div>

          {/* Banner si generó un excedente hacia el próximo mes */}
          {currentMonthSurplusChild && (
            <div className="p-3.5 rounded-2xl bg-purple-50 border border-purple-200 text-xs text-purple-900 flex items-start gap-2.5 shadow-2xs">
              <Sparkles className="w-4 h-4 text-purple-700 shrink-0 mt-0.5" />
              <div className="leading-snug">
                <p className="font-black text-purple-950">
                  ¡Tenés saldo a favor para el próximo mes!
                </p>
                <p className="text-purple-800 text-[11px] mt-0.5">
                  Al abonar con excedente, se acreditaron{' '}
                  <strong>${currentMonthSurplusChild.amount.toLocaleString('es-AR')}</strong> para{' '}
                  <strong>{formatMonthNice(currentMonthSurplusChild.month)}</strong>.
                </p>
              </div>
            </div>
          )}

          {/* Botón Ver Comprobante si existe en el mes actual */}
          {currentMonthReceipt && (
            <button
              type="button"
              onClick={() => onViewReceipt(currentMonthReceipt)}
              className="w-full py-2.5 px-3 rounded-2xl bg-purple-50 hover:bg-purple-100 text-purple-900 text-xs font-black border border-purple-200 flex items-center justify-center gap-1.5 transition-all active:scale-98"
            >
              <FileText className="w-4 h-4 text-purple-700" />
              <span>Ver Recibo Oficial de este mes</span>
            </button>
          )}

          {/* Tarjeta Informativa de Próximo Vencimiento */}
          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 text-xs text-slate-700 flex items-start gap-2.5">
            <CalendarClock className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
            <div className="leading-relaxed">
              <p className="font-extrabold text-slate-900">
                Próximo vencimiento: 1 al 10 de {nextMonthFormatted}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Para informar pagos o consultas sobre facturación, comunicate con la profesora Victoria.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 2. SECCIÓN: HISTORIAL COMPLETO DE CUOTAS */}
      <section className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-1.5">
            <CreditCard className="w-4 h-4 text-purple-700" />
            <h2 className="text-xs font-black uppercase tracking-wider text-slate-500">
              Historial de Cuotas ({monthSummaries.length})
            </h2>
          </div>
        </div>

        {monthSummaries.length === 0 ? (
          <div className="bg-white rounded-3xl p-8 text-center border border-purple-50 shadow-xs">
            <p className="text-xs font-bold text-slate-500">
              Aún no hay registros de cuotas cargadas en el sistema.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {monthSummaries.map((summary) => {
              const isPaidInFull = summary.totalPaid >= summary.expectedFee;

              return (
                <div
                  key={summary.month}
                  className="p-4 rounded-3xl bg-white border border-purple-50 shadow-[0_4px_16px_-2px_rgba(30,27,38,0.04)] space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="font-black text-slate-900 text-sm sm:text-base">
                        {formatMonthNice(summary.month)}
                      </h4>
                      <p className="text-[11px] text-slate-500 font-medium">
                        {summary.methodLabel}
                      </p>
                    </div>

                    <div className="text-right">
                      <span className="font-black text-sm text-slate-900">
                        ${summary.totalPaid.toLocaleString('es-AR')}
                      </span>
                      <div className="flex items-center justify-end gap-1 mt-0.5">
                        {summary.isSurplusFromPrevious ? (
                          <span className="text-[10px] font-black text-purple-800 bg-purple-100 px-2 py-0.5 rounded-full">
                            Saldo a favor
                          </span>
                        ) : isPaidInFull ? (
                          <span className="text-[10px] font-black text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-full flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                            Al día
                          </span>
                        ) : (
                          <span className="text-[10px] font-black text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full flex items-center gap-1">
                            <Clock className="w-3 h-3 text-amber-600" />
                            Parcial
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Detalle si este mes generó saldo a favor para el siguiente */}
                  {summary.generatedChild && (
                    <div className="p-2 rounded-xl bg-purple-50 border border-purple-100 text-[11px] text-purple-900 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-purple-600 shrink-0" />
                      <span>
                        Generó <strong>${summary.generatedChild.amount.toLocaleString('es-AR')}</strong> de saldo a favor para {formatMonthNice(summary.generatedChild.month)}.
                      </span>
                    </div>
                  )}

                  {/* Botones de Comprobantes si existen */}
                  {summary.receiptUrls.length > 0 && (
                    <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-2">
                      {summary.receiptUrls.map((url, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => onViewReceipt(url)}
                          className="px-3 py-1.5 rounded-xl bg-slate-50 hover:bg-purple-50 text-purple-800 text-[11px] font-extrabold border border-slate-200 hover:border-purple-200 flex items-center gap-1.5 transition-all"
                        >
                          <FileText className="w-3.5 h-3.5 text-purple-600" />
                          <span>Ver comprobante {summary.receiptUrls.length > 1 ? `#${idx + 1}` : ''}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
