import { Router, Response } from 'express';
import { prisma } from '../utils/prisma';
import { getTodayDateString, getTodayDayName } from '../utils/date';
import { OFFICIAL_SHIFTS } from './student.routes';
import { studentAttendsShift, isMakeupDisabledShift, isStudentMakeupDisabled, getMakeupWindowStartDate, MAKEUP_WINDOW_DAYS } from '../utils/plans';
import { isPickupEnabledForShift } from '../utils/classCancellations';
import {
  sendPushToSuperAdmins,
  buildMakeupRequestAdminPushPayload,
  buildMakeupCancelAdminPushPayload,
} from '../utils/webPush';
import {
  AuthenticatedRequest,
  requireAuth,
  requireAdminOrSuperAdmin,
  canAccessStudent,
} from '../utils/auth';

const router = Router();

/**
 * @openapi
 * /api/attendance/today:
 *   get:
 *     summary: Obtener la asistencia por turno y fecha opcional (Supabase PostgreSQL)
 *     tags: [Asistencia]
 *     parameters:
 *       - in: query
 *         name: shift
 *         schema:
 *           type: string
 *       - in: query
 *         name: date
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Lista de asistencias registradas y alumnas del turno.
 */
router.get('/today', requireAdminOrSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const selectedDate = (req.query.date as string) || getTodayDateString();
  const todayDayName = getTodayDayName();
  const cancellationIdQuery = typeof req.query.cancellationId === 'string' && req.query.cancellationId.trim()
    ? req.query.cancellationId.trim()
    : null;
  let targetShift = (req.query.shift as string) || (new Date(`${selectedDate}T12:00:00`).getDay() === 2 || new Date(`${selectedDate}T12:00:00`).getDay() === 4 ? 'Martes y Jueves de 16 a 18' : OFFICIAL_SHIFTS[0]);

  try {
    // Modo clase reprogramada (recuperación grupal): carga exactamente las alumnas afectadas + sus respuestas RSVP
    if (cancellationIdQuery) {
      const recoveryClass = await prisma.classCancellation.findUnique({
        where: { id: cancellationIdQuery },
        include: {
          rsvps: { select: { studentId: true, response: true, respondedAt: true } },
        },
      });

      if (!recoveryClass || recoveryClass.status === 'RESTORED' || !recoveryClass.rescheduledDate) {
        return res.status(404).json({ error: 'Clase reprogramada no encontrada.' });
      }

      const recoveryDate = recoveryClass.rescheduledDate;
      targetShift = recoveryClass.originalShift;

      const snapshotIds = Array.isArray(recoveryClass.affectedStudentIds)
        ? (recoveryClass.affectedStudentIds as unknown[]).filter((x): x is string => typeof x === 'string')
        : [];

      let affectedStudents = snapshotIds.length > 0
        ? await prisma.student.findMany({
            where: { id: { in: snapshotIds } },
            include: { authorizedPeople: true },
            orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
          })
        : [];

      if (affectedStudents.length === 0) {
        const candidates = await prisma.student.findMany({
          where: {
            status: 'ACTIVE',
            OR: [{ shift: targetShift }, { plan: { not: null } }],
          },
          include: { authorizedPeople: true },
          orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
        });
        affectedStudents = candidates.filter((s) => studentAttendsShift(s, targetShift, recoveryClass.originalDate));
      }

      const existingAttendances = await prisma.attendanceRecord.findMany({
        where: {
          date: recoveryDate,
          OR: [{ classCancellationId: recoveryClass.id }, { shift: targetShift }],
        },
        include: {
          student: { include: { authorizedPeople: true } },
          recordedBy: { select: { fullName: true, dni: true } },
          pickups: {
            include: {
              authorizedPerson: true,
              recordedBy: { select: { fullName: true, dni: true } },
            },
          },
        },
      });

      const attendanceMap = new Map(existingAttendances.map((r) => [r.studentId, r]));
      const rsvpMap = new Map(recoveryClass.rsvps.map((r) => [r.studentId, r.response]));

      const result = affectedStudents.map((student) => {
        const record = attendanceMap.get(student.id);
        return {
          student,
          attendanceId: record?.id || null,
          status: record?.status || null,
          isMakeup: false,
          makeupShift: null as string | null,
          classCancellationId: recoveryClass.id,
          rsvpResponse: (rsvpMap.get(student.id) as 'YES' | 'NO') || null,
          date: recoveryDate,
          recordedBy: record?.recordedBy || null,
          pickups: record?.pickups || [],
        };
      });

      let assistants: any[] = [];
      try {
        assistants = await prisma.shiftAssistant.findMany({
          where: { date: recoveryDate, shift: targetShift },
          include: { teacher: { select: { id: true, fullName: true, dni: true } } },
          orderBy: { createdAt: 'asc' },
        });
      } catch {
        assistants = [];
      }

      return res.json({
        date: recoveryDate,
        shift: targetShift,
        todayDayName,
        students: result,
        assistants,
        isRecoverySession: true,
        pickupEnabled: isPickupEnabledForShift(targetShift),
        activeRecoveryCancellation: {
          id: recoveryClass.id,
          originalDate: recoveryClass.originalDate,
          originalShift: recoveryClass.originalShift,
          status: recoveryClass.status,
          reason: recoveryClass.reason,
          rescheduledDate: recoveryClass.rescheduledDate,
          rescheduledStartTime: recoveryClass.rescheduledStartTime,
          rescheduledEndTime: recoveryClass.rescheduledEndTime,
          rescheduledNotes: recoveryClass.rescheduledNotes,
          pickupEnabled: isPickupEnabledForShift(recoveryClass.originalShift),
        },
      });
    }

    // Alumnas del turno (ACTIVE): legado por turno fijo, o con plan según su cronograma por día
    const candidateStudents = await prisma.student.findMany({
      where: {
        status: 'ACTIVE',
        OR: [{ shift: targetShift }, { plan: { not: null } }],
      },
      include: { authorizedPeople: true },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    });
    const studentsInShift = candidateStudents.filter((s) => studentAttendsShift(s, targetShift, selectedDate));

    // Registros de asistencia existentes específicamente para la fecha Y TURNO seleccionados
    const existingAttendances = await prisma.attendanceRecord.findMany({
      where: {
        date: selectedDate,
        OR: [
          { shift: targetShift },
          { makeupShift: targetShift },
          { shift: '' },
        ],
      },
      include: {
        student: { include: { authorizedPeople: true } },
        recordedBy: { select: { fullName: true, dni: true } },
        pickups: {
          include: {
            authorizedPerson: true,
            recordedBy: { select: { fullName: true, dni: true } },
          },
        },
      },
    });

    const attendanceMap = new Map();
    existingAttendances.forEach(record => {
      if (!record.shift || record.shift === targetShift || (record.isMakeup && record.makeupShift === targetShift)) {
        attendanceMap.set(record.studentId, record);
      }
    });

    // Construir lista del turno habitual (NUNCA son recuperatorio en su propio turno)
    const result = studentsInShift.map(student => {
      const record = attendanceMap.get(student.id);
      return {
        student,
        attendanceId: record?.id || null,
        status: record?.status || null,
        isMakeup: false, // En su propio turno habitual NUNCA es recuperatorio
        makeupShift: null as string | null,
        date: selectedDate,
        recordedBy: record?.recordedBy || null,
        pickups: record?.pickups || [],
      };
    });

    // Agregar alumnas de recuperatorio que asistieron en esta fecha Y TURNO (de otro turno habitual o día no habitual)
    const makeupRecords = existingAttendances.filter(record =>
      record.student &&
      (record.isMakeup || !studentAttendsShift(record.student, targetShift, selectedDate)) &&
      (record.makeupShift === targetShift || record.shift === targetShift)
    );

    makeupRecords.forEach(record => {
      if (!result.some(r => r.student.id === record.studentId)) {
        result.push({
          student: record.student,
          attendanceId: record.id,
          status: record.status,
          isMakeup: true,
          makeupShift: record.makeupShift || targetShift,
          date: selectedDate,
          recordedBy: record.recordedBy || null,
          pickups: record.pickups || [],
        });
      }
    });

    // Buscar profesoras ayudantes / acompañantes para la fecha y turno
    let assistants: any[] = [];
    try {
      assistants = await prisma.shiftAssistant.findMany({
        where: { date: selectedDate, shift: targetShift },
        include: { teacher: { select: { id: true, fullName: true, dni: true } } },
        orderBy: { createdAt: 'asc' },
      });
    } catch (e) {
      assistants = [];
    }

    // Buscar cancelación activa para esta fecha/turno y recuperaciones agendadas para esta fecha
    let cancellationForDateShift: any = null;
    let recoveryCancellationsForDate: any[] = [];
    try {
      const [foundCancel, foundRecoveries] = await Promise.all([
        prisma.classCancellation.findFirst({
          where: {
            originalDate: selectedDate,
            originalShift: targetShift,
            status: { not: 'RESTORED' },
          },
          select: {
            id: true,
            originalDate: true,
            originalShift: true,
            status: true,
            reason: true,
            rescheduledDate: true,
            rescheduledStartTime: true,
            rescheduledEndTime: true,
          },
        }),
        prisma.classCancellation.findMany({
          where: {
            rescheduledDate: selectedDate,
            status: { in: ['RESCHEDULED', 'COMPLETED'] },
          },
          select: {
            id: true,
            originalDate: true,
            originalShift: true,
            status: true,
            reason: true,
            rescheduledDate: true,
            rescheduledStartTime: true,
            rescheduledEndTime: true,
          },
          orderBy: { rescheduledStartTime: 'asc' },
        }),
      ]);
      cancellationForDateShift = foundCancel;
      recoveryCancellationsForDate = foundRecoveries.map((r) => ({
        ...r,
        pickupEnabled: isPickupEnabledForShift(r.originalShift),
      }));
    } catch {
      cancellationForDateShift = null;
      recoveryCancellationsForDate = [];
    }

    return res.json({
      date: selectedDate,
      shift: targetShift,
      todayDayName,
      students: result,
      assistants,
      cancellation: cancellationForDateShift,
      recoveryCancellations: recoveryCancellationsForDate,
    });
  } catch (error) {
    console.warn('⚠️ Base de datos inaccesible en /attendance/today, usando fallback:', error);
    return res.json({
      date: selectedDate,
      shift: targetShift,
      todayDayName,
      students: [],
      assistants: [],
    });
  }
});

