import { describe, it, expect } from 'vitest';
import request from 'supertest';
import app from '../index';
import { signAuthToken } from '../utils/auth';

const superAdminAuth = `Bearer ${signAuthToken({
  sub: 'super-admin-test-id',
  role: 'SUPER_ADMIN',
  dni: '90000001',
  fullName: 'Victoria',
})}`;

const teacherAuth = `Bearer ${signAuthToken({
  sub: 'admin-teacher-test-id',
  role: 'ADMIN',
  dni: '90000002',
  fullName: 'Profe María',
})}`;

describe('Student ABM Integration Tests & Bug Regressions', () => {
  it('Regression Test for Bug 210d9bc: Empty authorizedPeople rows should be sanitized without throwing DB errors', async () => {
    // Attempt creating student with empty authorizedPeople array containing empty strings
    const testDni = `99${Date.now().toString().slice(-6)}`;
    const payload = {
      firstName: 'TestStudent',
      lastName: 'Regression210d9bc',
      dni: testDni,
      shift: 'Lunes y miércoles de 8 a 10',
      authorizedPeople: [
        { fullName: '', dni: '', relationship: '', phone: '' },
        { fullName: '  ', dni: '  ', relationship: '', phone: '' },
      ],
    };

    const res = await request(app)
      .post('/api/admin/students')
      .set('Authorization', superAdminAuth) // SuperAdmin header
      .send(payload);

    expect(res.status).toBe(201);
    expect(res.body.firstName).toBe('TestStudent');
    expect(res.body.authorizedPeople).toHaveLength(0); // Empty rows sanitized cleanly!

    // Cleanup created test student
    if (res.body.id) {
      await request(app)
        .delete(`/api/admin/students/${res.body.id}`)
        .set('Authorization', superAdminAuth);
    }
  });

  it('Non-SuperAdmin cannot create students (Strict Role Check)', async () => {
    const payload = {
      firstName: 'Unauthorized',
      lastName: 'Attempt',
      dni: '99999992',
      shift: 'Lunes y miércoles de 8 a 10',
    };

    const res = await request(app)
      .post('/api/admin/students')
      .set('Authorization', teacherAuth) // Regular Admin Teacher
      .send(payload);

    expect(res.status).toBe(403);
    expect(res.body.error).toContain('Acceso denegado');
  });

  it('SuperAdmin can manage student statuses (ACTIVE, TEMPORARILY_INACTIVE, INACTIVE)', async () => {
    const testDni = `98${Date.now().toString().slice(-6)}`;
    const createRes = await request(app)
      .post('/api/admin/students')
      .set('Authorization', superAdminAuth)
      .send({
        firstName: 'Status',
        lastName: 'TestStudent',
        dni: testDni,
        shift: 'Lunes y miércoles de 8 a 10',
        status: 'TEMPORARILY_INACTIVE',
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.status).toBe('TEMPORARILY_INACTIVE');
    const studentId = createRes.body.id;

    try {
      // Update status to INACTIVE
      const updateRes1 = await request(app)
        .put(`/api/admin/students/${studentId}`)
        .set('Authorization', superAdminAuth)
        .send({ status: 'INACTIVE' });

      expect(updateRes1.status).toBe(200);
      expect(updateRes1.body.status).toBe('INACTIVE');

      // Update status back to ACTIVE
      const updateRes2 = await request(app)
        .put(`/api/admin/students/${studentId}`)
        .set('Authorization', superAdminAuth)
        .send({ status: 'ACTIVE' });

      expect(updateRes2.status).toBe(200);
      expect(updateRes2.body.status).toBe('ACTIVE');

      // Verify GET /api/students?status=ACTIVE includes student
      const listRes = await request(app)
        .get('/api/students')
        .set('Authorization', superAdminAuth)
        .query({ status: 'ACTIVE' });

      expect(listRes.status).toBe(200);
      const found = listRes.body.find((s: any) => s.id === studentId);
      expect(found).toBeDefined();
      expect(found.status).toBe('ACTIVE');
      expect(Array.isArray(found.attendances)).toBe(true);
    } finally {
      if (studentId) {
        await request(app).delete(`/api/admin/students/${studentId}`).set('Authorization', superAdminAuth);
      }
    }
  });

  it('Student can record binding terms and regulations acceptance', async () => {
    const testDni = `97${Date.now().toString().slice(-6)}`;
    const createRes = await request(app)
      .post('/api/admin/students')
      .set('Authorization', superAdminAuth)
      .send({
        firstName: 'TermsTest',
        lastName: 'Student',
        dni: testDni,
        shift: 'Lunes y miércoles de 8 a 10',
      });

    expect(createRes.status).toBe(201);
    const studentId = createRes.body.id;

    try {
      const studentAuth = `Bearer ${signAuthToken({
        sub: studentId,
        role: 'PARENT',
        dni: testDni,
        studentId,
      })}`;

      const termsRes = await request(app)
        .post(`/api/students/${studentId}/terms`)
        .set('Authorization', studentAuth)
        .send({ version: '2026.11' });

      expect(termsRes.status).toBe(200);
      expect(termsRes.body.success).toBe(true);
      expect(termsRes.body.student.termsVersion).toBe('2026.11');
      expect(termsRes.body.student.termsAcceptedAt).toBeDefined();

      // Verify GET /api/students/:id returns terms fields
      const getRes = await request(app)
        .get(`/api/students/${studentId}`)
        .set('Authorization', studentAuth);
      expect(getRes.status).toBe(200);
      expect(getRes.body.termsVersion).toBe('2026.11');
      expect(getRes.body.termsAcceptedAt).toBeDefined();
    } finally {
      if (studentId) {
        await request(app).delete(`/api/admin/students/${studentId}`).set('Authorization', superAdminAuth);
      }
    }
  });

  it('SuperAdmin can persist per-month inactiveMonths and preserves prior exempt months upon reactivation', async () => {
    const testDni = `94${Date.now().toString().slice(-6)}`;
    const createRes = await request(app)
      .post('/api/admin/students')
      .set('Authorization', superAdminAuth)
      .send({
        firstName: 'Camila',
        lastName: 'EstadoMensual',
        dni: testDni,
        shift: 'Lunes y miércoles de 8 a 10',
        status: 'ACTIVE',
        inactiveMonths: ['2026-11', 'invalid-month', '2026-11'],
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.inactiveMonths).toEqual(['2026-11']);
    const studentId = createRes.body.id;

    try {
      // Marcar temporalmente inactiva sin sobreescribir inactiveMonths -> conserva 2026-11 y suma el mes corriente
      const pauseRes = await request(app)
        .put(`/api/admin/students/${studentId}`)
        .set('Authorization', superAdminAuth)
        .send({ status: 'TEMPORARILY_INACTIVE' });

      expect(pauseRes.status).toBe(200);
      expect(pauseRes.body.inactiveMonths).toContain('2026-11');

      // Reactivar -> conserva 2026-11 exento de cobro para que no se cobre Noviembre
      const reactivateRes = await request(app)
        .put(`/api/admin/students/${studentId}`)
        .set('Authorization', superAdminAuth)
        .send({ status: 'ACTIVE' });

      expect(reactivateRes.status).toBe(200);
      expect(reactivateRes.body.status).toBe('ACTIVE');
      expect(reactivateRes.body.inactiveMonths).toContain('2026-11');
    } finally {
      if (studentId) {
        await request(app).delete(`/api/admin/students/${studentId}`).set('Authorization', superAdminAuth);
      }
    }
  });
});
