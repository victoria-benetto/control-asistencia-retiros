import React, { useState, useEffect } from 'react';
import { LoginView } from './components/LoginView';
import { Navbar } from './components/Navbar';
import { AttendanceView } from './components/Admin/AttendanceView';
import { PickupsView } from './components/Admin/PickupsView';
import { StudentManagement } from './components/Admin/StudentManagement';
import { AdminManagement } from './components/Admin/AdminManagement';
import { HistoryView } from './components/Admin/HistoryView';
import { PaymentControlView } from './components/Admin/PaymentControlView';
import { RegisterPaymentView } from './components/Admin/RegisterPaymentView';
import { PaymentConceptsManagement } from './components/Admin/PaymentConceptsManagement';
import { RevenueReportsView } from './components/Admin/RevenueReportsView';
import { FixedExpensesView } from './components/Admin/FixedExpensesView';
import { ParentPortal } from './components/Parent/ParentPortal';
import { LoginResponse, AdminUser, Student, AttendanceRecord, OFFICIAL_SHIFTS } from './types';
import { getDefaultShiftForDate } from './utils/shiftUtils';
import { InstallPwaPrompt } from './components/Common/InstallPwaPrompt';

const SESSION_STORAGE_KEY = 'vulpiare_session_active';

export function App() {
  const [currentUser, setCurrentUser] = useState<AdminUser | null>(null);
  const [parentStudent, setParentStudent] = useState<
    (Student & { attendances: AttendanceRecord[] }) | null
  >(null);

  const [activeTab, setActiveTab] = useState<string>('attendance');
  const [selectedShift, setSelectedShift] = useState<string>(() => getDefaultShiftForDate());
  const [selectedPaymentStudentId, setSelectedPaymentStudentId] = useState<string | undefined>(undefined);
  const [selectedPaymentMonth, setSelectedPaymentMonth] = useState<string | undefined>(undefined);
  const [pendingRecoveryAttendanceId, setPendingRecoveryAttendanceId] = useState<string | null>(null);
  const [pendingRecoveryPickup, setPendingRecoveryPickup] = useState<{
    date?: string;
    shift?: string;
    cancellationId?: string;
  } | null>(null);

  // Restaurar sesión persistente al abrir la aplicación
  useEffect(() => {
    const saved = localStorage.getItem(SESSION_STORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed.type === 'ADMIN' && parsed.user) {
          if (parsed.token) {
            setCurrentUser(parsed.user);
          } else {
            // Sesión antigua sin token JWT firmado: solicitar re-login limpio
            localStorage.removeItem(SESSION_STORAGE_KEY);
          }
        } else if (parsed.type === 'PARENT' && parsed.student) {
          if (parsed.token) {
            setParentStudent(parsed.student);
          } else {
            // Sesión familiar anterior a JWT: solicitar re-ingreso limpio con DNI
            localStorage.removeItem(SESSION_STORAGE_KEY);
          }
        }
      } catch (e) {
        localStorage.removeItem(SESSION_STORAGE_KEY);
      }
    }

    const onSessionExpired = () => {
      setCurrentUser(null);
      setParentStudent(null);
      localStorage.removeItem(SESSION_STORAGE_KEY);
    };
    window.addEventListener('vulpiare:session-expired', onSessionExpired);
    return () => window.removeEventListener('vulpiare:session-expired', onSessionExpired);
  }, []);

  const handleLoginSuccess = (data: LoginResponse) => {
    if (data.type === 'ADMIN' && data.user) {
      setCurrentUser(data.user);
      setParentStudent(null);
      setActiveTab('attendance');
      setSelectedShift(getDefaultShiftForDate());
      localStorage.setItem(
        SESSION_STORAGE_KEY,
        JSON.stringify({ type: 'ADMIN', user: data.user, token: data.token })
      );
    } else if (data.type === 'PARENT' && data.student) {
      setParentStudent(data.student);
      setCurrentUser(null);
      localStorage.setItem(
        SESSION_STORAGE_KEY,
        JSON.stringify({ type: 'PARENT', student: data.student, token: data.token })
      );
    }
  };

  const handleSelectAdminTab = (tab: string) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, behavior: tab === activeTab ? 'smooth' : 'auto' });
    }
  };

  const handleLogout = () => {
    setCurrentUser(null);
    setParentStudent(null);
    localStorage.removeItem(SESSION_STORAGE_KEY);
  };

  // 1. Si no hay sesión iniciada, mostrar Login Único por DNI
  if (!currentUser && !parentStudent) {
    return (
      <>
        <LoginView onLoginSuccess={handleLoginSuccess} />
        <InstallPwaPrompt />
      </>
    );
  }

  // 2. Si el usuario ingresó como Padre/Tutor
  if (parentStudent) {
    return (
      <>
        <ParentPortal student={parentStudent} onLogout={handleLogout} />
        <InstallPwaPrompt />
      </>
    );
  }

  // 3. Si el usuario ingresó como Profesora / Super Admin
  if (currentUser) {
    const isSuperAdmin = currentUser.role === 'SUPER_ADMIN';

    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <Navbar
          user={currentUser}
          activeTab={activeTab}
          setActiveTab={handleSelectAdminTab}
          onLogout={handleLogout}
        />

        <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8">
          {activeTab === 'attendance' && (
            <AttendanceView
              shift={selectedShift}
              user={currentUser}
              onShiftChange={(newShift) => setSelectedShift(newShift)}
              initialRecoveryCancellationId={pendingRecoveryAttendanceId}
              onClearInitialRecovery={() => setPendingRecoveryAttendanceId(null)}
              onNavigateToPickups={(options) => {
                if (options?.shift) setSelectedShift(options.shift);
                if (options) setPendingRecoveryPickup(options);
                handleSelectAdminTab('pickups');
              }}
            />
          )}

          {activeTab === 'pickups' && (
            <PickupsView
              shift={selectedShift}
              user={currentUser}
              onShiftChange={(newShift) => setSelectedShift(newShift)}
              initialDate={pendingRecoveryPickup?.date || null}
              initialRecoveryCancellationId={pendingRecoveryPickup?.cancellationId || null}
              onClearInitialRecovery={() => setPendingRecoveryPickup(null)}
            />
          )}

          {activeTab === 'history' && (
            <HistoryView
              shift={selectedShift}
              user={currentUser}
              onShiftChange={(newShift) => setSelectedShift(newShift)}
              onOpenRecoveryAttendance={(cancellationId) => {
                setPendingRecoveryAttendanceId(cancellationId);
                handleSelectAdminTab('attendance');
              }}
              onOpenRecoveryPickups={(options) => {
                if (options.shift) setSelectedShift(options.shift);
                setPendingRecoveryPickup(options);
                handleSelectAdminTab('pickups');
              }}
            />
          )}

          {/* Módulos Exclusivos Super Admin: Pagos y Gestiones */}
          {activeTab === 'payments' && isSuperAdmin && (
            <PaymentControlView
              user={currentUser}
              onNavigateToRegisterPayment={(studentId, month) => {
                setSelectedPaymentStudentId(studentId);
                setSelectedPaymentMonth(month);
                handleSelectAdminTab('register-payment');
              }}
            />
          )}

          {activeTab === 'register-payment' && isSuperAdmin && (
            <RegisterPaymentView
              user={currentUser}
              preselectedStudentId={selectedPaymentStudentId}
              preselectedMonth={selectedPaymentMonth}
              onBack={() => handleSelectAdminTab('payments')}
            />
          )}

          {activeTab === 'payment-concepts' && isSuperAdmin && (
            <PaymentConceptsManagement user={currentUser} />
          )}

          {activeTab === 'students' && isSuperAdmin && (
            <StudentManagement user={currentUser} />
          )}

          {activeTab === 'teachers' && isSuperAdmin && (
            <AdminManagement user={currentUser} />
          )}

          {activeTab === 'reports' && isSuperAdmin && (
            <RevenueReportsView
              user={currentUser}
              onNavigateToExpenses={() => handleSelectAdminTab('expenses')}
            />
          )}

          {activeTab === 'expenses' && isSuperAdmin && (
            <FixedExpensesView user={currentUser} />
          )}
        </main>
        <InstallPwaPrompt />
      </div>
    );
  }

  return null;
}

export default App;