/**
 * @openapi
 * /api/attendance:
 *   post:
 *     summary: Registrar o actualizar la asistencia por turno (Soporta múltiples asistencias por día en distintos turnos)
 *     tags: [Asistencia]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [studentId, status]
 *             properties:
 *               studentId:
 *                 type: string
 *               status:
 *                 type: string
 *                 enum: [PRESENT, ABSENT]
 *               date:
 *                 type: string
 *               isMakeup:
 *                 type: boolean
 *               makeupShift:
 *                 type: string
 *               shift:
 *                 type: string
 *               recordedByAdminId:
 *                 type: string
 *     responses:
 *       200:
 *         description: Asistencia guardada.
 */
router.post('/', requireAdminOrSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { studentId, status, date, isMakeup, makeupShift, shift, recordedByAdminId, classCancellationId } = req.body;
    const targetDate = date || getTodayDateString();

    if (!studentId || !['PRESENT', 'ABSENT', 'PENDING'].includes(status)) {
      return res.status(400).json({ error: 'studentId y estado válido (PRESENT/ABSENT/PENDING) son requeridos.' });
    }

    const student = await prisma.student.findUnique({ where: { id: studentId } });
    const targetShift = shift || (isMakeup ? makeupShift : student?.shift) || '';
    const linkedCancellationId = typeof classCancellationId === 'string' && classCancellationId.trim()
      ? classCancellationId.trim()
      : null;

    // Solo es recuperatorio individual si NO es una clase de recuperación grupal y asiste fuera de su cronograma habitual
    const isHabitual = Boolean(student && studentAttendsShift(student, targetShift, targetDate));
    const isActuallyMakeup = linkedCancellationId ? false : (Boolean(isMakeup) && !isHabitual);
    const finalMakeupShift = isActuallyMakeup ? (makeupShift || targetShift) : null;

    const record = await prisma.attendanceRecord.upsert({
      where: {
        studentId_date_shift: {
          studentId,
          date: targetDate,
          shift: targetShift,
        },
      },
      update: {
        status,
        isMakeup: isActuallyMakeup,
        makeupShift: finalMakeupShift,
        recordedByAdminId: recordedByAdminId || null,
        ...(linkedCancellationId ? { classCancellationId: linkedCancellationId } : {}),
      },
      create: {
        studentId,
        date: targetDate,
        shift: targetShift,
        status,
        isMakeup: isActuallyMakeup,
        makeupShift: finalMakeupShift,
        recordedByAdminId: recordedByAdminId || null,
        ...(linkedCancellationId ? { classCancellationId: linkedCancellationId } : {}),
      },
      include: {
        student: true,
        recordedBy: { select: { fullName: true } },
      },
    });

    // Al registrar asistencia de una clase reprogramada, marcar automáticamente la recuperación como COMPLETED
    if (linkedCancellationId && (status === 'PRESENT' || status === 'ABSENT')) {
      await prisma.classCancellation.updateMany({
        where: { id: linkedCancellationId, status: 'RESCHEDULED' },
        data: { status: 'COMPLETED' },
      });
    }

    return res.json(record);
  } catch (error) {
    console.error('Error al guardar asistencia:', error);
    return res.status(500).json({ error: 'Error al registrar la asistencia en Supabase.' });
  }
});

