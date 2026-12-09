import { Router, Request, Response } from 'express';
import { prisma } from '../utils/prisma';
import {
  signAuthToken,
  verifyPassword,
  hashPassword,
  isPasswordHashed,
  loginRateLimiter,
  recordFailedLoginAttempt,
  clearFailedLoginAttempts,
} from '../utils/auth';

const router = Router();

/**
 * @openapi
 * /api/auth/login:
 *   post:
 *     summary: Login Unificado por DNI (Soporta contraseña y doble rol)
 *     tags: [Autenticación]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [dni]
 *             properties:
 *               dni:
 *                 type: string
 *                 example: "30123456"
 *               password:
 *                 type: string
 *               roleChoice:
 *                 type: string
 *                 enum: [ADMIN, STUDENT]
 *     responses:
 *       200:
 *         description: Login exitoso o requerimiento de contraseña/rol.
 */
router.post('/login', loginRateLimiter, async (req: Request, res: Response) => {
  const { dni, password, roleChoice } = req.body;
  if (!dni || typeof dni !== 'string') {
    return res.status(400).json({ error: 'El DNI es requerido.' });
  }

  const cleanDni = dni.trim();

  try {
    // 1. Buscar si el DNI pertenece a un AdminUser (Docente/SuperAdmin)
    const adminUser = await prisma.adminUser.findUnique({
      where: { dni: cleanDni },
    });

    // 2. Buscar si el DNI pertenece directamente a una Alumna (Student)
    const student = await prisma.student.findUnique({
      where: { dni: cleanDni },
      include: {
        authorizedPeople: true,
        attendances: {
          include: {
            recordedBy: { select: { fullName: true } },
            pickups: {
              include: {
                authorizedPerson: true,
                recordedBy: { select: { fullName: true } },
              },
            },
          },
          orderBy: { date: 'desc' },
        },
      },
    });

    // 🔀 DOBLE ROL: Si existe como Profesora Y como Alumna y no eligió rol aún
    if (adminUser && student && !roleChoice) {
      return res.json({
        type: 'DUAL_ROLE_REQUIRED',
        adminName: adminUser.fullName,
        studentName: `${student.firstName} ${student.lastName}`,
      });
    }

    // 🔑 CASO 1: Ingreso como ADMIN / PROFESORA / SUPER ADMIN
    if (adminUser && (roleChoice === 'ADMIN' || !student)) {
      // Verificar si falta la contraseña
      if (!password || typeof password !== 'string') {
        return res.json({
          type: 'PASSWORD_REQUIRED',
          fullName: adminUser.fullName,
          role: adminUser.role,
        });
      }

      const cleanPassword = password.trim();
      const envFallbackPass =
        adminUser.role === 'SUPER_ADMIN'
          ? (process.env.SUPER_ADMIN_PASSWORD || '').trim()
          : (process.env.DEFAULT_TEACHER_PASSWORD || '').trim();

      // Validación de contraseña en tiempo constante (soporta hash scrypt$ y migración legacy; fail-closed sin credenciales hardcodeadas)
      const expectedPassword = adminUser.password?.trim() || envFallbackPass;
      const validPassword = Boolean(expectedPassword) && verifyPassword(cleanPassword, expectedPassword);

      if (!validPassword) {
        recordFailedLoginAttempt(req);
        return res.status(401).json({ error: 'Contraseña incorrecta. Por favor verifique e intente nuevamente.' });
      }

      clearFailedLoginAttempts(req);

      // Migración transparente: si la contraseña en DB aún estaba en texto plano, actualizarla a hash scrypt
      if (!isPasswordHashed(adminUser.password)) {
        try {
          await prisma.adminUser.update({
            where: { id: adminUser.id },
            data: { password: hashPassword(cleanPassword) },
          });
        } catch {
          // No interrumpir el login si ocurre un error transitorio al migrar el hash
        }
      }

      let permissionsParsed = {};
      try {
        permissionsParsed = typeof adminUser.permissions === 'string'
          ? JSON.parse(adminUser.permissions || '{}')
          : adminUser.permissions;
      } catch (e) {
        permissionsParsed = { canAttendance: true, canPickups: true, canHistory: true };
      }

      const token = signAuthToken({
        sub: adminUser.id,
        role: adminUser.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'ADMIN',
        dni: adminUser.dni,
        fullName: adminUser.fullName,
      });

      return res.json({
        type: 'ADMIN',
        token,
        user: {
          id: adminUser.id,
          dni: adminUser.dni,
          fullName: adminUser.fullName,
          role: adminUser.role,
          permissions: permissionsParsed,
        },
      });
    }

    // 👧 CASO 2: Ingreso como ALUMNA (Portal de Padres)
    if (student && (roleChoice === 'STUDENT' || !adminUser)) {
      clearFailedLoginAttempts(req);
      const token = signAuthToken({
        sub: student.id,
        role: 'PARENT',
        dni: student.dni,
        studentId: student.id,
      });

      return res.json({
        type: 'PARENT',
        token,
        student: {
          id: student.id,
          firstName: student.firstName,
          lastName: student.lastName,
          dni: student.dni,
          shift: student.shift,
          status: student.status,
          notes: student.notes,
          phone: student.phone,
          plan: student.plan,
          monthlyFee: student.monthlyFee,
          schedule: student.schedule,
          inactiveMonths: student.inactiveMonths,
          termsAcceptedAt: student.termsAcceptedAt,
          termsVersion: student.termsVersion,
          createdAt: student.createdAt,
          authorizedPeople: student.authorizedPeople,
          attendances: student.attendances,
        },
      });
    }
  } catch (dbError: any) {
    console.warn('⚠️ Error de conexión en login:', dbError?.message || dbError);
    return res.status(503).json({
      error: 'El servicio de autenticación no está disponible temporalmente. Intentá nuevamente en unos segundos.',
    });
  }

  recordFailedLoginAttempt(req);
  return res.status(404).json({ error: 'No se encontró ninguna alumna o docente registrada con este DNI. Recordá que los tutores deben ingresar únicamente con el DNI de la alumna.' });
});

export default router;
