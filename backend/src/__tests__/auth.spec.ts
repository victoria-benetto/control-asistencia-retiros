import { describe, it, expect } from 'vitest';
import request from 'supertest';
import app from '../index';
import { prisma } from '../utils/prisma';
import { hashPassword } from '../utils/auth';

describe('Unified Auth & Access Flow Integration Tests', () => {
  it('SuperAdmin login requires password, rejects invalid credentials, and issues a signed JWT', async () => {
    const testDni = `97${Date.now().toString().slice(-6)}`;
    const testPassword = 'EphemeralSuperAdmin#2026';

    const created = await prisma.adminUser.create({
      data: {
        dni: testDni,
        fullName: 'SuperAdmin Test',
        role: 'SUPER_ADMIN',
        password: hashPassword(testPassword),
        permissions: JSON.stringify({ canAttendance: true, canPickups: true, canHistory: true }),
      },
    });

    try {
      // 1. Without password -> PASSWORD_REQUIRED
      const resNoPass = await request(app)
        .post('/api/auth/login')
        .send({ dni: testDni });

      expect(resNoPass.status).toBe(200);
      expect(resNoPass.body.type).toBe('PASSWORD_REQUIRED');
      expect(resNoPass.body.role).toBe('SUPER_ADMIN');

      // 2. Wrong password -> 401
      const resWrongPass = await request(app)
        .post('/api/auth/login')
        .send({ dni: testDni, password: 'WrongPassword123' });

      expect(resWrongPass.status).toBe(401);
      expect(resWrongPass.body.error).toBeDefined();

      // 3. Correct password -> ADMIN response with signed JWT
      const resCorrectPass = await request(app)
        .post('/api/auth/login')
        .send({ dni: testDni, password: testPassword });

      expect(resCorrectPass.status).toBe(200);
      expect(resCorrectPass.body.type).toBe('ADMIN');
      expect(typeof resCorrectPass.body.token).toBe('string');
      expect(resCorrectPass.body.token.split('.')).toHaveLength(3);
      expect(resCorrectPass.body.user.role).toBe('SUPER_ADMIN');
      expect(resCorrectPass.body.user.dni).toBe(testDni);
    } finally {
      await prisma.adminUser.deleteMany({ where: { id: created.id } });
    }
  });

  it('Teacher ADMIN login requires password and issues an ADMIN JWT', async () => {
    const testDni = `96${Date.now().toString().slice(-6)}`;
    const testPassword = 'EphemeralTeacher#2026';

    const created = await prisma.adminUser.create({
      data: {
        dni: testDni,
        fullName: 'Docente Test',
        role: 'ADMIN',
        password: hashPassword(testPassword),
        permissions: JSON.stringify({ canAttendance: true, canPickups: true, canHistory: true }),
      },
    });

    try {
      // 1. Without password
      const resNoPass = await request(app)
        .post('/api/auth/login')
        .send({ dni: testDni, roleChoice: 'ADMIN' });

      expect(resNoPass.status).toBe(200);
      expect(resNoPass.body.type).toBe('PASSWORD_REQUIRED');

      // 2. Correct password
      const resCorrectPass = await request(app)
        .post('/api/auth/login')
        .send({ dni: testDni, password: testPassword, roleChoice: 'ADMIN' });

      expect(resCorrectPass.status).toBe(200);
      expect(resCorrectPass.body.type).toBe('ADMIN');
      expect(typeof resCorrectPass.body.token).toBe('string');
      expect(resCorrectPass.body.user.role).toBe('ADMIN');
    } finally {
      await prisma.adminUser.deleteMany({ where: { id: created.id } });
    }
  });

  it('Empty or invalid DNI returns 400 bad request', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ dni: '' });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('El DNI es requerido.');
  });

  it('Parent/Student login returns createdAt so prior months before enrollment are never charged', async () => {
    const testDni = `95${Date.now().toString().slice(-6)}`;
    const created = await prisma.student.create({
      data: {
        firstName: 'Nueva',
        lastName: 'Diciembre',
        dni: testDni,
        shift: 'Lunes y miércoles de 8 a 10',
        status: 'ACTIVE',
      },
    });

    try {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ dni: testDni });

      expect(res.status).toBe(200);
      expect(res.body.type).toBe('PARENT');
      expect(res.body.student.id).toBe(created.id);
      expect(res.body.student.createdAt).toBeDefined();
      expect(new Date(res.body.student.createdAt).toISOString()).toBe(created.createdAt.toISOString());
    } finally {
      await prisma.student.deleteMany({ where: { id: created.id } });
    }
  });

  it('Non-existent DNI returns 404', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ dni: '00000000' });

    expect(res.status).toBe(404);
    expect(res.body.error).toContain('No se encontró ninguna alumna o docente registrada con este DNI');
  });
});
