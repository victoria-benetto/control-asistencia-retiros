import { Router, Request, Response } from 'express';
import { prisma } from '../utils/prisma';
import { validatePlanSchedule, STUDENT_PLANS } from '../utils/plans';
import { getTodayDateString } from '../utils/date';
import { requireSuperAdmin, hashPassword } from '../utils/auth';

const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function normalizeInactiveMonths(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const valid = new Set<string>();
  for (const item of raw) {
    if (typeof item === 'string') {
      const clean = item.trim();
      if (MONTH_KEY_RE.test(clean)) valid.add(clean);
    }
  }
  return Array.from(valid).sort();
}

const router = Router();

function sanitizeAdminUser(t: any) {
  const { password: _password, ...safeTeacher } = t;
  return {
    ...safeTeacher,
    permissions: typeof t.permissions === 'string' ? JSON.parse(t.permissions || '{}') : t.permissions,
  };
}

/**
 * @openapi
 * /api/admin/teachers:
 *   get:
 *     summary: Listar todos los profesores (Solo Victoria / Supabase)
 *     tags: [Administración]
 *     security:
 *       - UserDniHeader: []
 *     responses:
 *       200:
 *         description: Lista de profesores registrados.
 */
router.get('/teachers', requireSuperAdmin, async (_req: Request, res: Response) => {
  try {
    const teachers = await prisma.adminUser.findMany({
      orderBy: { createdAt: 'desc' },
    });
    const formatted = teachers.map((t) => sanitizeAdminUser(t));
    return res.json(formatted);
  } catch (error) {
    return res.status(503).json({ error: 'No se pudo obtener la lista de profesores.' });
  }
});

/**
 * @openapi
 * /api/admin/teachers:
 *   post:
 *     summary: Crear nuevo profesor con contraseña (Solo Victoria / Supabase)
 *     tags: [Administración]
 *     security:
 *       - UserDniHeader: []
 *     responses:
 *       201:
 *         description: Profesor creado exitosamente.
 */
router.post('/teachers', requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const { dni, fullName, password, permissions } = req.body;
    if (!dni || !fullName) {
      return res.status(400).json({ error: 'DNI y Nombre completo son requeridos.' });
    }

    const cleanDni = dni.trim();
    const existing = await prisma.adminUser.findUnique({ where: { dni: cleanDni } });
    if (existing) {
      return res.status(400).json({ error: 'Ya existe un usuario registrado con este DNI.' });
    }

    const teacherPassword = password && String(password).trim() ? String(password).trim() : '123456';

    const newTeacher = await prisma.adminUser.create({
      data: {
        dni: cleanDni,
        fullName: fullName.trim(),
        password: hashPassword(teacherPassword),
        role: 'ADMIN',
        permissions: typeof permissions === 'string' ? permissions : JSON.stringify(permissions || { canAttendance: true, canPickups: true, canHistory: true }),
      },
    });

    return res.status(201).json(sanitizeAdminUser(newTeacher));
  } catch (error: any) {
    console.error('Error al crear profesor:', error);
    return res.status(500).json({ error: `Error al crear profesor: ${error?.message || String(error)}` });
  }
});

/**
 * @openapi
 * /api/admin/teachers/{id}:
 *   put:
 *     summary: Actualizar profesor y su contraseña (Solo Victoria)
 *     tags: [Administración]
 *     security:
 *       - UserDniHeader: []
 *     responses:
 *       200:
 *         description: Profesor actualizado.
 */
router.put('/teachers/:id', requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { fullName, password, permissions } = req.body;

    const teacher = await prisma.adminUser.findUnique({ where: { id } });
    if (!teacher) {
      return res.status(404).json({ error: 'Profesor no encontrado.' });
    }

    const updateData: any = {};
    if (fullName) updateData.fullName = fullName.trim();
    if (password && String(password).trim()) updateData.password = hashPassword(String(password).trim());
    if (permissions) updateData.permissions = typeof permissions === 'string' ? permissions : JSON.stringify(permissions);

    const updated = await prisma.adminUser.update({
      where: { id },
      data: updateData,
    });

    return res.json(sanitizeAdminUser(updated));
  } catch (error) {
    return res.status(500).json({ error: 'Error al actualizar profesor.' });
  }
});

/**
 * @openapi
 * /api/admin/teachers/{id}:
 *   delete:
 *     summary: Eliminar profesor (Solo Victoria)
 *     tags: [Administración]
 *     security:
 *       - UserDniHeader: []
 *     responses:
 *       200:
 *         description: Profesor eliminado.
 */
