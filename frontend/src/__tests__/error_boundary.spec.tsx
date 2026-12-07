import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ErrorBoundary } from '../components/Common/ErrorBoundary';

const CrashingChild: React.FC = () => {
  throw new Error('Error simulado de renderizado');
};

describe('ErrorBoundary Component', () => {
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    localStorage.clear();
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  it('renders children normally when no error is thrown', () => {
    render(
      <ErrorBoundary>
        <div>Contenido Vulpiare OK</div>
      </ErrorBoundary>
    );

    expect(screen.getByText('Contenido Vulpiare OK')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('catches runtime render errors and shows recovery screen instead of blank page', () => {
    render(
      <ErrorBoundary>
        <CrashingChild />
      </ErrorBoundary>
    );

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('Ocurrió un inconveniente inesperado')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Recargar aplicación/i })).toBeInTheDocument();
    expect(consoleErrorSpy).toHaveBeenCalled();
  });

  it('invokes reload action when clicking Recargar aplicación', () => {
    const onReload = vi.fn();

    render(
      <ErrorBoundary onReload={onReload}>
        <CrashingChild />
      </ErrorBoundary>
    );

    fireEvent.click(screen.getByRole('button', { name: /Recargar aplicación/i }));
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it('clears cached session from localStorage and invokes reset callback on Reiniciar sesión', () => {
    localStorage.setItem('vulpiare_session_active', JSON.stringify({ type: 'PARENT' }));
    const onResetSession = vi.fn();

    render(
      <ErrorBoundary onResetSession={onResetSession}>
        <CrashingChild />
      </ErrorBoundary>
    );

    fireEvent.click(screen.getByRole('button', { name: /Reiniciar sesión/i }));
    expect(localStorage.getItem('vulpiare_session_active')).toBeNull();
    expect(onResetSession).toHaveBeenCalledTimes(1);
  });
});