/**
 * @openapi
 * /api/attendance/makeup-request:
 *   post:
 *     summary: Solicitar o agendar una clase recuperatoria
 *     tags: [Asistencia]
 */
router.post('/makeup-request', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { studentId, date, shift } = req.body;
    if (!studentId || !date || !shift) {
      return res.status(400).json({ error: 'studentId, date y shift son requeridos.' });
    }
    if (!canAccessStudent(req.auth, String(studentId))) {
      return res.status(403).json({ error: 'Acceso denegado. Solo podés agendar recuperatorios para tu propia alumna.' });
    }

    const student = await prisma.student.findUnique({ where: { id: studentId } });
    if (!student) {
      return res.status(404).json({ error: 'Alumna no encontrada.' });
    }

    const targetShift = String(shift);
    const targetDate = String(date);

    // 🔒 REGLA: El turno 16:45 a 18 hs. no tiene habilitado el sistema de recuperación (ni origen ni destino)
    if (isStudentMakeupDisabled(student)) {
      return res.status(400).json({
        error: 'Las clases de recuperación no están habilitadas para el turno de 16:45 a 18 hs.',
      });
    }
    if (isMakeupDisabledShift(targetShift)) {
      return res.status(400).json({
        error: 'El turno de 16:45 a 18 hs. no está disponible para recuperar clases.',
      });
    }

    // 🔒 REGLA: Si ya tiene una clase de recuperación pendiente, está prohibido anotarse en otra
    const existingPending = await prisma.attendanceRecord.findFirst({
      where: {
        studentId,
        isMakeup: true,
        status: 'PENDING',
      },
    });
    if (existingPending) {
      return res.status(400).json({
        error: `Ya tenés una clase de recuperación agendada para el ${existingPending.date}. Cancelala si deseás elegir otra fecha.`,
      });
    }

    // 🔒 REGLA: No se puede agendar recuperatorio en el turno y día habitual de la alumna
    if (studentAttendsShift(student, targetShift, targetDate)) {
      return res.status(400).json({
        error: 'No podés agendar una clase de recuperación en tu propio día u horario habitual.',
      });
    }

    // 🔒 REGLA: Las ausencias se pueden recuperar desde hoy hasta 30 días corridos para atrás (más no)
    const todayStr = getTodayDateString();
    const makeupWindowStart = getMakeupWindowStartDate(todayStr);

    const absencesCount = await prisma.attendanceRecord.count({
      where: {
        studentId,
        status: 'ABSENT',
        isMakeup: false,
        date: {
          gte: makeupWindowStart,
          lte: todayStr,
        },
      },
    });

    const makeupsCount = await prisma.attendanceRecord.count({
      where: {
        studentId,
        isMakeup: true,
        date: {
          gte: makeupWindowStart,
        },
      },
    });

    if (absencesCount === 0) {
      return res.status(400).json({
        error: `No tenés ausencias registradas en los últimos ${MAKEUP_WINDOW_DAYS} días para recuperar.`,
      });
    }

    if (makeupsCount >= absencesCount) {
      return res.status(400).json({
        error: `Solo podés recuperar tantas clases como ausencias tengas en los últimos ${MAKEUP_WINDOW_DAYS} días (${absencesCount}). Ya alcanzaste el límite disponible.`,
      });
    }

    const record = await prisma.attendanceRecord.upsert({
      where: {
        studentId_date_shift: {
          studentId,
          date: targetDate,
          shift: targetShift,
        },
      },
      update: {
        status: 'PENDING',
        isMakeup: true,
        makeupShift: targetShift,
      },
      create: {
        studentId,
        date: targetDate,
        shift: targetShift,
        status: 'PENDING',
        isMakeup: true,
        makeupShift: targetShift,
      },
      include: {
        student: true,
      },
    });

    // Notificar exclusivamente a Super Admin (Victoria) sobre el nuevo recuperatorio agendado
    try {
      await sendPushToSuperAdmins(
        buildMakeupRequestAdminPushPayload({
          recordId: record.id,
          studentFirstName: student.firstName,
          studentLastName: student.lastName,
          date: targetDate,
          shift: targetShift,
        })
      );
    } catch (pushErr) {
      console.warn('⚠️ No se pudo notificar a Super Admin sobre nuevo recuperatorio:', pushErr);
    }

    return res.status(201).json(record);
  } catch (error) {
    console.error('Error al registrar solicitud de recuperación:', error);
    return res.status(500).json({ error: 'Error al registrar solicitud de recuperación.' });
  }
});

