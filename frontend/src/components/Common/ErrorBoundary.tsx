import React from 'react';
import { AlertTriangle, RefreshCw, RotateCcw } from 'lucide-react';

const SESSION_STORAGE_KEY = 'vulpiare_session_active';

export interface ErrorBoundaryProps {
  children: React.ReactNode;
  onReload?: () => void;
  onResetSession?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    console.error('[VULPIARE ErrorBoundary] Error de renderizado capturado:', error, errorInfo);
  }

  private handleReload = (): void => {
    if (this.props.onReload) {
      this.props.onReload();
      return;
    }
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  private handleResetSession = (): void => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(SESSION_STORAGE_KEY);
      }
    } catch {
      // Ignorar si localStorage no está disponible en modo privado restringido
    }

    if (this.props.onResetSession) {
      this.props.onResetSession();
      return;
    }
    this.handleReload();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        role="alert"
        className="min-h-[100dvh] bg-[#f8f5fc] flex items-center justify-center px-4 sm:px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        <div className="w-full max-w-sm sm:max-w-md bg-white rounded-3xl shadow-2xl border border-purple-100 p-6 sm:p-8 text-center flex flex-col items-center gap-4">
          <div className="w-16 h-16 rounded-2xl bg-rose-50 border border-rose-200/80 flex items-center justify-center">
            <AlertTriangle className="w-8 h-8 text-rose-600" />
          </div>

          <div className="space-y-2">
            <h1 className="text-xl font-black text-slate-900 tracking-tight">
              Ocurrió un inconveniente inesperado
            </h1>
            <p className="text-sm text-slate-600 font-medium leading-relaxed">
              La pantalla encontró un error temporal. Tus datos están seguros; recargá la aplicación para continuar.
            </p>
          </div>

          <div className="w-full flex flex-col gap-2.5 pt-2">
            <button
              type="button"
              onClick={this.handleReload}
              className="w-full py-3.5 px-5 rounded-2xl bg-purple-700 hover:bg-purple-800 text-white font-extrabold text-sm shadow-md shadow-purple-200 transition-all flex items-center justify-center gap-2 active:scale-[0.98] min-h-[48px]"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Recargar aplicación</span>
            </button>

            <button
              type="button"
              onClick={this.handleResetSession}
              className="w-full py-3 px-4 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs sm:text-sm transition-all flex items-center justify-center gap-2 min-h-[44px]"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Reiniciar sesión y volver al ingreso</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
