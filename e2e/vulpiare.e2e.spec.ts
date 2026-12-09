import { test, expect, Page } from '@playwright/test';

const SHIFT_1645 = 'Lunes, miércoles y viernes de 16:45 a 18';
const SHIFT_1730 = 'Lunes, miércoles y viernes de 17:30 a 19';
const MOCK_JWT = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJzdXBlci1hZG1pbiIsInJvbGUiOiJTVVBFUl9BRE1JTiIsImRuaSI6IjQ0MTIyNTA5IiwiZXhwIjo0MTAyNDQ0ODAwfQ.mock-e2e-sig';

async function stubBrowserApis(page: Page) {
  await page.addInitScript(() => {
    try {
      Object.defineProperty(Notification, 'permission', {
        get: () => 'granted',
        configurable: true,
      });
    } catch {
      // Ignorar si el navegador no permite redefinir Notification.permission
    }
    try {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: () => Promise.resolve() },
        configurable: true,
      });
    } catch {
      // Ignorar si clipboard ya es escribible
    }
  });
}

test.describe('VULPIARE — E2E Critical User Journeys (Mobile 430x932)', () => {
  test('Flujo 1: Familia del turno 16:45 a 18 — Inicio sin recuperatorios, Retiro Confirmado, Pagos/Copiar alias, Filtro Asistencias y Scroll-to-Top', async ({ page }) => {
    await stubBrowserApis(page);

    const emmaStudent = {
      id: 'stu-emma-e2e',
      firstName: 'Emma',
      lastName: 'López',
      dni: '55111222',
      shift: SHIFT_1645,
      status: 'ACTIVE',
      plan: 'TRES_VECES',
      monthlyFee: 40000,
      schedule: [
        { day: 'LUNES', shift: SHIFT_1645 },
        { day: 'MIERCOLES', shift: SHIFT_1645 },
        { day: 'VIERNES', shift: SHIFT_1645 },
      ],
      termsAcceptedAt: '2026-11-05T14:00:00.000Z',
      termsVersion: '2026.11',
      authorizedPeople: [
        { id: 'auth-laura', studentId: 'stu-emma-e2e', fullName: 'Laura Pérez', dni: '34812450', relationship: 'Madre' },
        { id: 'auth-carlos', studentId: 'stu-emma-e2e', fullName: 'Carlos López', dni: '33905120', relationship: 'Padre' },
      ],
      attendances: [
        {
          id: 'att-1',
          studentId: 'stu-emma-e2e',
          date: '2026-12-04',
          shift: SHIFT_1645,
          status: 'PRESENT',
          isMakeup: false,
          createdAt: '2026-12-04T19:50:00.000Z',
          recordedBy: { fullName: 'Victoria' },
          pickups: [
            {
              id: 'pk-1',
              attendanceId: 'att-1',
              authorizedPersonId: 'auth-laura',
              pickupTime: '2026-12-04T21:04:00.000Z',
              authorizedPerson: { id: 'auth-laura', fullName: 'Laura Pérez', dni: '34812450', relationship: 'Madre' },
              recordedBy: { fullName: 'Victoria' },
            },
          ],
        },
        {
          id: 'att-2',
          studentId: 'stu-emma-e2e',
          date: '2026-11-30',
          shift: SHIFT_1645,
          status: 'PRESENT',
          isMakeup: false,
          createdAt: '2026-11-30T19:48:00.000Z',
          recordedBy: { fullName: 'Victoria' },
          pickups: [
            {
              id: 'pk-2',
              attendanceId: 'att-2',
              authorizedPersonId: 'auth-carlos',
              pickupTime: '2026-11-30T21:01:00.000Z',
              authorizedPerson: { id: 'auth-carlos', fullName: 'Carlos López', dni: '33905120', relationship: 'Padre' },
              recordedBy: { fullName: 'Victoria' },
            },
          ],
        },
      ],
    };

    await page.route('**/api/**', async (route) => {
      const url = route.request().url();
      if (url.includes('/api/auth/login')) {
        return route.fulfill({ json: { type: 'PARENT', token: MOCK_JWT, student: emmaStudent } });
      }
      if (url.includes('/api/payments/concepts')) {
        return route.fulfill({ json: [{ id: 'c1', name: 'Cuota Mensual', amount: 40000, isActive: true }] });
      }
      if (url.includes('/api/payments')) {
        return route.fulfill({
          json: [
            {
              id: 'p1',
              studentId: 'stu-emma-e2e',
              month: '2026-12',
              amount: 40000,
              expectedAmount: 40000,
              concept: 'Cuota Mensual',
              paymentMethod: 'TRANSFER',
              paidAt: '2026-12-03T14:20:00.000Z',
              createdAt: '2026-12-03T14:20:00.000Z',
            },
          ],
        });
      }
      if (url.includes('/api/attendance/student/')) {
        return route.fulfill({ json: emmaStudent.attendances });
      }
      return route.fulfill({ json: [] });
    });

    await page.goto('/');
    await page.locator('#dni').fill('55111222');
    await page.getByRole('button', { name: /ingresar/i }).click();

    // 1. Inicio: visible Emma López, Retiro Confirmado (Laura Pérez), SIN recuperatorios
    await expect(page.getByText('Emma López')).toBeVisible();
    await expect(page.getByText(/Retiro Confirmado/i)).toBeVisible();
    await expect(page.getByText(/Laura Pérez/i)).toBeVisible();
    await expect(page.getByText(/Para recuperar/i)).toHaveCount(0);
    await expect(page.getByRole('button', { name: /recuperar una clase/i })).toHaveCount(0);

    // Scrollear hacia abajo antes de cambiar de pestaña para probar scroll-to-top
    await page.evaluate(() => window.scrollTo(0, 500));

    // 2. Pagos: título "Cuota Mensual", alias victoria.benetto.mp y clic en Copiar
    await page.getByRole('button', { name: /pestaña pagos/i }).click();
    const scrollAfterPagos = await page.evaluate(() => window.scrollY);
    expect(scrollAfterPagos).toBe(0);

    await expect(page.getByRole('heading', { level: 3, name: /^Cuota Mensual$/ })).toBeVisible();
    await expect(page.getByText('victoria.benetto.mp')).toBeVisible();
    await page.getByRole('button', { name: /copiar/i }).click();
    await expect(page.getByText(/Copiado/i)).toBeVisible();

    // 3. Asistencias: sin botón de recuperar, título sin paréntesis, retiros diferenciados y filtro por mes/año
    await page.getByRole('button', { name: /pestaña asistencias/i }).click();
    await expect(page.getByRole('heading', { name: /^Historial de Asistencias$/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /recuperar clase/i })).toHaveCount(0);
    await expect(page.getByText(/Retirada por Laura Pérez \(Madre\)/i)).toBeVisible();
    await expect(page.getByText(/Retirada por Carlos López \(Padre\)/i)).toBeVisible();

    const monthFilter = page.getByLabel(/filtrar asistencias por mes y año/i);
    await monthFilter.selectOption('2026-12');
    await expect(page.getByText(/Laura Pérez/i)).toBeVisible();
    await expect(page.getByText(/Carlos López/i)).toHaveCount(0);
  });

  test('Flujo 2: Alumna de otro turno — Modal de Recuperatorio excluye el turno 16:45 a 18', async ({ page }) => {
    await stubBrowserApis(page);

    const twoDaysAgo = new Date();
    twoDaysAgo.setDate(twoDaysAgo.getDate() - 2);
    const recentAbsenceDate = `${twoDaysAgo.getFullYear()}-${String(twoDaysAgo.getMonth() + 1).padStart(2, '0')}-${String(twoDaysAgo.getDate()).padStart(2, '0')}`;

    const ticianaStudent = {
      id: 'stu-tici-e2e',
      firstName: 'Ticiana',
      lastName: 'Lopez',
      dni: '55222333',
      shift: SHIFT_1730,
      status: 'ACTIVE',
      plan: 'DOS_VECES',
      monthlyFee: 37000,
      schedule: [
        { day: 'MIERCOLES', shift: SHIFT_1730 },
        { day: 'VIERNES', shift: SHIFT_1730 },
      ],
      termsAcceptedAt: '2026-11-05T14:00:00.000Z',
      termsVersion: '2026.11',
      authorizedPeople: [],
      attendances: [
        {
          id: 'att-abs-1',
          studentId: 'stu-tici-e2e',
          date: recentAbsenceDate,
          shift: SHIFT_1730,
          status: 'ABSENT',
          isMakeup: false,
        },
      ],
    };

    await page.route('**/api/**', async (route) => {
      const url = route.request().url();
      if (url.includes('/api/auth/login')) {
        return route.fulfill({ json: { type: 'PARENT', token: MOCK_JWT, student: ticianaStudent } });
      }
      if (url.includes('/api/attendance/student/')) {
        return route.fulfill({ json: ticianaStudent.attendances });
      }
      return route.fulfill({ json: [] });
    });

    await page.goto('/');
    await page.locator('#dni').fill('55222333');
    await page.getByRole('button', { name: /ingresar/i }).click();

    await expect(page.getByText('Ticiana Lopez')).toBeVisible();
    await page.getByRole('button', { name: /recuperar una clase \(1 disponible\)/i }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(/Martes y Jueves de 16 a 18/i)).toBeVisible();
    await expect(dialog.getByText(/16:45 a 18/i)).toHaveCount(0);
  });

  test('Flujo 3: SuperAdmin — Login con contraseña, persistencia de JWT, buscador con botón X y cierre de sesión', async ({ page }) => {
    await stubBrowserApis(page);

    let capturedAuthHeader = '';

    await page.route('**/api/**', async (route) => {
      const url = route.request().url();
      const auth = route.request().headers()['authorization'] || '';
      if (auth) capturedAuthHeader = auth;

      if (url.includes('/api/auth/login')) {
        const body = route.request().postDataJSON();
        if (!body.password) {
          return route.fulfill({ json: { type: 'PASSWORD_REQUIRED', fullName: 'Victoria', role: 'SUPER_ADMIN' } });
        }
        return route.fulfill({
          json: {
            type: 'ADMIN',
            token: MOCK_JWT,
            user: {
              id: 'admin-1',
              dni: '99000111',
              fullName: 'Admin Demo',
              role: 'SUPER_ADMIN',
              permissions: { canAttendance: true, canPickups: true, canHistory: true },
            },
          },
        });
      }
      if (url.includes('/api/attendance/today')) {
        return route.fulfill({
          json: {
            date: '2026-12-05',
            shift: SHIFT_1645,
            todayDayName: 'Sábado',
            students: [
              {
                student: {
                  id: 'stu-1',
                  firstName: 'Emma',
                  lastName: 'López',
                  dni: '55111222',
                  shift: SHIFT_1645,
                  status: 'ACTIVE',
                  authorizedPeople: [],
                },
                attendanceId: null,
                status: null,
                date: '2026-12-05',
                recordedBy: null,
                pickups: [],
              },
            ],
            assistants: [],
          },
        });
      }
      if (url.includes('/api/expenses')) {
        return route.fulfill({ json: [] });
      }
      return route.fulfill({ json: [] });
    });

    await page.goto('/');
    await page.locator('#dni').fill('99000111');
    await page.getByRole('button', { name: /ingresar/i }).click();

    await page.locator('input[type="password"]').fill('DemoSuperAdmin#2026');
    await page.getByRole('button', { name: /iniciar sesión|ingresar|entrar/i }).click();

    await expect(page.getByRole('heading', { name: 'Tomar Asistencia' })).toBeVisible();

    // Verificar que el JWT se guardó en localStorage
    const savedSession = await page.evaluate(() => JSON.parse(localStorage.getItem('vulpiare_session_active') || '{}'));
    expect(savedSession.token).toBe(MOCK_JWT);

    // Probar buscador con lupita + botón X de limpieza
    const searchInput = page.getByPlaceholder(/Buscar por nombre de alumna o DNI/i);
    await searchInput.fill('Emma');
    await expect(searchInput).toHaveValue('Emma');
    await page.getByRole('button', { name: /limpiar búsqueda/i }).click();
    await expect(searchInput).toHaveValue('');

    // Navegar a Gastos/Finanzas vía menú o verificar botón Salir visible y funcional
    await page.getByRole('button', { name: /salir/i }).click();
    await expect(page.locator('#dni')).toBeVisible();
    // Si hubo llamadas autenticadas o al menos sesión persistió correctamente
    expect(capturedAuthHeader === '' || capturedAuthHeader === `Bearer ${MOCK_JWT}`).toBe(true);
  });
});