/**
 * @openapi
 * /api/attendance/makeup-request/{id}:
 *   delete:
 *     summary: Cancelar una clase de recuperación agendada pendiente
 *     tags: [Asistencia]
 */
router.delete('/makeup-request/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  try {
    const record = await prisma.attendanceRecord.findUnique({
      where: { id },
      include: { student: { select: { firstName: true, lastName: true } } },
    });
    if (!record) {
      return res.json({ success: true, message: 'La clase de recuperación ya fue cancelada.' });
    }
    if (!canAccessStudent(req.auth, record.studentId)) {
      return res.status(403).json({ error: 'Acceso denegado. No tenés permiso para cancelar este recuperatorio.' });
    }
    if (!record.isMakeup || record.status !== 'PENDING') {
      return res.status(400).json({ error: 'Solo se pueden cancelar recuperatorios que estén pendientes de asistencia.' });
    }
    await prisma.attendanceRecord.delete({ where: { id } });

    // Notificar exclusivamente a Super Admin (Victoria) sobre la cancelación del recuperatorio
    if (record.student) {
      try {
        await sendPushToSuperAdmins(
          buildMakeupCancelAdminPushPayload({
            recordId: record.id,
            studentFirstName: record.student.firstName,
            studentLastName: record.student.lastName,
            date: record.date,
            shift: record.makeupShift || record.shift,
          })
        );
      } catch (pushErr) {
        console.warn('⚠️ No se pudo notificar a Super Admin sobre cancelación de recuperatorio:', pushErr);
      }
    }

    return res.json({ success: true, message: 'Clase de recuperación cancelada exitosamente.' });
  } catch (error) {
    console.error('Error al cancelar recuperatorio:', error);
    return res.status(500).json({ error: 'Error al cancelar la clase de recuperación.' });
  }
});