router.delete('/teachers/:id', requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const teacher = await prisma.adminUser.findUnique({ where: { id } });
    if (!teacher) {
      return res.status(404).json({ error: 'Profesor no encontrado.' });
    }
    if (teacher.role === 'SUPER_ADMIN') {
      return res.status(400).json({ error: 'No se puede eliminar una cuenta de Super Admin.' });
    }

    await prisma.adminUser.delete({ where: { id } });
    return res.json({ message: 'Profesor eliminado correctamente.' });
  } catch (error) {
    return res.status(500).json({ error: 'Error al eliminar profesor.' });
  }
});

/**
 * @openapi
 * /api/admin/students:
 *   post:
 *     summary: Crear nueva alumna (Solo Victoria)
 *     tags: [Alumnas ABM]
 *     security:
 *       - UserDniHeader: []
 *     responses:
 *       201:
 *         description: Alumna creada exitosamente.
 */
router.post('/students', requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const { firstName, lastName, dni, status, notes, phone, authorizedPeople, plan, schedule, inactiveMonths } = req.body;
    let { shift } = req.body;
    if (!firstName || !lastName || !dni || (!shift && !plan)) {
      return res.status(400).json({ error: 'Nombre, Apellido, DNI y Plan/Turno son requeridos.' });
    }

    // Plan de cuota + cronograma por día
    let planData: any = {};
    if (plan) {
      const result = validatePlanSchedule(plan, schedule);
      if ('error' in result) return res.status(400).json({ error: result.error });
      planData = { plan, monthlyFee: STUDENT_PLANS[plan].fee, schedule: result.schedule };
      shift = result.schedule[0]?.shift || STUDENT_PLANS[plan].label;
    }

    const cleanDni = dni.trim();
    const existing = await prisma.student.findUnique({ where: { dni: cleanDni } });
    if (existing) {
      return res.status(400).json({ error: 'Ya existe una alumna registrada con este DNI.' });
    }

    const validStatus = ['ACTIVE', 'TEMPORARILY_INACTIVE', 'INACTIVE'].includes(status)
      ? status
      : 'ACTIVE';

    // Filtrar únicamente personas autorizadas con nombre y DNI válidos
    const validPeople = Array.isArray(authorizedPeople)
      ? authorizedPeople
          .filter((p: any) => p && typeof p.fullName === 'string' && p.fullName.trim() !== '' && typeof p.dni === 'string' && p.dni.trim() !== '')
          .map((p: any) => ({
            fullName: p.fullName.trim(),
            dni: p.dni.trim(),
            relationship: p.relationship && p.relationship.trim() ? p.relationship.trim() : 'Familiar',
            phone: p.phone ? p.phone.trim() : '',
          }))
      : [];

    const cleanInactiveMonths = normalizeInactiveMonths(inactiveMonths);
    if ((validStatus === 'TEMPORARILY_INACTIVE' || validStatus === 'INACTIVE') && cleanInactiveMonths.length === 0) {
      cleanInactiveMonths.push(getTodayDateString().slice(0, 7));
    }

    const student = await prisma.student.create({
      data: {
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        dni: cleanDni,
        shift: shift.trim(),
        status: validStatus,
        notes: notes ? notes.trim() : '',
        phone: phone && String(phone).trim() ? String(phone).trim() : null,
        inactiveMonths: cleanInactiveMonths,
        ...planData,
        authorizedPeople: {
          create: validPeople,
        },
      },
      include: {
        authorizedPeople: true,
        attendances: {
          where: { status: 'PRESENT' },
          select: {
            id: true,
            date: true,
            status: true,
            shift: true,
            isMakeup: true,
            makeupShift: true,
            createdAt: true,
            recordedBy: { select: { fullName: true } },
          },
        },
      },
    });

    return res.status(201).json(student);
  } catch (error: any) {
    console.error('Error al crear alumna:', error);
    return res.status(500).json({ error: `Error al crear la alumna: ${error?.message || String(error)}` });
  }
});

/**
 * @openapi
 * /api/admin/students/{id}:
 *   put:
 *     summary: Actualizar alumna y autorizados (Solo Victoria)
 *     tags: [Alumnas ABM]
 *     security:
 *       - UserDniHeader: []
 *     responses:
 *       200:
 *         description: Alumna actualizada.
 */
