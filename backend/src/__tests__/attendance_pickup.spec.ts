import { describe, it, expect } from 'vitest';
import request from 'supertest';
import app from '../index';
import { signAuthToken } from '../utils/auth';

const superAdminAuth = `Bearer ${signAuthToken({
  sub: 'super-admin-victoria-44122509',
  role: 'SUPER_ADMIN',
  dni: '44122509',
  fullName: 'Victoria',
})}`;

describe('Attendance & Pickup Flow Integration Tests', () => {
  it('GET /api/attendance/today returns students list for shift and date', async () => {
    const res = await request(app)
      .get('/api/attendance/today')
      .set('Authorization', superAdminAuth)
      .query({ shift: 'Lunes y miércoles de 8 a 10', date: '2026-10-05' });

    expect(res.status).toBe(200);
    expect(res.body.shift).toBe('Lunes y miércoles de 8 a 10');
    expect(res.body.date).toBe('2026-10-05');
    expect(Array.isArray(res.body.students)).toBe(true);
  });

  it('POST /api/attendance requires studentId and valid status PRESENT/ABSENT', async () => {
    const resInvalid = await request(app)
      .post('/api/attendance')
      .set('Authorization', superAdminAuth)
      .send({ studentId: 'invalid', status: 'INVALID_STATUS' });

    expect(resInvalid.status).toBe(400);
    expect(resInvalid.body.error).toBeDefined();
  });

  it('GET /api/attendance/history returns historical attendance records', async () => {
    const res = await request(app)
      .get('/api/attendance/history')
      .set('Authorization', superAdminAuth)
      .query({ shift: 'Lunes y miércoles de 8 a 10' });

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it('Allows a student to record distinct attendances for two different shifts on the same date', async () => {
    const shift1 = 'Lunes y miércoles de 8 a 10';
    const shift2 = 'Lunes, miércoles y viernes de 17:30 a 19';
    const testDate = '2026-10-10';
    const testDni = `85${Date.now().toString().slice(-6)}`;

    const studentRes = await request(app)
      .post('/api/admin/students')
      .set('Authorization', superAdminAuth)
      .send({
        firstName: 'Doble',
        lastName: 'TurnoTest',
        dni: testDni,
        shift: shift1,
        status: 'ACTIVE',
      });
    expect(studentRes.status).toBe(201);
    const targetStudentId = studentRes.body.id;

    try {
      // 1. Mark attendance for shift 1
      const res1 = await request(app)
        .post('/api/attendance')
        .set('Authorization', superAdminAuth)
        .send({
          studentId: targetStudentId,
          status: 'PRESENT',
          date: testDate,
          shift: shift1,
          isMakeup: true,
          makeupShift: shift1,
        });

      expect(res1.status).toBe(200);
      expect(res1.body.shift).toBe(shift1);
      expect(res1.body.status).toBe('PRESENT');

      // 2. Mark attendance for shift 2 on the same date
      const res2 = await request(app)
        .post('/api/attendance')
        .set('Authorization', superAdminAuth)
        .send({
          studentId: targetStudentId,
          status: 'ABSENT',
          date: testDate,
          shift: shift2,
          isMakeup: true,
          makeupShift: shift2,
        });

      expect(res2.status).toBe(200);
      expect(res2.body.shift).toBe(shift2);
      expect(res2.body.status).toBe('ABSENT');
      expect(res2.body.id).not.toBe(res1.body.id); // Distinct attendance records created for distinct shifts!
    } finally {
      if (targetStudentId) {
        await request(app).delete(`/api/admin/students/${targetStudentId}`).set('Authorization', superAdminAuth);
      }
    }
  });

  it('Enforces that attendance in habitual shift is never recorded or returned as makeup', async () => {
    const testShift = 'Lunes y miércoles de 8 a 10';
    const testDni = `88${Date.now().toString().slice(-6)}`;
    const testDate = '2026-10-10';

    // Create a student with habitual shift = testShift
    const studentRes = await request(app)
      .post('/api/admin/students')
      .set('Authorization', superAdminAuth)
      .send({
        firstName: 'Elena',
        lastName: 'HabitualShiftTest',
        dni: testDni,
        shift: testShift,
        status: 'ACTIVE',
      });
    const studentId = studentRes.body.id;

    try {
      // Mark attendance in HER OWN habitual shift, but passing isMakeup: true
      const attRes = await request(app)
        .post('/api/attendance')
        .set('Authorization', superAdminAuth)
        .send({
          studentId,
          status: 'ABSENT',
          date: testDate,
          shift: testShift,
          isMakeup: true,
          makeupShift: testShift,
        });

      expect(attRes.status).toBe(200);
      expect(attRes.body.isMakeup).toBe(false); // Cleanly forced to false!
      expect(attRes.body.makeupShift).toBeNull();

      // Verify GET /today in testShift returns isMakeup: false
      const todayRes = await request(app)
        .get('/api/attendance/today')
        .set('Authorization', superAdminAuth)
        .query({ shift: testShift, date: testDate });

      const studentInToday = todayRes.body.students.find((s: any) => s.student.id === studentId);
      expect(studentInToday).toBeDefined();
      expect(studentInToday.isMakeup).toBe(false);
      expect(studentInToday.makeupShift).toBeNull();
    } finally {
      if (studentId) {
        await request(app).delete(`/api/admin/students/${studentId}`).set('Authorization', superAdminAuth);
      }
    }
  }, 20000);

  it('Inactive and temporarily inactive students do not appear in shift attendance', async () => {
    const testShift = 'Lunes y miércoles de 8 a 10';
    const testDni1 = `87${Date.now().toString().slice(-6)}`;
    const testDni2 = `86${Date.now().toString().slice(-6)}`;

    // Create an inactive student
    const s1Res = await request(app)
      .post('/api/admin/students')
      .set('Authorization', superAdminAuth)
      .send({
        firstName: 'Inactiva',
        lastName: 'Test',
        dni: testDni1,
        shift: testShift,
        status: 'INACTIVE',
      });

    // Create a temporarily inactive student
    const s2Res = await request(app)
      .post('/api/admin/students')
      .set('Authorization', superAdminAuth)
      .send({
        firstName: 'Temporal',
        lastName: 'Test',
        dni: testDni2,
        shift: testShift,
        status: 'TEMPORARILY_INACTIVE',
      });

    try {
      const todayRes = await request(app)
        .get('/api/attendance/today')
        .set('Authorization', superAdminAuth)
        .query({ shift: testShift });

      const studentIds = todayRes.body.students.map((s: any) => s.student.id);
      expect(studentIds).not.toContain(s1Res.body.id);
      expect(studentIds).not.toContain(s2Res.body.id);
    } finally {
      if (s1Res.body.id) {
        await request(app).delete(`/api/admin/students/${s1Res.body.id}`).set('Authorization', superAdminAuth);
      }
      if (s2Res.body.id) {
        await request(app).delete(`/api/admin/students/${s2Res.body.id}`).set('Authorization', superAdminAuth);
      }
    }
  }, 20000);

  it('Supports student attendance history and deletion of erroneous attendance records', async () => {
    const testShift = 'Lunes y miércoles de 8 a 10';
    const testDni = `99${Date.now().toString().slice(-6)}`;
    const testDate = '2026-10-29';

    const sRes = await request(app)
      .post('/api/admin/students')
      .set('Authorization', superAdminAuth)
      .send({
        firstName: 'Historial',
        lastName: 'Test',
        dni: testDni,
        shift: testShift,
        status: 'ACTIVE',
      });
    const studentId = sRes.body.id;

    try {
      // 1. Crear asistencia
      const attRes = await request(app)
        .post('/api/attendance')
        .set('Authorization', superAdminAuth)
        .send({
          studentId,
          status: 'PRESENT',
          date: testDate,
          shift: testShift,
        });
      expect(attRes.status).toBe(200);
      const recordId = attRes.body.id;

      // 2. Consultar historial de la alumna
      const historyRes = await request(app)
        .get(`/api/attendance/student/${studentId}`)
        .set('Authorization', superAdminAuth);
      expect(historyRes.status).toBe(200);
      expect(Array.isArray(historyRes.body)).toBe(true);
      expect(historyRes.body.some((r: any) => r.id === recordId && r.date === testDate)).toBe(true);

      // 3. Eliminar asistencia errónea
      const delRes = await request(app)
        .delete(`/api/attendance/${recordId}`)
        .set('Authorization', superAdminAuth);
      expect(delRes.status).toBe(200);
      expect(delRes.body.success).toBe(true);

      // 4. Verificar que ya no figura en el historial
      const updatedHistoryRes = await request(app)
        .get(`/api/attendance/student/${studentId}`)
        .set('Authorization', superAdminAuth);
      expect(updatedHistoryRes.body.some((r: any) => r.id === recordId)).toBe(false);
    } finally {
      if (studentId) {
        await request(app).delete(`/api/admin/students/${studentId}`).set('Authorization', superAdminAuth);
      }
    }
  }, 20000);
  it('POST /api/pickups allows recording pickup with newAuthorizedPerson (Otro)', async () => {
    const testShift = 'Lunes y miércoles de 8 a 10';
    const testDni = `89${Date.now().toString().slice(-6)}`;
    const testDate = '2026-10-15';

    // 1. Create a student
    const sRes = await request(app)
      .post('/api/admin/students')
      .set('Authorization', superAdminAuth)
      .send({
        firstName: 'Camila',
        lastName: 'PickupTest',
        dni: testDni,
        shift: testShift,
        status: 'ACTIVE',
      });
    const studentId = sRes.body.id;

    try {
      // 2. Mark attendance as PRESENT
      const attRes = await request(app)
        .post('/api/attendance')
        .set('Authorization', superAdminAuth)
        .send({
          studentId,
          status: 'PRESENT',
          date: testDate,
          shift: testShift,
        });
      expect(attRes.status).toBe(200);
      const attendanceId = attRes.body.id;

      // 3. Record pickup with newAuthorizedPerson
      const pickupRes = await request(app)
        .post('/api/pickups')
        .set('Authorization', superAdminAuth)
        .send({
          attendanceId,
          newAuthorizedPerson: {
            fullName: 'Marcela Gómez',
            relationship: 'Tía',
            dni: '29876543',
            phone: '1123456789',
          },
          notes: 'Autorizado vía WhatsApp',
        });

      expect(pickupRes.status).toBe(201);
      expect(pickupRes.body.authorizedPerson).toBeDefined();
      expect(pickupRes.body.authorizedPerson.fullName).toBe('Marcela Gómez');
      expect(pickupRes.body.authorizedPerson.relationship).toBe('Tía');
      expect(pickupRes.body.authorizedPerson.dni).toBe('29876543');
      expect(pickupRes.body.notes).toBe('Autorizado vía WhatsApp');
    } finally {
      if (studentId) {
        await request(app).delete(`/api/admin/students/${studentId}`).set('Authorization', superAdminAuth);
      }
    }
  }, 20000);
  it('POST /api/attendance/makeup-request registers a pending makeup class', async () => {
    const testShift = 'Lunes y miércoles de 8 a 10';
    const makeupShift = 'Martes y Jueves de 16 a 18';
    const testDni = `91${Date.now().toString().slice(-6)}`;
    const testDate = '2026-11-12';

    // 1. Create a student
    const sRes = await request(app)
      .post('/api/admin/students')
      .set('Authorization', superAdminAuth)
      .send({
        firstName: 'Valentina',
        lastName: 'RecuperatorioTest',
        dni: testDni,
        shift: testShift,
        status: 'ACTIVE',
      });
    const studentId = sRes.body.id;

    const recentAbsenceDate = (() => {
      const d = new Date();
      d.setDate(d.getDate() - 5);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    })();

    try {
      // Registrar inasistencia reciente (dentro de la ventana de 40 días) para habilitar recuperatorio
      const parentAuth = `Bearer ${signAuthToken({
        sub: studentId,
        role: 'PARENT',
        dni: testDni,
        studentId,
      })}`;

      await request(app)
        .post('/api/attendance')
        .set('Authorization', superAdminAuth)
        .send({
          studentId,
          status: 'ABSENT',
          date: recentAbsenceDate,
          shift: testShift,
        });

      // 2. Request a makeup class
      const makeupRes = await request(app)
        .post('/api/attendance/makeup-request')
        .set('Authorization', parentAuth)
        .send({
          studentId,
          date: testDate,
          shift: makeupShift,
        });

      expect(makeupRes.status).toBe(201);
      expect(makeupRes.body.studentId).toBe(studentId);
      expect(makeupRes.body.status).toBe('PENDING');
      expect(makeupRes.body.isMakeup).toBe(true);
      expect(makeupRes.body.makeupShift).toBe(makeupShift);
      expect(makeupRes.body.shift).toBe(makeupShift);
      expect(makeupRes.body.date).toBe(testDate);

      // 3. Prohibido agendar un segundo recuperatorio si ya tiene uno pendiente
      const secondMakeupRes = await request(app)
        .post('/api/attendance/makeup-request')
        .set('Authorization', parentAuth)
        .send({
          studentId,
          date: '2026-10-16',
          shift: makeupShift,
        });
      expect(secondMakeupRes.status).toBe(400);
      expect(secondMakeupRes.body.error).toContain('Ya tenés una clase de recuperación agendada');

      // 4. Cancelar / borrar recuperatorio pendiente si se equivocó
      const cancelRes = await request(app)
        .delete(`/api/attendance/makeup-request/${makeupRes.body.id}`)
        .set('Authorization', parentAuth);
      expect(cancelRes.status).toBe(200);
      expect(cancelRes.body.success).toBe(true);

      // 5. Tras cancelar, ahora sí puede volver a agendar en otra fecha
      const retryMakeupRes = await request(app)
        .post('/api/attendance/makeup-request')
        .set('Authorization', parentAuth)
        .send({
          studentId,
          date: '2026-12-17',
          shift: makeupShift,
        });
      expect(retryMakeupRes.status).toBe(201);
    } finally {
      if (studentId) {
        await request(app).delete(`/api/admin/students/${studentId}`).set('Authorization', superAdminAuth);
      }
    }
  }, 20000);

  it('POST /api/attendance/makeup-request enforces the 30-day rolling absence window', async () => {
    const testShift = 'Lunes y miércoles de 8 a 10';
    const makeupShift = 'Martes y Jueves de 16 a 18';
    const testDni = `94${Date.now().toString().slice(-6)}`;

    const formatDaysAgo = (days: number) => {
      const d = new Date();
      d.setDate(d.getDate() - days);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };

    const sRes = await request(app)
      .post('/api/admin/students')
      .set('Authorization', superAdminAuth)
      .send({
        firstName: 'Mía',
        lastName: 'Ventana30Dias',
        dni: testDni,
        shift: testShift,
        status: 'ACTIVE',
      });
    const studentId = sRes.body.id;

    try {
      // 1. Ausencia vieja de hace 35 días -> NO debe habilitar recuperatorio (límite 30 días)
      const parentAuth = `Bearer ${signAuthToken({
        sub: studentId,
        role: 'PARENT',
        dni: testDni,
        studentId,
      })}`;

      await request(app)
        .post('/api/attendance')
        .set('Authorization', superAdminAuth)
        .send({
          studentId,
          status: 'ABSENT',
          date: formatDaysAgo(35),
          shift: testShift,
        });

      const oldRes = await request(app)
        .post('/api/attendance/makeup-request')
        .set('Authorization', parentAuth)
        .send({
          studentId,
          date: '2026-12-10',
          shift: makeupShift,
        });
      expect(oldRes.status).toBe(400);
      expect(oldRes.body.error).toContain('30 días');

      // 2. Ausencia reciente de hace 20 días -> SÍ habilita recuperatorio
      await request(app)
        .post('/api/attendance')
        .set('Authorization', superAdminAuth)
        .send({
          studentId,
          status: 'ABSENT',
          date: formatDaysAgo(20),
          shift: testShift,
        });

      const okRes = await request(app)
        .post('/api/attendance/makeup-request')
        .set('Authorization', parentAuth)
        .send({
          studentId,
          date: '2026-12-10',
          shift: makeupShift,
        });
      expect(okRes.status).toBe(201);
    } finally {
      if (studentId) {
        await request(app).delete(`/api/admin/students/${studentId}`).set('Authorization', superAdminAuth);
      }
    }
  }, 20000);

  it('POST /api/attendance/makeup-request rejects 16:45 a 18 as origin or destination shift', async () => {
    const disabledShift = 'Lunes, miércoles y viernes de 16:45 a 18';
    const otherShift = 'Lunes y miércoles de 8 a 10';
    const dni1645 = `92${Date.now().toString().slice(-6)}`;
    const dniOther = `93${Date.now().toString().slice(-6)}`;

    const s1645Res = await request(app)
      .post('/api/admin/students')
      .set('Authorization', superAdminAuth)
      .send({
        firstName: 'Sofía',
        lastName: 'Turno1645Test',
        dni: dni1645,
        shift: disabledShift,
        status: 'ACTIVE',
      });
    const sOtherRes = await request(app)
      .post('/api/admin/students')
      .set('Authorization', superAdminAuth)
      .send({
        firstName: 'Camila',
        lastName: 'OtroTurnoTest',
        dni: dniOther,
        shift: otherShift,
        status: 'ACTIVE',
      });

    const id1645 = s1645Res.body.id;
    const idOther = sOtherRes.body.id;

    try {
      // Alumna de 16:45 a 18 no puede solicitar recuperatorio
      const originRes = await request(app)
        .post('/api/attendance/makeup-request')
        .set('Authorization', superAdminAuth)
        .send({
          studentId: id1645,
          date: '2026-11-12',
          shift: 'Martes y Jueves de 16 a 18',
        });
      expect(originRes.status).toBe(400);
      expect(originRes.body.error).toContain('16:45 a 18');

      // Alumna de otro turno no puede elegir 16:45 a 18 como destino
      const destRes = await request(app)
        .post('/api/attendance/makeup-request')
        .set('Authorization', superAdminAuth)
        .send({
          studentId: idOther,
          date: '2026-11-13',
          shift: disabledShift,
        });
      expect(destRes.status).toBe(400);
      expect(destRes.body.error).toContain('16:45 a 18');
    } finally {
      if (id1645) {
        await request(app).delete(`/api/admin/students/${id1645}`).set('Authorization', superAdminAuth);
      }
      if (idOther) {
        await request(app).delete(`/api/admin/students/${idOther}`).set('Authorization', superAdminAuth);
      }
    }
  }, 20000);

  it('GET /api/attendance/today on Saturday lists all active students belonging to the selected shift despite weekday schedule', async () => {
    const targetShift = 'Lunes, miércoles y viernes de 17:30 a 19';
    const otherShift = 'Martes y Jueves de 16 a 18';
    const saturdayDate = '2026-12-05'; // Sábado
    const dniIn = `95${Date.now().toString().slice(-6)}`;
    const dniOut = `96${Date.now().toString().slice(-6)}`;

    const resIn = await request(app)
      .post('/api/admin/students')
      .set('Authorization', superAdminAuth)
      .send({
        firstName: 'Sabrina',
        lastName: 'SabadoTurnoIn',
        dni: dniIn,
        shift: targetShift,
        plan: 'DOS_VECES',
        schedule: [
          { day: 'LUNES', shift: targetShift },
          { day: 'MIERCOLES', shift: targetShift },
        ],
        status: 'ACTIVE',
      });

    const resOut = await request(app)
      .post('/api/admin/students')
      .set('Authorization', superAdminAuth)
      .send({
        firstName: 'Marta',
        lastName: 'SabadoTurnoOut',
        dni: dniOut,
        shift: otherShift,
        plan: 'DOS_VECES',
        schedule: [
          { day: 'MARTES', shift: otherShift },
          { day: 'JUEVES', shift: otherShift },
        ],
        status: 'ACTIVE',
      });

    const idIn = resIn.body.id;
    const idOut = resOut.body.id;

    try {
      const todayRes = await request(app)
        .get('/api/attendance/today')
        .set('Authorization', superAdminAuth)
        .query({ shift: targetShift, date: saturdayDate });

      expect(todayRes.status).toBe(200);
      const ids = (todayRes.body.students || []).map((s: any) => s.student.id);
      expect(ids).toContain(idIn);
      expect(ids).not.toContain(idOut);
    } finally {
      if (idIn) {
        await request(app).delete(`/api/admin/students/${idIn}`).set('Authorization', superAdminAuth);
      }
      if (idOut) {
        await request(app).delete(`/api/admin/students/${idOut}`).set('Authorization', superAdminAuth);
      }
    }
  }, 20000);
});