/**
 * @openapi
 * /api/attendance/history:
 *   get:
 *     summary: Consultar historial de asistencias pasadas
 *     tags: [Asistencia]
 *     parameters:
 *       - in: query
 *         name: date
 *         schema:
 *           type: string
 *       - in: query
 *         name: shift
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Registros históricos de asistencias y retiros.
 */
router.get('/history', requireAdminOrSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { date, shift } = req.query;

    const whereCondition: any = {};
    if (date) {
      whereCondition.date = String(date);
    }
    if (shift && String(shift) !== 'ALL' && String(shift).trim() !== '') {
      const shiftStr = String(shift).trim();
      whereCondition.OR = [
        { student: { shift: shiftStr } },
        { shift: shiftStr },
        { makeupShift: shiftStr },
      ];
    }

    const records = await prisma.attendanceRecord.findMany({
      where: whereCondition,
      include: {
        student: {
          include: { authorizedPeople: true },
        },
        recordedBy: { select: { fullName: true } },
        pickups: {
          include: {
            authorizedPerson: true,
            recordedBy: { select: { fullName: true } },
          },
        },
      },
      orderBy: [{ date: 'desc' }, { student: { lastName: 'asc' } }],
    });

    // Normalizar isMakeup: si el turno y fecha corresponden al cronograma habitual, NUNCA es recuperatorio
    const sanitizedRecords = records.map((record) => {
      const isActualMakeup =
        Boolean(record.isMakeup) &&
        Boolean(record.student && !studentAttendsShift(record.student, record.makeupShift || record.shift, record.date));
      return {
        ...record,
        isMakeup: isActualMakeup,
        makeupShift: isActualMakeup ? record.makeupShift || record.shift : null,
      };
    });

    return res.json(sanitizedRecords);
  } catch (error) {
    console.warn('⚠️ Base de datos inaccesible en /attendance/history, retornando lista vacia:', error);
    return res.json([]);
  }
});