router.put('/students/:id', requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { firstName, lastName, dni, shift, status, notes, phone, authorizedPeople, plan, schedule, inactiveMonths } = req.body;

    const student = await prisma.student.findUnique({ where: { id } });
    if (!student) {
      return res.status(404).json({ error: 'Alumna no encontrada.' });
    }

    const updateData: any = {};
    if (plan) {
      const result = validatePlanSchedule(plan, schedule);
      if ('error' in result) return res.status(400).json({ error: result.error });
      updateData.plan = plan;
      updateData.monthlyFee = STUDENT_PLANS[plan].fee;
      updateData.schedule = result.schedule;
      updateData.shift = result.schedule[0]?.shift || STUDENT_PLANS[plan].label;
    }
    if (firstName) updateData.firstName = firstName.trim();
    if (lastName) updateData.lastName = lastName.trim();
    if (shift && !plan) updateData.shift = shift.trim();
    if (status && ['ACTIVE', 'TEMPORARILY_INACTIVE', 'INACTIVE'].includes(status)) {
      updateData.status = status;
    }
    if (inactiveMonths !== undefined) {
      updateData.inactiveMonths = normalizeInactiveMonths(inactiveMonths);
    } else if (status === 'TEMPORARILY_INACTIVE' || status === 'INACTIVE') {
      // Al pasar a inactiva temporal/inactiva sin editar explícitamente la lista, registrar el mes corriente como exento de cobro
      const currentMonth = getTodayDateString().slice(0, 7);
      const merged = new Set(normalizeInactiveMonths((student as any).inactiveMonths));
      merged.add(currentMonth);
      updateData.inactiveMonths = Array.from(merged).sort();
    } else if (status === 'ACTIVE' && student.status !== 'ACTIVE') {
      // Al reactivar a una alumna en el mes actual, mantener intactos los meses previos inactivos (ej. Noviembre)
      // pero quitar únicamente el mes actual si estaba marcado para que el mes en que retoma sí se cobre.
      const currentMonth = getTodayDateString().slice(0, 7);
      const existingInactive = normalizeInactiveMonths((student as any).inactiveMonths);
      if (existingInactive.includes(currentMonth)) {
        updateData.inactiveMonths = existingInactive.filter((m) => m !== currentMonth);
      }
    }
    if (notes !== undefined) updateData.notes = notes.trim();
    if (phone !== undefined) {
      updateData.phone = phone && String(phone).trim() ? String(phone).trim() : null;
    }

    if (dni && typeof dni === 'string' && dni.trim() !== '' && dni.trim() !== student.dni) {
      const cleanDni = dni.trim();
      const existing = await prisma.student.findUnique({ where: { dni: cleanDni } });
      if (existing) {
        return res.status(400).json({ error: 'Ya existe una alumna registrada con este DNI.' });
      }
      updateData.dni = cleanDni;
    }

    await prisma.student.update({
      where: { id },
      data: updateData,
    });

    if (Array.isArray(authorizedPeople)) {
      const validPeople = authorizedPeople
        .filter((p: any) => p && typeof p.fullName === 'string' && p.fullName.trim() !== '' && typeof p.dni === 'string' && p.dni.trim() !== '')
        .map((p: any) => ({
          studentId: id,
          fullName: p.fullName.trim(),
          dni: p.dni.trim(),
          relationship: p.relationship && p.relationship.trim() ? p.relationship.trim() : 'Familiar',
          phone: p.phone ? p.phone.trim() : '',
        }));

      await prisma.authorizedPerson.deleteMany({ where: { studentId: id } });
      if (validPeople.length > 0) {
        await prisma.authorizedPerson.createMany({
          data: validPeople,
        });
      }
    }

    const updatedStudent = await prisma.student.findUnique({
      where: { id },
      include: {
        authorizedPeople: true,
        attendances: {
          where: { status: 'PRESENT' },
          select: {
            id: true,
            date: true,
            status: true,
            shift: true,
            isMakeup: true,
            makeupShift: true,
            createdAt: true,
            recordedBy: { select: { fullName: true } },
          },
        },
      },
    });

    return res.json(updatedStudent);
  } catch (error) {
    console.error('Error al actualizar alumna:', error);
    return res.status(500).json({ error: 'Error al actualizar la alumna.' });
  }
});

/**
 * @openapi
 * /api/admin/students/{id}:
 *   delete:
 *     summary: Dar de baja alumna (Solo Victoria)
 *     tags: [Alumnas ABM]
 *     security:
 *       - UserDniHeader: []
 *     responses:
 *       200:
 *         description: Alumna eliminada.
 */
router.delete('/students/:id', requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const student = await prisma.student.findUnique({ where: { id } });
    if (!student) {
      return res.status(404).json({ error: 'Alumna no encontrada.' });
    }

    await prisma.student.delete({ where: { id } });
    return res.json({ message: 'Alumna dada de baja exitosamente.' });
  } catch (error) {
    return res.status(500).json({ error: 'Error al eliminar la alumna.' });
  }
});

export default router;
