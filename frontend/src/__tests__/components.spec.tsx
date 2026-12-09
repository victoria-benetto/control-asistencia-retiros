import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { LoginView } from '../components/LoginView';
import { Navbar } from '../components/Navbar';
import { ParentPortal } from '../components/Parent/ParentPortal';
import { ParentHeader } from '../components/Parent/ParentHeader';
import { HomeTab } from '../components/Parent/HomeTab';
import { PaymentsTab } from '../components/Parent/PaymentsTab';
import { AttendanceTab } from '../components/Parent/AttendanceTab';
import { MakeupClassModal } from '../components/Parent/MakeupClassModal';
import { PickupsView } from '../components/Admin/PickupsView';
import { Student, AdminUser, AttendanceRecord } from '../types';
import { studentAttendsShift } from '../utils/plans';

describe('Frontend Component Unit & Integration Tests', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  describe('LoginView Component', () => {
    it('renders input for DNI and submits login request', async () => {
      const mockLoginSuccess = vi.fn();
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          type: 'ADMIN',
          user: { id: 'admin-1', dni: '90000001', fullName: 'Super Admin', role: 'SUPER_ADMIN' },
        }),
        text: async () =>
          JSON.stringify({
            type: 'ADMIN',
            user: { id: 'admin-1', dni: '90000001', fullName: 'Super Admin', role: 'SUPER_ADMIN' },
          }),
      });

      render(<LoginView onLoginSuccess={mockLoginSuccess} />);

      const input = screen.getByPlaceholderText(/ingresá el dni/i);
      const submitBtn = screen.getByRole('button', { name: /ingresar/i });

      fireEvent.change(input, { target: { value: '90000001' } });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(global.fetch).toHaveBeenCalledWith('/api/auth/login', expect.any(Object));
        expect(mockLoginSuccess).toHaveBeenCalledWith({
          type: 'ADMIN',
          user: { id: 'admin-1', dni: '90000001', fullName: 'Super Admin', role: 'SUPER_ADMIN' },
        });
      });
    });

    it('shows error toast when login fails with invalid DNI', async () => {
      const mockLoginSuccess = vi.fn();
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        json: async () => ({ error: 'DNI no registrado en el sistema' }),
        text: async () => JSON.stringify({ error: 'DNI no registrado en el sistema' }),
      });

      render(<LoginView onLoginSuccess={mockLoginSuccess} />);

      const input = screen.getByPlaceholderText(/ingresá el dni/i);
      const submitBtn = screen.getByRole('button', { name: /ingresar/i });

      fireEvent.change(input, { target: { value: '00000000' } });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(screen.getByText(/dni no registrado en el sistema/i)).toBeInTheDocument();
      });
    });
  });

  describe('Navbar Component', () => {
    const mockUser: AdminUser = {
      id: 'admin-1',
      dni: '90000001',
      fullName: 'Docente Test',
      role: 'SUPER_ADMIN',
      permissions: { canAttendance: true, canPickups: true, canHistory: true },
    };

    it('renders active tabs and handles logout click', () => {
      const setActiveTab = vi.fn();
      const onLogout = vi.fn();

      render(
        <Navbar
          user={mockUser}
          activeTab="attendance"
          setActiveTab={setActiveTab}
          onLogout={onLogout}
        />
      );

      expect(screen.getByText(/Docente Test/i)).toBeInTheDocument();

      const logoutBtn = screen.getByRole('button', { name: /salir/i });
      fireEvent.click(logoutBtn);
      expect(onLogout).toHaveBeenCalledTimes(1);
    });
  });

  describe('ParentPortal Component', () => {
    const today = new Date();
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const currentMonthStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;

    const mockStudent: Student & { attendances: any[] } = {
      id: 's-1',
      dni: '12345678',
      firstName: 'Alumna',
      lastName: 'Prueba',
      shift: 'MARTES Y JUEVES 17:00 A 19:00',
      authorizedPeople: [{ id: 'p-1', studentId: 's-1', fullName: 'Mama Test', dni: '99999999', relationship: 'Madre', phone: '12345' }],
      attendances: [
        {
          id: 'att-1',
          studentId: 's-1',
          date: todayStr,
          status: 'PRESENT',
          timeIn: '17:05',
          isMakeup: false,
        },
        {
          id: 'att-2',
          studentId: 's-1',
          date: '2026-10-20',
          status: 'PRESENT',
          timeIn: '17:00',
        },
        {
          id: 'att-3',
          studentId: 's-1',
          date: `${currentMonthStr}-03`,
          status: 'ABSENT',
        },
      ],
    };

    it('displays student profile with app logo, fees, notice with profesora Victoria and no whatsapp button', async () => {
      const onLogout = vi.fn();
      global.fetch = vi.fn().mockImplementation((url: string) => {
        if (url.includes('/api/payments/concepts')) {
          return Promise.resolve({
            ok: true,
            json: async () => [{ id: 'c1', name: 'Cuota Mensual', amount: 22000, isActive: true }],
          });
        }
        if (url.includes('/api/payments')) {
          return Promise.resolve({
            ok: true,
            json: async () => [
              {
                id: 'pay-1',
                studentId: 's-1',
                month: currentMonthStr,
                amount: 22000,
                expectedAmount: 22000,
                paymentMethod: 'TRANSFER',
                paidAt: '2026-11-02T10:00:00Z',
                notes: 'Pago con excedente de $3.000 acreditado a Diciembre 2026.',
              },
              {
                id: 'pay-surplus',
                studentId: 's-1',
                month: '2026-12',
                amount: 3000,
                expectedAmount: 22000,
                paymentMethod: 'TRANSFER',
                paidAt: '2026-11-02T10:00:00Z',
                notes: '[ORIGIN:pay-1] Excedente acreditado del pago de 2026-11',
              },
              {
                id: 'pay-2',
                studentId: 's-1',
                month: '2026-10',
                amount: 22000,
                paymentMethod: 'CASH',
                paidAt: '2026-10-05T10:00:00Z',
              },
            ],
          });
        }
        return Promise.resolve({ ok: true, json: async () => [] });
      });

      render(<ParentPortal student={mockStudent} onLogout={onLogout} />);

      // Verificar logo oficial de la app
      const logoImg = screen.getByAltText(/vulpiare logo/i);
      expect(logoImg).toBeInTheDocument();
      expect(logoImg).toHaveAttribute('src', '/vulpiare_logo.png');

      expect(screen.getAllByText(/Alumna/i).length).toBeGreaterThan(0);
      expect(screen.getByText(/Prueba/i)).toBeInTheDocument();
      expect(screen.getAllByText(/MARTES Y JUEVES 17:00 A 19:00/i).length).toBeGreaterThan(0);
      expect(screen.getByText(/¡PRESENTE en clase!/i)).toBeInTheDocument();

      // Verificar métricas del mes en Inicio
      expect(screen.getByText(/Clases del mes/i)).toBeInTheDocument();
      expect(screen.getAllByText(/Para recuperar/i)[0]).toBeInTheDocument();

      // Navegar a la pestaña Pagos mediante el BottomNav
      const pagosTabBtn = screen.getByRole('button', { name: /pestaña pagos/i });
      fireEvent.click(pagosTabBtn);

      // Verificar estado de cuenta y cuotas en la pestaña Pagos
      await waitFor(() => {
        expect(screen.getAllByText(/Pagado|Cuota al día/i).length).toBeGreaterThan(0);
        expect(screen.getByText(/Estado de Cuenta y Cuotas/i)).toBeInTheDocument();
        expect(screen.getByText(/comunicate con la profesora Victoria/i)).toBeInTheDocument();
        // Verificar que en el historial aparecen TANTO Noviembre como Diciembre (excedente)
        expect(screen.getAllByText(/Noviembre.*2026/i).length).toBeGreaterThan(0);
        expect(screen.getAllByText(/Diciembre.*2026/i).length).toBeGreaterThan(0);
      });

      // Verificar que NO existe botón de WhatsApp ni secretaría
      expect(screen.queryByText(/Secretaría Vulpiare/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/Atención a familias/i)).not.toBeInTheDocument();
    });

    it('muestra recuadro rojo de meses previos adeudados arriba del período en curso en Pagos', async () => {
      const onLogout = vi.fn();
      global.fetch = vi.fn().mockImplementation((url: string) => {
        if (url.includes('/api/payments/concepts')) {
          return Promise.resolve({
            ok: true,
            json: async () => [{ id: 'c1', name: 'Cuota Mensual', amount: 40000, isActive: true }],
          });
        }
        if (url.includes('/api/payments')) {
          return Promise.resolve({
            ok: true,
            json: async () => [],
          });
        }
        return Promise.resolve({ ok: true, json: async () => [] });
      });

      const studentWithDebt = {
        ...mockStudent,
        plan: 'TRES_VECES',
        monthlyFee: 40000,
        createdAt: '2026-10-05T02:01:54.872Z',
      };

      render(<ParentPortal student={studentWithDebt} onLogout={onLogout} />);

      const pagosTabBtn = screen.getByRole('button', { name: /pestaña pagos/i });
      fireEvent.click(pagosTabBtn);

      await waitFor(() => {
        const alertBox = screen.getByRole('alert', { name: /meses previos adeudados/i });
        expect(alertBox).toBeInTheDocument();
        expect(alertBox).toHaveTextContent(/Adeuda mes/i);
        expect(alertBox).toHaveTextContent(/Noviembre.*2026/i);
        expect(alertBox).toHaveTextContent(/\$44\.000/);
        expect(alertBox).toHaveTextContent(/Total adeudado hasta la fecha/i);
      });
    });

    it('switches between bottom navigation tabs (Inicio, Pagos, Asistencias) and opens makeup modal', async () => {
      const onLogout = vi.fn();
      global.fetch = vi.fn().mockImplementation((url: string) => {
        if (url.includes('/api/payments/concepts')) {
          return Promise.resolve({
            ok: true,
            json: async () => [{ id: 'c1', name: 'Cuota Mensual', amount: 22000, isActive: true }],
          });
        }
        if (url.includes('/api/payments')) {
          return Promise.resolve({
            ok: true,
            json: async () => [
              { id: 'p1', studentId: 's-1', month: '2026-10', amount: 22000, paymentMethod: 'CASH' },
            ],
          });
        }
        return Promise.resolve({ ok: true, json: async () => [] });
      });

      render(<ParentPortal student={mockStudent} onLogout={onLogout} />);

      // 1. En Inicio: está la tarjeta grande de perfil y estado de la clase
      expect(screen.getByText(/Estado de la clase de hoy/i)).toBeInTheDocument();
      expect(screen.getByText(/DNI Alumna:/i)).toBeInTheDocument();

      // 2. Cambiar a Asistencias con BottomNav
      const asistenciasTabBtn = screen.getByRole('button', { name: /pestaña asistencias/i });
      fireEvent.click(asistenciasTabBtn);

      expect(screen.getByText(/Historial de Asistencias/i)).toBeInTheDocument();
      // En Asistencias NO debe renderizarse la tarjeta grande de perfil
      expect(screen.queryByText(/DNI Alumna:/i)).not.toBeInTheDocument();

      // 3. Abrir modal de recuperar clase
      const recuperarBtn = screen.getByRole('button', { name: /recuperar clase/i });
      fireEvent.click(recuperarBtn);

      expect(screen.getByText(/Paso 1: ¿A qué horario vas a asistir?/i)).toBeInTheDocument();
      expect(screen.getByText(/Paso 2: ¿Qué día vas a ir?/i)).toBeInTheDocument();

      // Cerrar modal
      const closeBtn = screen.getByRole('button', { name: /^cancelar$/i });
      fireEvent.click(closeBtn);

      // 4. Volver a Inicio
      const inicioTabBtn = screen.getByRole('button', { name: /pestaña inicio/i });
      fireEvent.click(inicioTabBtn);

      expect(screen.getByText(/Estado de la clase de hoy/i)).toBeInTheDocument();
      expect(screen.getByText(/DNI Alumna:/i)).toBeInTheDocument();
    });

    it('cancels makeup class using custom modal, restores quota to 1, removes from home, and syncs session', async () => {
      const studentWithMakeup: Student & { attendances: AttendanceRecord[] } = {
        ...mockStudent,
        attendances: [
          {
            id: 'att-absent-1',
            studentId: 'student-test-1',
            date: `${currentMonthStr}-03`,
            shift: 'MARTES Y JUEVES 17:00 A 19:00',
            status: 'ABSENT',
            isMakeup: false,
          },
          {
            id: 'makeup-rec-1',
            studentId: 'student-test-1',
            date: `${currentMonthStr}-04`,
            shift: 'Lunes y miércoles de 8 a 10',
            makeupShift: 'Lunes y miércoles de 8 a 10',
            status: 'PENDING',
            isMakeup: true,
          },
        ],
      };

      localStorage.setItem('vulpiare_session_active', JSON.stringify({ type: 'PARENT', student: studentWithMakeup }));

      global.fetch = vi.fn().mockImplementation((url: string, opts?: any) => {
        if (opts?.method === 'DELETE' && url.includes('/api/attendance/makeup-request/makeup-rec-1')) {
          return Promise.resolve({
            ok: true,
            json: async () => ({ success: true, message: 'Clase de recuperación cancelada.' }),
          });
        }
        if (url.includes('/api/attendance/student/')) {
          return Promise.resolve({
            ok: true,
            json: async () => [
              {
                id: 'att-absent-1',
                studentId: 'student-test-1',
                date: `${currentMonthStr}-03`,
                shift: 'MARTES Y JUEVES 17:00 A 19:00',
                status: 'ABSENT',
                isMakeup: false,
              },
            ],
          });
        }
        return Promise.resolve({ ok: true, json: async () => [] });
      });

      render(<ParentPortal student={studentWithMakeup} onLogout={vi.fn()} />);

      // Verificar que inicialmente muestra que tiene un recuperatorio agendado
      expect(screen.getAllByText(/Recuperatorio Agendado/i)[0]).toBeInTheDocument();

      // Hacer clic en Cancelar / Cambiar
      const cancelBtn = screen.getByRole('button', { name: /cancelar \/ cambiar/i });
      fireEvent.click(cancelBtn);

      // Verificar que se abre el modal personalizado (NO window.confirm)
      expect(screen.getByText(/¿Cancelar clase de recuperación\?/i)).toBeInTheDocument();
      expect(screen.getByText(/tu cupo volverá a quedar disponible/i)).toBeInTheDocument();

      // Confirmar cancelación en el modal
      const confirmBtn = screen.getByRole('button', { name: /sí, cancelar/i });
      fireEvent.click(confirmBtn);

      // Esperar a que se procese
      await waitFor(() => {
        // Verificar que el toast aparece
        expect(screen.getByText(/Clase de recuperación cancelada exitosamente/i)).toBeInTheDocument();
        // Verificar que el botón de recuperar vuelve con 1 disponible
        expect(screen.getByText(/Recuperar una clase \(1 disponible\)/i)).toBeInTheDocument();
      });

      // Verificar que localStorage se sincronizó
      const saved = JSON.parse(localStorage.getItem('vulpiare_session_active') || '{}');
      expect(saved.student.attendances.find((a: any) => a.id === 'makeup-rec-1')).toBeUndefined();
    });
  });
  describe('AttendanceTab Component', () => {
    const mockStudent: Student = {
      id: 'student-test-1',
      dni: '12345678',
      firstName: 'Alumna',
      lastName: 'Prueba',
      shift: 'MARTES Y JUEVES 17:00 A 19:00',
      status: 'ACTIVE',
      phone: '11223344',
      authorizedPeople: [],
    };

    it('renders disabled button when toRecoverClasses is 0', () => {
      render(
        <AttendanceTab
          student={mockStudent}
          sortedAttendances={[]}
          formatDateNice={(d) => d}
          onOpenMakeupModal={vi.fn()}
          toRecoverClasses={0}
          hasPendingMakeup={false}
        />
      );

      const button = screen.getByRole('button', { name: /sin clases a recuperar \(0\)/i });
      expect(button).toBeDisabled();
    });

    it('renders disabled button when hasPendingMakeup is true', () => {
      render(
        <AttendanceTab
          student={mockStudent}
          sortedAttendances={[]}
          formatDateNice={(d) => d}
          onOpenMakeupModal={vi.fn()}
          toRecoverClasses={1}
          hasPendingMakeup={true}
        />
      );

      const button = screen.getByRole('button', { name: /recuperatorio ya agendado/i });
      expect(button).toBeDisabled();
    });

    it('renders enabled button when toRecoverClasses > 0 and no pending makeup', () => {
      const onOpen = vi.fn();
      render(
        <AttendanceTab
          student={mockStudent}
          sortedAttendances={[]}
          formatDateNice={(d) => d}
          onOpenMakeupModal={onOpen}
          toRecoverClasses={2}
          hasPendingMakeup={false}
        />
      );

      const button = screen.getByRole('button', { name: /recuperar clase \(2\)/i });
      expect(button).not.toBeDisabled();
      fireEvent.click(button);
      expect(onOpen).toHaveBeenCalled();
    });

    it('renders makeup classes inline inside attendance cards (without top summary box) and supports cancel button', () => {
      const onCancel = vi.fn();
      const attendances = [
        {
          id: 'makeup-1',
          studentId: 'student-test-1',
          date: '2026-11-05',
          shift: 'JUEVES 18:00',
          makeupShift: 'JUEVES 18:00',
          status: 'PENDING' as const,
          isMakeup: true,
        },
        {
          id: 'makeup-2',
          studentId: 'student-test-1',
          date: '2026-10-20',
          shift: 'MARTES 17:00',
          makeupShift: 'MARTES 17:00',
          status: 'PRESENT' as const,
          isMakeup: true,
        },
        {
          id: 'regular-1',
          studentId: 'student-test-1',
          date: '2026-10-15',
          shift: 'JUEVES 17:00',
          status: 'PRESENT' as const,
          isMakeup: false,
        },
      ];

      render(
        <AttendanceTab
          student={mockStudent}
          sortedAttendances={attendances}
          formatDateNice={(d) => d}
          onOpenMakeupModal={vi.fn()}
          onCancelMakeup={onCancel}
          toRecoverClasses={0}
          hasPendingMakeup={true}
        />
      );

      expect(screen.queryByRole('heading', { name: /clases de recuperación agendadas/i })).not.toBeInTheDocument();
      expect(screen.getAllByText(/Clase de Recuperación Agendada/i)).toHaveLength(2);
      expect(screen.getByText(/Recuperatorio Agendado \(Pendiente\)/i)).toBeInTheDocument();

      const cancelBtn = screen.getByRole('button', { name: /cancelar \/ cambiar fecha/i });
      fireEvent.click(cancelBtn);
      expect(onCancel).toHaveBeenCalledWith('makeup-1');
    });
  });

  describe('PickupsView Component & Otro Adulto Flow', () => {
    const mockAdmin: AdminUser = {
      id: 'admin-1',
      dni: '90000001',
      fullName: 'Victoria Profe',
      role: 'SUPER_ADMIN',
      permissions: { canAttendance: true, canPickups: true, canHistory: true },
    };

    it('opens modal when selecting Otro adulto and submits pickup with newAuthorizedPerson', async () => {
      global.fetch = vi.fn().mockImplementation((url: string, opts?: any) => {
        if (url.includes('/api/attendance/today')) {
          return Promise.resolve({
            ok: true,
            json: async () => ({
              date: '2026-11-02',
              shift: 'Lunes y miércoles de 8 a 10',
              todayDayName: 'Lunes',
              students: [
                {
                  student: {
                    id: 's-1',
                    firstName: 'Lucía',
                    lastName: 'Martínez',
                    dni: '45123456',
                    shift: 'Lunes y miércoles de 8 a 10',
                    authorizedPeople: [
                      { id: 'ap-1', studentId: 's-1', fullName: 'Carlos Martínez', relationship: 'Padre', dni: '22111333' },
                    ],
                  },
                  attendanceId: 'att-1',
                  status: 'PRESENT',
                  pickups: [],
                },
              ],
            }),
          });
        }
        if (url.includes('/api/pickups') && opts?.method === 'POST') {
          return Promise.resolve({
            ok: true,
            json: async () => ({
              id: 'pk-new',
              attendanceId: 'att-1',
              pickupTime: new Date().toISOString(),
              authorizedPerson: { id: 'ap-new', fullName: 'Marta Gómez', relationship: 'Tía', dni: '28123456' },
            }),
          });
        }
        return Promise.resolve({ ok: true, json: async () => ({}) });
      });

      render(<PickupsView shift="Lunes y miércoles de 8 a 10" user={mockAdmin} />);

      await waitFor(() => {
        expect(screen.getByText(/Lucía Martínez/i)).toBeInTheDocument();
      });

      // Find the select for authorized person and select OTHER
      const selects = screen.getAllByRole('combobox');
      const authorizedSelect = selects[selects.length - 1];
      expect(screen.getByText(/➕ Otro adulto/i)).toBeInTheDocument();

      fireEvent.change(authorizedSelect, { target: { value: 'OTHER' } });

      // Modal should be visible
      await waitFor(() => {
        expect(screen.getByText(/Registrar Retiro/i)).toBeInTheDocument();
        expect(screen.getByText(/Otro adulto responsable/i)).toBeInTheDocument();
      });

      // Fill in modal inputs
      const nameInput = screen.getByPlaceholderText(/Ej: Laura Gómez/i);
      const relationshipInput = screen.getByPlaceholderText(/Ej: Tía, Abuela/i);
      const dniInput = screen.getByPlaceholderText(/Ej: 32456789/i);

      fireEvent.change(nameInput, { target: { value: 'Marta Gómez' } });
      fireEvent.change(relationshipInput, { target: { value: 'Tía' } });
      fireEvent.change(dniInput, { target: { value: '28123456' } });

      const submitBtn = screen.getByRole('button', { name: /^confirmar retiro$/i });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(global.fetch).toHaveBeenCalledWith(
          '/api/pickups',
          expect.objectContaining({
            method: 'POST',
            body: expect.stringContaining('Marta Gómez'),
          })
        );
      });
    });
  });

  describe('Makeup disabled for 16:45 a 18 shift', () => {
    const now = new Date();
    const currentMonthStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    const student1645: Student & { attendances: AttendanceRecord[] } = {
      id: 'student-1645',
      dni: '50111222',
      firstName: 'Emma',
      lastName: 'Peque',
      shift: 'Lunes, miércoles y viernes de 16:45 a 18',
      plan: 'DOS_VECES',
      schedule: [
        { day: 'LUNES', shift: 'Lunes, miércoles y viernes de 16:45 a 18' },
        { day: 'MIERCOLES', shift: 'Lunes, miércoles y viernes de 16:45 a 18' },
      ],
      status: 'ACTIVE',
      authorizedPeople: [],
      attendances: [
        {
          id: 'abs-1645',
          studentId: 'student-1645',
          date: `${currentMonthStr}-02`,
          shift: 'Lunes, miércoles y viernes de 16:45 a 18',
          status: 'ABSENT',
          isMakeup: false,
        },
      ],
    };

    it('hides all makeup metrics, notice, and button in HomeTab for 16:45 a 18 students', () => {
      render(
        <HomeTab
          student={student1645}
          mostRecentRecord={null}
          isTodayClass={false}
          formatDateNice={(d) => d}
          onSelectTab={vi.fn()}
          onOpenMakeupModal={vi.fn()}
        />
      );

      expect(screen.getByText(/Clases del mes/i)).toBeInTheDocument();
      expect(screen.getByText(/Asistidas/i)).toBeInTheDocument();
      expect(screen.queryByText(/Para recuperar/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/Las clases ausentes se pueden recuperar/i)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /recuperar una clase/i })).not.toBeInTheDocument();
    });

    it('hides the makeup button in AttendanceTab for 16:45 a 18 students', () => {
      render(
        <AttendanceTab
          student={student1645}
          sortedAttendances={student1645.attendances}
          formatDateNice={(d) => d}
          onOpenMakeupModal={vi.fn()}
          toRecoverClasses={1}
          hasPendingMakeup={false}
        />
      );

      expect(screen.queryByRole('button', { name: /recuperar clase/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /sin clases a recuperar/i })).not.toBeInTheDocument();
    });

    it('does not render MakeupClassModal for 16:45 a 18 students and excludes 16:45 a 18 as target for other shifts', () => {
      const { container } = render(
        <MakeupClassModal
          isOpen={true}
          onClose={vi.fn()}
          student={student1645}
          onSuccess={vi.fn()}
        />
      );
      expect(container).toBeEmptyDOMElement();

      const otherShiftStudent: Student & { attendances: AttendanceRecord[] } = {
        ...student1645,
        id: 'student-1730',
        shift: 'Lunes, miércoles y viernes de 17:30 a 19',
        schedule: [
          { day: 'LUNES', shift: 'Lunes, miércoles y viernes de 17:30 a 19' },
          { day: 'MIERCOLES', shift: 'Lunes, miércoles y viernes de 17:30 a 19' },
        ],
      };

      render(
        <MakeupClassModal
          isOpen={true}
          onClose={vi.fn()}
          student={otherShiftStudent}
          onSuccess={vi.fn()}
        />
      );

      expect(screen.getByText(/Lunes, miércoles y viernes de 17:30 a 19/i)).toBeInTheDocument();
      expect(screen.getByText(/Martes y Jueves de 16 a 18/i)).toBeInTheDocument();
      expect(screen.queryByText(/16:45 a 18/i)).not.toBeInTheDocument();
    });
  });

  describe('PaymentsTab Component', () => {
    it('displays transfer alias victoria.benetto.mp below Monto Abonado', () => {
      const mockStudent: Student = {
        id: 'student-pay-1',
        dni: '55222333',
        firstName: 'Ticiana',
        lastName: 'Lopez',
        shift: 'Lunes, miércoles y viernes de 17:30 a 19',
        status: 'ACTIVE',
        authorizedPeople: [],
      };

      render(
        <PaymentsTab
          student={mockStudent}
          payments={[]}
          monthSummaries={[]}
          currentStatusInfo={{
            status: 'PENDING',
            label: 'Pendiente',
            badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
            icon: () => null,
          }}
          currentExpectedFee={40000}
          currentMonthPaid={0}
          currentRemainingDebt={40000}
          currentMonthSurplusChild={null}
          currentMonthConcept="Cuota Mensual Regular"
          currentMonthReceipt={null}
          latestCurrentPayment={null}
          nextMonthFormatted="Enero de 2027"
          onViewReceipt={vi.fn()}
          formatMonthNice={(m) => m}
          formatDateNice={(d) => d}
        />
      );

      expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent(/^Cuota Mensual$/);
      expect(screen.getByText(/Cuota Mensual Regular:/i)).toBeInTheDocument();
      expect(screen.getByText(/Monto Abonado/i)).toBeInTheDocument();
      expect(screen.getByText(/Alias para transferencias/i)).toBeInTheDocument();
      expect(screen.getByText('victoria.benetto.mp')).toBeInTheDocument();
    });
  });

  describe('Mobile UX & Safe Area Fixes', () => {
    it('ParentHeader applies safe-area top padding so Dynamic Island does not cover Salir button', () => {
      const { container } = render(
        <ParentHeader todayFormatted="Sábado, 5 De Diciembre" onLogout={vi.fn()} />
      );
      const header = container.querySelector('header');
      expect(header?.className).toContain('pt-[env(safe-area-inset-top)]');
      expect(screen.getByRole('button', { name: /cerrar sesión/i })).toBeInTheDocument();
    });

    it('PickupsView search input shows clear X button when typing and clears text on click', async () => {
      const mockAdmin: AdminUser = {
        id: 'admin-1',
        dni: '90000001',
        fullName: 'Victoria',
        role: 'SUPER_ADMIN',
        permissions: { canAttendance: true, canPickups: true, canHistory: true },
      };

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ date: '2026-12-05', shift: 'Lunes y miércoles de 8 a 10', students: [] }),
      });

      render(<PickupsView shift="Lunes y miércoles de 8 a 10" user={mockAdmin} />);

      const searchInput = await screen.findByPlaceholderText(/Buscar alumna presente por nombre o DNI/i);
      expect(screen.queryByRole('button', { name: /limpiar búsqueda/i })).not.toBeInTheDocument();

      fireEvent.change(searchInput, { target: { value: 'Ticiana' } });
      expect(searchInput).toHaveValue('Ticiana');

      const clearBtn = screen.getByRole('button', { name: /limpiar búsqueda/i });
      fireEvent.click(clearBtn);
      expect(searchInput).toHaveValue('');
      expect(screen.queryByRole('button', { name: /limpiar búsqueda/i })).not.toBeInTheDocument();
    });

    it('AttendanceTab filters history by month/year dropdown formatted like Dic - 2026 and Ene - 2027', () => {
      const mockStudent: Student = {
        id: 'student-hist-1',
        dni: '55111222',
        firstName: 'Emma',
        lastName: 'López',
        shift: 'Lunes, miércoles y viernes de 16:45 a 18',
        status: 'ACTIVE',
        authorizedPeople: [],
      };
      const records: AttendanceRecord[] = [
        { id: 'r1', studentId: 'student-hist-1', date: '2027-01-06', status: 'PRESENT', isMakeup: false },
        { id: 'r2', studentId: 'student-hist-1', date: '2026-12-04', status: 'PRESENT', isMakeup: false },
        { id: 'r3', studentId: 'student-hist-1', date: '2026-11-30', status: 'ABSENT', isMakeup: false },
      ];

      render(
        <AttendanceTab
          student={mockStudent}
          sortedAttendances={records}
          formatDateNice={(d) => d}
          onOpenMakeupModal={vi.fn()}
        />
      );

      const select = screen.getByLabelText(/filtrar asistencias por mes y año/i);
      expect(screen.getByRole('option', { name: 'Todos los meses' })).toBeInTheDocument();
      expect(screen.getByRole('option', { name: 'Ene - 2027' })).toBeInTheDocument();
      expect(screen.getByRole('option', { name: 'Dic - 2026' })).toBeInTheDocument();
      expect(screen.getByRole('option', { name: 'Nov - 2026' })).toBeInTheDocument();

      // Título limpio sin paréntesis con contador
      expect(screen.getByRole('heading', { name: /^Historial de Asistencias$/i })).toBeInTheDocument();
      expect(screen.getByText('2027-01-06')).toBeInTheDocument();
      expect(screen.getByText('2026-12-04')).toBeInTheDocument();
      expect(screen.getByText('2026-11-30')).toBeInTheDocument();

      // Filtrar por Dic - 2026
      fireEvent.change(select, { target: { value: '2026-12' } });
      expect(screen.getByText('2026-12-04')).toBeInTheDocument();
      expect(screen.queryByText('2027-01-06')).not.toBeInTheDocument();
      expect(screen.queryByText('2026-11-30')).not.toBeInTheDocument();

      // Volver a todos los meses
      fireEvent.change(select, { target: { value: 'ALL' } });
      expect(screen.getByText('2027-01-06')).toBeInTheDocument();
      expect(screen.getByText('2026-11-30')).toBeInTheDocument();
    });

    it('HomeTab allows recovering absences from the last 30 days and ignores older ones', () => {
      const daysAgoStr = (days: number) => {
        const d = new Date();
        d.setDate(d.getDate() - days);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      };

      const studentRolling: Student & { attendances: AttendanceRecord[] } = {
        id: 'student-30d',
        dni: '48123456',
        firstName: 'Lucía',
        lastName: 'Ventana30',
        shift: 'Lunes, miércoles y viernes de 17:30 a 19',
        status: 'ACTIVE',
        authorizedPeople: [],
        attendances: [
          { id: 'abs-recent', studentId: 'student-30d', date: daysAgoStr(20), status: 'ABSENT', isMakeup: false },
          { id: 'abs-old', studentId: 'student-30d', date: daysAgoStr(35), status: 'ABSENT', isMakeup: false },
        ],
      };

      render(
        <HomeTab
          student={studentRolling}
          mostRecentRecord={null}
          isTodayClass={false}
          formatDateNice={(d) => d}
          onSelectTab={vi.fn()}
          onOpenMakeupModal={vi.fn()}
        />
      );

      // Solo la ausencia de hace 20 días cuenta (la de hace 35 días venció al superar los 30 días)
      expect(screen.getByRole('button', { name: /recuperar una clase \(1 disponible\)/i })).toBeInTheDocument();
      expect(screen.getByText(/últimos 30 días corridos/i)).toBeInTheDocument();
      expect(screen.getAllByText(/Lunes, miércoles y viernes de 17:30 a 19 hs\./i).length).toBeGreaterThanOrEqual(1);
    });

    it('ParentPortal scrolls back to top when switching or re-tapping bottom navigation tabs', () => {
      const scrollToSpy = vi.fn();
      window.scrollTo = scrollToSpy;

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => [],
      });

      const mockStudent: Student & { attendances: AttendanceRecord[] } = {
        id: 'student-scroll-1',
        dni: '55111222',
        firstName: 'Emma',
        lastName: 'López',
        shift: 'Lunes, miércoles y viernes de 16:45 a 18',
        status: 'ACTIVE',
        termsAcceptedAt: new Date().toISOString(),
        termsVersion: '2026.11',
        authorizedPeople: [],
        attendances: [],
      };

      render(<ParentPortal student={mockStudent} onLogout={vi.fn()} />);

      fireEvent.click(screen.getByRole('button', { name: /pestaña pagos/i }));
      expect(scrollToSpy).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });

      fireEvent.click(screen.getByRole('button', { name: /pestaña pagos/i }));
      expect(scrollToSpy).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });

      fireEvent.click(screen.getByRole('button', { name: /pestaña asistencias/i }));
      expect(scrollToSpy).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });
    });

    it('studentAttendsShift matches students by selected shift on Saturdays/non-habitual days', () => {
      const targetShift = 'Lunes, miércoles y viernes de 16:45 a 18';
      const otherShift = 'Martes y Jueves de 16 a 18';
      const saturday = '2026-12-05';

      // Con cronograma habitual de lunes y miércoles -> coincide el sábado para su turno
      expect(
        studentAttendsShift(
          {
            shift: targetShift,
            schedule: [
              { day: 'LUNES', shift: targetShift },
              { day: 'MIERCOLES', shift: targetShift },
            ],
          },
          targetShift,
          saturday
        )
      ).toBe(true);

      // Sin cronograma (legado) -> coincide el sábado para su turno
      expect(studentAttendsShift({ shift: targetShift }, targetShift, saturday)).toBe(true);

      // Alumna de otro turno -> NO coincide
      expect(
        studentAttendsShift(
          {
            shift: otherShift,
            schedule: [{ day: 'MARTES', shift: otherShift }],
          },
          targetShift,
          saturday
        )
      ).toBe(false);
    });

    it('ParentPortal hydrates createdAt from /api/students/:id so a student enrolled this month never sees prior-month debt', async () => {
      const now = new Date();
      const currentMonthStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      const createdThisMonthIso = new Date(now.getFullYear(), now.getMonth(), 2, 14, 0, 0).toISOString();

      // Sesión previa en localStorage SIN createdAt (escenario real del hotfix)
      const cachedStudent: Student & { attendances: AttendanceRecord[] } = {
        id: 'student-new-dec',
        dni: '54999888',
        firstName: 'Sofía',
        lastName: 'NuevaDiciembre',
        shift: 'Lunes y miércoles de 8 a 10',
        plan: 'DOS_VECES',
        monthlyFee: 37000,
        status: 'ACTIVE',
        termsAcceptedAt: createdThisMonthIso,
        termsVersion: '2026.11',
        authorizedPeople: [],
        attendances: [],
      };
      localStorage.setItem('vulpiare_session_active', JSON.stringify({ type: 'PARENT', student: cachedStudent }));

      global.fetch = vi.fn().mockImplementation((url: string) => {
        if (url.includes('/api/students/student-new-dec')) {
          return Promise.resolve({
            ok: true,
            json: async () => ({ ...cachedStudent, createdAt: createdThisMonthIso }),
          });
        }
        if (url.includes('/api/payments/concepts')) {
          return Promise.resolve({
            ok: true,
            json: async () => [{ id: 'c1', name: 'Cuota Mensual', amount: 37000, isActive: true }],
          });
        }
        if (url.includes('/api/payments')) {
          return Promise.resolve({
            ok: true,
            json: async () => [
              {
                id: 'pay-dec-1',
                studentId: 'student-new-dec',
                month: currentMonthStr,
                amount: 37000,
                expectedAmount: 37000,
                concept: 'Cuota Mensual',
                paymentMethod: 'TRANSFER',
                paidAt: createdThisMonthIso,
              },
            ],
          });
        }
        return Promise.resolve({ ok: true, json: async () => [] });
      });

      render(<ParentPortal student={cachedStudent} onLogout={vi.fn()} />);

      await waitFor(() => {
        expect(screen.getByText(/Sofía NuevaDiciembre/i)).toBeInTheDocument();
        // Verificar que sincronizó createdAt en localStorage
        const saved = JSON.parse(localStorage.getItem('vulpiare_session_active') || '{}');
        expect(saved.student.createdAt).toBe(createdThisMonthIso);
      });

      // Jamás debe mostrar deuda de meses anteriores ni mencionar Noviembre adeudado
      expect(screen.queryByText(/mes anterior pendiente/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/meses anteriores pendientes/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/Cuota anterior adeudada/i)).not.toBeInTheDocument();
    });
  });
});