/**
 * @openapi
 * /api/attendance/teachers:
 *   get:
 *     summary: Obtener lista pública de profesores para seleccionar acompañantes
 *     tags: [Asistencia]
 */
router.get('/teachers', requireAdminOrSuperAdmin, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const teachers = await prisma.adminUser.findMany({
      select: { id: true, fullName: true, dni: true, role: true },
      orderBy: { fullName: 'asc' },
    });
    return res.json(teachers);
  } catch (error) {
    return res.json([]);
  }
});

/**
 * @openapi
 * /api/attendance/assistants:
 *   get:
 *     summary: Obtener profesoras acompañantes por fecha y turno
 *     tags: [Asistencia]
 */
router.get('/assistants', requireAdminOrSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const selectedDate = (req.query.date as string) || getTodayDateString();
  const shift = req.query.shift as string;

  try {
    const whereCondition: any = { date: selectedDate };
    if (shift && shift !== 'ALL') {
      whereCondition.shift = shift;
    }

    const assistants = await prisma.shiftAssistant.findMany({
      where: whereCondition,
      include: { teacher: { select: { id: true, fullName: true, dni: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return res.json(assistants);
  } catch (error) {
    return res.json([]);
  }
});

/**
 * @openapi
 * /api/attendance/assistants:
 *   post:
 *     summary: Asignar profesora acompañante / ayudante a un turno y fecha
 *     tags: [Asistencia]
 */
router.post('/assistants', requireAdminOrSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const { date, shift, teacherId } = req.body;
  if (!date || !shift || !teacherId) {
    return res.status(400).json({ error: 'date, shift y teacherId son requeridos.' });
  }

  try {
    const record = await prisma.shiftAssistant.upsert({
      where: {
        date_shift_teacherId: {
          date: String(date),
          shift: String(shift),
          teacherId: String(teacherId),
        },
      },
      update: {},
      create: {
        date: String(date),
        shift: String(shift),
        teacherId: String(teacherId),
      },
      include: { teacher: { select: { id: true, fullName: true, dni: true } } },
    });
    return res.json(record);
  } catch (error) {
    console.error('Error al guardar profesora ayudante:', error);
    return res.status(500).json({ error: 'Error al registrar profesora ayudante.' });
  }
});

/**
 * @openapi
 * /api/attendance/assistants/:id:
 *   delete:
 *     summary: Quitar profesora acompañante / ayudante
 *     tags: [Asistencia]
 */
router.delete('/assistants/:id', requireAdminOrSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  try {
    await prisma.shiftAssistant.delete({ where: { id } });
    return res.json({ success: true });
  } catch (error) {
    return res.status(500).json({ error: 'Error al eliminar profesora ayudante.' });
  }
});

/**
 * @openapi
 * /api/attendance/student/{studentId}:
 *   get:
 *     summary: Obtener historial completo de asistencias de una alumna
 *     tags: [Asistencia]
 */
router.get('/student/:studentId', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const { studentId } = req.params;
  if (!canAccessStudent(req.auth, studentId)) {
    return res.status(403).json({ error: 'Acceso denegado. No tenés permiso para consultar las asistencias de esta alumna.' });
  }
  try {
    const records = await prisma.attendanceRecord.findMany({
      where: { studentId },
      include: {
        recordedBy: { select: { fullName: true, dni: true } },
        pickups: {
          include: {
            authorizedPerson: true,
            recordedBy: { select: { fullName: true, dni: true } },
          },
        },
      },
      orderBy: { date: 'desc' },
    });
    return res.json(records);
  } catch (error) {
    console.error('Error al obtener asistencias de la alumna:', error);
    return res.status(500).json({ error: 'Error al obtener asistencias de la alumna.' });
  }
});

/**
 * @openapi
 * /api/attendance/{id}:
 *   delete:
 *     summary: Eliminar registro de asistencia (para corregir marcas erróneas)
 *     tags: [Asistencia]
 */
router.delete('/:id', requireAdminOrSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  try {
    const record = await prisma.attendanceRecord.findUnique({ where: { id } });
    if (!record) {
      return res.status(404).json({ error: 'Registro de asistencia no encontrado.' });
    }
    await prisma.attendanceRecord.delete({ where: { id } });
    return res.json({ success: true, message: 'Asistencia eliminada exitosamente.' });
  } catch (error) {
    console.error('Error al eliminar asistencia:', error);
    return res.status(500).json({ error: 'Error al eliminar el registro de asistencia.' });
  }
});

export default router;
