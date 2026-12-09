import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ClassCancellationBanner } from '../components/Parent/ClassCancellationBanner';
import { ClassCancellationCard } from '../components/Admin/ClassCancellationCard';
import { AttendanceView } from '../components/Admin/AttendanceView';
import { ClassCancellationParent, ClassCancellationAdmin, AdminUser } from '../types';

const futureIso = new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString();
const pastIso = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
const tomorrowDateStr = (() => {
  const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
})();

const baseParentCancellation: ClassCancellationParent = {
  id: 'cancel-1',
  originalDate: tomorrowDateStr,
  originalShift: 'Lunes, miércoles y viernes de 17:30 a 19',
  status: 'RESCHEDULED',
  reason: 'Lluvia intensa',
  cancelledAt: new Date().toISOString(),
  rescheduledDate: tomorrowDateStr,
  rescheduledStartTime: '10:00',
  rescheduledEndTime: '11:30',
  rescheduledNotes: 'Traer agua',
  pickupEnabled: false,
  myResponse: null,
  myRespondedAt: null,
  isVotingOpen: true,
  votingClosesAt: futureIso,
  votingClosesAtLabel: '09:00',
  rsvpSummary: {
    totalInvited: 10,
    respondedCount: 4,
    yesCount: 3,
    noCount: 1,
    pendingCount: 6,
    yesPercent: 75,
    noPercent: 25,
  },
};

const baseAdminCancellation: ClassCancellationAdmin = {
  ...baseParentCancellation,
  affectedCount: 10,
  withoutPushStudents: [{ id: 'st-2', firstName: 'Lucia', lastName: 'Perez' }],
  rsvpDetails: {
    yes: [{ id: 'st-1', firstName: 'Sofia', lastName: 'Gomez' }],
    no: [{ id: 'st-2', firstName: 'Lucia', lastName: 'Perez' }],
    pending: [],
  },
  recoveryAttendanceStats: { present: 0, absent: 0, totalMarked: 0 },
};

describe('Class Cancellations & Recovery Voting UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('allows parent to vote YES/NO while voting is open and shows anonymous percentages over respondents', async () => {
    const onVote = vi.fn().mockResolvedValue(undefined);
    render(
      <ClassCancellationBanner
        cancellations={[baseParentCancellation]}
        onVote={onVote}
      />
    );

    expect(screen.getByText(/Confirmá hasta 09:00 hs/i)).toBeInTheDocument();
    expect(screen.getByText(/75% \(3\)/)).toBeInTheDocument();
    expect(screen.getByText(/25% \(1\)/)).toBeInTheDocument();
    expect(screen.getByText(/4 de 10 respondieron/i)).toBeInTheDocument();
    expect(screen.queryByText(/Sofia Gomez/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Sí, asisto/i }));
    await waitFor(() => {
      expect(onVote).toHaveBeenCalledWith('cancel-1', 'YES');
    });
  });

  it('locks voting after 1-hour cutoff while still displaying final anonymous results', () => {
    const closed: ClassCancellationParent = {
      ...baseParentCancellation,
      isVotingOpen: false,
      votingClosesAt: pastIso,
      myResponse: 'YES',
    };

    render(
      <ClassCancellationBanner
        cancellations={[closed]}
        onVote={vi.fn()}
      />
    );

    expect(screen.getByText(/Votación cerrada/i)).toBeInTheDocument();
    expect(screen.getByText(/Tu respuesta: Sí, asisto/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Sí, asisto/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /No puedo ir/i })).not.toBeInTheDocument();
    expect(screen.getByText(/Resultado final del grupo \(anónimo\)/i)).toBeInTheDocument();
    expect(screen.getByText(/75% \(3\)/)).toBeInTheDocument();
  });

  it('shows reschedule/restore buttons only to SUPER_ADMIN and recovery pickup button only for 16:45 a 18', () => {
    const { rerender } = render(
      <ClassCancellationCard
        cancellation={{ ...baseAdminCancellation, pickupEnabled: false }}
        isSuperAdmin={false}
        onReschedule={vi.fn()}
        onRestore={vi.fn()}
        onOpenRecoveryAttendance={vi.fn()}
        onOpenRecoveryPickups={vi.fn()}
      />
    );

    expect(screen.queryByRole('button', { name: /reprogramar/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /restaurar/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Retiros \(16:45 a 18 hs\.\)/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Tomar asistencia de recuperación/i })).toBeInTheDocument();

    rerender(
      <ClassCancellationCard
        cancellation={{ ...baseAdminCancellation, pickupEnabled: true }}
        isSuperAdmin={true}
        onReschedule={vi.fn()}
        onRestore={vi.fn()}
        onOpenRecoveryAttendance={vi.fn()}
        onOpenRecoveryPickups={vi.fn()}
      />
    );

    expect(screen.getByRole('button', { name: /Editar reprogramación/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Restaurar clase/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Retiros \(16:45 a 18 hs\.\)/i })).toBeInTheDocument();
  });

  it('renders "Cancelar clase" button in AttendanceView exclusively for SUPER_ADMIN', async () => {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (String(url).includes('/api/class-cancellations')) {
        return Promise.resolve({ ok: true, json: async () => [] });
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({
          date: '2026-12-09',
          shift: 'Lunes, miércoles y viernes de 17:30 a 19',
          todayDayName: 'Miércoles',
          students: [],
          assistants: [],
        }),
      });
    }) as any;

    const superAdmin: AdminUser = {
      id: 'sa-1',
      dni: '44122509',
      fullName: 'Victoria',
      role: 'SUPER_ADMIN',
      permissions: { canAttendance: true, canPickups: true, canHistory: true },
    };
    const teacher: AdminUser = {
      id: 'ad-1',
      dni: '43213538',
      fullName: 'Profe María',
      role: 'ADMIN',
      permissions: { canAttendance: true, canPickups: true, canHistory: true },
    };

    const { rerender } = render(
      <AttendanceView shift="Lunes, miércoles y viernes de 17:30 a 19" user={superAdmin} />
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Cancelar clase/i })).toBeInTheDocument();
    });

    rerender(
      <AttendanceView shift="Lunes, miércoles y viernes de 17:30 a 19" user={teacher} />
    );

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Cancelar clase/i })).not.toBeInTheDocument();
    });
  });
});
