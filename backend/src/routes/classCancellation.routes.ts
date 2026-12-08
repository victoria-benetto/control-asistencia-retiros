import { Router, Response } from 'express';
import { prisma } from '../utils/prisma';
import { studentAttendsShift } from '../utils/plans';
import { sendPushToSubscriptions } from '../utils/webPush';
import {
  AuthenticatedRequest,
  requireAuth,
  requireAdminOrSuperAdmin,
  requireSuperAdmin,
  canAccessStudent,
} from '../utils/auth';
import {
  isPickupEnabledForShift,
  isValidIsoDate,
  isValidTimeHHmm,
  getVotingDeadline,
  isRsvpVotingOpen,
  formatTimeAR,
  formatDateShortAR,
  computeRsvpSummary,
  buildCancellationPushPayload,
  buildReschedulePushPayload,
  buildRestorePushPayload,
} from '../utils/classCancellations';

const router = Router();

interface AffectedStudentLite {
  id: string;
  firstName: string;
  lastName: string;
  dni: string;
  phone: string | null;
  shift: string;
}

function parseAffectedIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

async function resolveAffectedStudents(
  originalShift: string,
  originalDate: string,
  snapshotIds?: string[]
): Promise<AffectedStudentLite[]> {
  if (snapshotIds && snapshotIds.length > 0) {
    const found = await prisma.student.findMany({
      where: { id: { in: snapshotIds } },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        dni: true,
        phone: true,
        shift: true,
      },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    });
    if (found.length > 0) return found;
  }

  const candidates = await prisma.student.findMany({
    where: {
      status: 'ACTIVE',
      OR: [{ shift: originalShift }, { plan: { not: null } }],
    },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      dni: true,
      phone: true,
      shift: true,
      plan: true,
      schedule: true,
    },
    orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
  });

  return candidates
    .filter((s) => studentAttendsShift(s, originalShift, originalDate))
    .map(({ id, firstName, lastName, dni, phone, shift }) => ({
      id,
      firstName,
      lastName,
      dni,
      phone,
      shift,
    }));
}

async function dispatchPushToStudents(studentIds: string[], payload: ReturnType<typeof buildCancellationPushPayload>) {
  if (studentIds.length === 0) {
    return {
      sent: 0,
      failed: 0,
      totalStudents: 0,
      studentsWithPush: 0,
      withoutPush: 0,
      sentAt: new Date().toISOString(),
    };
  }

  const subscriptions = await prisma.pushSubscription.findMany({
    where: { studentId: { in: studentIds } },
    select: { id: true, studentId: true, endpoint: true, p256dh: true, auth: true },
  });

  const uniqueStudentsWithPush = new Set(subscriptions.map((s) => s.studentId));
  const result = await sendPushToSubscriptions(subscriptions, payload);

  return {
    sent: result.sent,
    failed: result.failed,
    totalStudents: studentIds.length,
    studentsWithPush: uniqueStudentsWithPush.size,
    withoutPush: Math.max(0, studentIds.length - uniqueStudentsWithPush.size),
    sentAt: new Date().toISOString(),
  };
}

async function enrichCancellationForAdmin(cancellation: any) {
  const snapshotIds = parseAffectedIds(cancellation.affectedStudentIds);
  const affectedStudents = await resolveAffectedStudents(
    cancellation.originalShift,
    cancellation.originalDate,
    snapshotIds
  );

  const studentIds = affectedStudents.map((s) => s.id);
  const subscriptions = studentIds.length
    ? await prisma.pushSubscription.findMany({
        where: { studentId: { in: studentIds } },
        select: { studentId: true },
      })
    : [];
  const withPushSet = new Set(subscriptions.map((s) => s.studentId));
  const withoutPushStudents = affectedStudents
    .filter((s) => !withPushSet.has(s.id))
    .map((s) => ({
      id: s.id,
      firstName: s.firstName,
      lastName: s.lastName,
      phone: s.phone,
    }));

  const rsvps: Array<{ studentId: string; response: string; respondedAt: Date }> = cancellation.rsvps || [];
  const rsvpMap = new Map(rsvps.map((r) => [r.studentId, r]));

  const yes: Array<AffectedStudentLite & { respondedAt: string }> = [];
  const no: Array<AffectedStudentLite & { respondedAt: string }> = [];
  const pending: AffectedStudentLite[] = [];

  for (const st of affectedStudents) {
    const vote = rsvpMap.get(st.id);
    if (vote?.response === 'YES') {
      yes.push({ ...st, respondedAt: vote.respondedAt.toISOString() });
    } else if (vote?.response === 'NO') {
      no.push({ ...st, respondedAt: vote.respondedAt.toISOString() });
    } else {
      pending.push(st);
    }
  }

  const deadline = getVotingDeadline(cancellation.rescheduledDate, cancellation.rescheduledStartTime);
  const votingOpen =
    cancellation.status === 'RESCHEDULED' &&
    isRsvpVotingOpen(cancellation.rescheduledDate, cancellation.rescheduledStartTime);

  const recoveryAttendances: Array<{ status: string }> = cancellation.recoveryAttendances || [];
  const presentCount = recoveryAttendances.filter((a) => a.status === 'PRESENT').length;
  const absentCount = recoveryAttendances.filter((a) => a.status === 'ABSENT').length;

  return {
    id: cancellation.id,
    originalDate: cancellation.originalDate,
    originalShift: cancellation.originalShift,
    status: cancellation.status,
    reason: cancellation.reason,
    cancelledAt: cancellation.cancelledAt,
    cancelledBy: cancellation.cancelledBy || null,
    rescheduledDate: cancellation.rescheduledDate,
    rescheduledStartTime: cancellation.rescheduledStartTime,
    rescheduledEndTime: cancellation.rescheduledEndTime,
    rescheduledNotes: cancellation.rescheduledNotes,
    rescheduledAt: cancellation.rescheduledAt,
    rescheduledBy: cancellation.rescheduledBy || null,
    restoredAt: cancellation.restoredAt,
    restoredBy: cancellation.restoredBy || null,
    cancelPushStats: cancellation.cancelPushStats || null,
    reschedulePushStats: cancellation.reschedulePushStats || null,
    pickupEnabled: isPickupEnabledForShift(cancellation.originalShift),
    affectedCount: affectedStudents.length,
    withoutPushStudents,
    isVotingOpen: votingOpen,
    votingClosesAt: deadline ? deadline.toISOString() : null,
    votingClosesAtLabel: deadline ? formatTimeAR(deadline) : null,
    rsvpSummary: computeRsvpSummary(affectedStudents.length, rsvps),
    rsvpDetails: { yes, no, pending },
    recoveryAttendanceStats: {
      present: presentCount,
      absent: absentCount,
      totalMarked: presentCount + absentCount,
    },
  };
}

function serializeCancellationForParent(cancellation: any, studentId: string) {
  const snapshotIds = parseAffectedIds(cancellation.affectedStudentIds);
  const rsvps: Array<{ studentId: string; response: string; respondedAt: Date }> = cancellation.rsvps || [];
  const totalInvited = Math.max(snapshotIds.length, rsvps.length);
  const myVote = rsvps.find((r) => r.studentId === studentId) || null;
  const deadline = getVotingDeadline(cancellation.rescheduledDate, cancellation.rescheduledStartTime);
  const votingOpen =
    cancellation.status === 'RESCHEDULED' &&
    isRsvpVotingOpen(cancellation.rescheduledDate, cancellation.rescheduledStartTime);

  // PRIVACIDAD ESTRICTA: jamás devolver nombres, IDs ni lista de votos de otras alumnas
  return {
    id: cancellation.id,
    originalDate: cancellation.originalDate,
    originalShift: cancellation.originalShift,
    status: cancellation.status,
    reason: cancellation.reason,
    cancelledAt: cancellation.cancelledAt,
    rescheduledDate: cancellation.rescheduledDate,
    rescheduledStartTime: cancellation.rescheduledStartTime,
    rescheduledEndTime: cancellation.rescheduledEndTime,
    rescheduledNotes: cancellation.rescheduledNotes,
    rescheduledAt: cancellation.rescheduledAt,
    pickupEnabled: isPickupEnabledForShift(cancellation.originalShift),
    myResponse: (myVote?.response as 'YES' | 'NO') || null,
    myRespondedAt: myVote?.respondedAt ? myVote.respondedAt.toISOString() : null,
    isVotingOpen: votingOpen,
    votingClosesAt: deadline ? deadline.toISOString() : null,
    votingClosesAtLabel: deadline ? formatTimeAR(deadline) : null,
    rsvpSummary: computeRsvpSummary(totalInvited, rsvps),
  };
}

async function resolveExistingAdminId(auth?: AuthenticatedRequest['auth']): Promise<string | null> {
  if (!auth) return null;
  if (auth.sub) {
    const byId = await prisma.adminUser.findUnique({ where: { id: auth.sub }, select: { id: true } });
    if (byId) return byId.id;
  }
  if (auth.dni) {
    const byDni = await prisma.adminUser.findUnique({ where: { dni: auth.dni }, select: { id: true } });
    if (byDni) return byDni.id;
  }
  return null;
}

const ADMIN_INCLUDE = {
  cancelledBy: { select: { id: true, fullName: true, dni: true } },
  rescheduledBy: { select: { id: true, fullName: true, dni: true } },
  restoredBy: { select: { id: true, fullName: true, dni: true } },
  rsvps: { select: { studentId: true, response: true, respondedAt: true } },
  recoveryAttendances: { select: { status: true } },
};

/**
 * GET /api/class-cancellations
 * Listar cancelaciones y reprogramaciones (Admin / Super Admin)
 */
router.get('/', requireAdminOrSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { status, shift, date, originalDate, rescheduledDate, includeRestored } = req.query;
    const where: any = {};

    if (status && String(status) !== 'ALL') {
      where.status = String(status);
    } else if (includeRestored !== 'true') {
      where.status = { not: 'RESTORED' };
    }

    if (shift && String(shift) !== 'ALL') {
      where.originalShift = String(shift);
    }

    if (date) {
      where.OR = [
        { originalDate: String(date) },
        { rescheduledDate: String(date) },
      ];
    } else {
      if (originalDate) where.originalDate = String(originalDate);
      if (rescheduledDate) where.rescheduledDate = String(rescheduledDate);
    }

    const records = await prisma.classCancellation.findMany({
      where,
      include: ADMIN_INCLUDE,
      orderBy: [{ originalDate: 'desc' }, { createdAt: 'desc' }],
    });

    const enriched = await Promise.all(records.map(enrichCancellationForAdmin));
    return res.json(enriched);
  } catch (error) {
    console.error('Error al listar clases canceladas:', error);
    return res.status(500).json({ error: 'Error al obtener clases canceladas.' });
  }
});

/**
 * GET /api/class-cancellations/student/:studentId
 * Cancelaciones y votaciones visibles para el portal de una alumna (estrictamente anónimo).
 */
router.get('/student/:studentId', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const { studentId } = req.params;
  if (!canAccessStudent(req.auth, studentId)) {
    return res.status(403).json({ error: 'Acceso denegado. No tenés permiso para ver las clases de esta alumna.' });
  }

  try {
    const student = await prisma.student.findUnique({ where: { id: studentId } });
    if (!student) {
      return res.status(404).json({ error: 'Alumna no encontrada.' });
    }

    const records = await prisma.classCancellation.findMany({
      where: { status: { not: 'RESTORED' } },
      include: {
        rsvps: { select: { studentId: true, response: true, respondedAt: true } },
      },
      orderBy: [{ originalDate: 'desc' }, { createdAt: 'desc' }],
    });

    const relevant = records.filter((rec) => {
      const snapshotIds = parseAffectedIds(rec.affectedStudentIds);
      if (snapshotIds.length > 0) {
        return snapshotIds.includes(student.id);
      }
      return studentAttendsShift(student, rec.originalShift, rec.originalDate);
    });

    return res.json(relevant.map((rec) => serializeCancellationForParent(rec, student.id)));
  } catch (error) {
    console.error('Error al consultar cancelaciones de alumna:', error);
    return res.status(500).json({ error: 'Error al consultar novedades de clases.' });
  }
});

/**
 * POST /api/class-cancellations
 * Cancelar una clase (EXCLUSIVO SUPER_ADMIN)
 */
router.post('/', requireSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const {
      originalDate,
      originalShift,
      reason,
      mode = 'PENDING_RESCHEDULE',
      rescheduledDate,
      rescheduledStartTime,
      rescheduledEndTime,
      rescheduledNotes,
      sendPush = true,
    } = req.body || {};

    if (!isValidIsoDate(originalDate)) {
      return res.status(400).json({ error: 'Fecha original inválida (formato YYYY-MM-DD).' });
    }
    if (!originalShift || !String(originalShift).trim()) {
      return res.status(400).json({ error: 'El turno original es obligatorio.' });
    }
    if (!reason || !String(reason).trim()) {
      return res.status(400).json({ error: 'Indicá el motivo de la cancelación.' });
    }
    if (!['PENDING_RESCHEDULE', 'RESCHEDULED', 'NO_RECOVERY'].includes(mode)) {
      return res.status(400).json({ error: 'Modalidad de cancelación inválida.' });
    }

    if (mode === 'RESCHEDULED') {
      if (!isValidIsoDate(rescheduledDate)) {
        return res.status(400).json({ error: 'Para reprogramar debés indicar una fecha válida (YYYY-MM-DD).' });
      }
      if (!isValidTimeHHmm(rescheduledStartTime)) {
        return res.status(400).json({ error: 'Para reprogramar debés indicar un horario de inicio válido (HH:mm).' });
      }
      if (rescheduledEndTime && !isValidTimeHHmm(rescheduledEndTime)) {
        return res.status(400).json({ error: 'El horario de fin debe tener formato HH:mm.' });
      }
      if (rescheduledEndTime && rescheduledEndTime <= rescheduledStartTime) {
        return res.status(400).json({ error: 'El horario de fin debe ser posterior al horario de inicio.' });
      }
    }

    const shiftClean = String(originalShift).trim();
    const reasonClean = String(reason).trim();

    const existingActive = await prisma.classCancellation.findFirst({
      where: {
        originalDate,
        originalShift: shiftClean,
        status: { not: 'RESTORED' },
      },
    });
    if (existingActive) {
      return res.status(409).json({
        error: 'Esta clase ya se encuentra cancelada para la fecha y turno seleccionados.',
      });
    }

    const affectedStudents = await resolveAffectedStudents(shiftClean, originalDate);
    const affectedStudentIds = affectedStudents.map((s) => s.id);

    // Liberar recuperatorios individuales PENDING agendados justo para esta fecha y turno
    const pendingMakeups = await prisma.attendanceRecord.findMany({
      where: {
        date: originalDate,
        isMakeup: true,
        status: 'PENDING',
        OR: [{ shift: shiftClean }, { makeupShift: shiftClean }],
      },
      select: { id: true, studentId: true },
    });

    if (pendingMakeups.length > 0) {
      await prisma.attendanceRecord.deleteMany({
        where: { id: { in: pendingMakeups.map((m) => m.id) } },
      });
    }

    const now = new Date();
    const adminId = await resolveExistingAdminId(req.auth);

    let created = await prisma.classCancellation.create({
      data: {
        originalDate,
        originalShift: shiftClean,
        status: mode,
        reason: reasonClean,
        affectedStudentIds,
        cancelledByAdminId: adminId,
        cancelledAt: now,
        rescheduledDate: mode === 'RESCHEDULED' ? rescheduledDate : null,
        rescheduledStartTime: mode === 'RESCHEDULED' ? rescheduledStartTime : null,
        rescheduledEndTime: mode === 'RESCHEDULED' && rescheduledEndTime ? rescheduledEndTime : null,
        rescheduledNotes: mode === 'RESCHEDULED' && rescheduledNotes ? String(rescheduledNotes).trim() : null,
        rescheduledByAdminId: mode === 'RESCHEDULED' ? adminId : null,
        rescheduledAt: mode === 'RESCHEDULED' ? now : null,
      },
      include: ADMIN_INCLUDE,
    });

    if (sendPush !== false) {
      const pushPayload = buildCancellationPushPayload({
        originalDate,
        originalShift: shiftClean,
        reason: reasonClean,
        status: mode,
        rescheduledDate: created.rescheduledDate,
        rescheduledStartTime: created.rescheduledStartTime,
        rescheduledEndTime: created.rescheduledEndTime,
      });

      const stats = await dispatchPushToStudents(affectedStudentIds, pushPayload);
      created = await prisma.classCancellation.update({
        where: { id: created.id },
        data: {
          cancelPushStats: stats as any,
          ...(mode === 'RESCHEDULED' ? { reschedulePushStats: stats as any } : {}),
        },
        include: ADMIN_INCLUDE,
      });

      // Avisar también a las alumnas cuyo recuperatorio individual PENDING fue liberado
      const extraMakeupStudentIds = pendingMakeups
        .map((m) => m.studentId)
        .filter((sid) => !affectedStudentIds.includes(sid));
      if (extraMakeupStudentIds.length > 0) {
        await dispatchPushToStudents(extraMakeupStudentIds, {
          title: `⚠️ Recuperatorio cancelado — ${formatDateShortAR(originalDate)}`,
          body: `Se suspendió la clase del ${formatDateShortAR(originalDate)} donde tenías agendado tu recuperatorio (${reasonClean}). Tu cupo volvió a quedar disponible para elegir otro día.`,
          url: '/',
          tag: `vulpiare-makeup-released-${originalDate}`,
          data: { type: 'MAKEUP_RELEASED', originalDate },
        });
      }
    }

    const enriched = await enrichCancellationForAdmin(created);
    return res.status(201).json({
      ...enriched,
      releasedPendingMakeupsCount: pendingMakeups.length,
    });
  } catch (error) {
    console.error('Error al cancelar clase:', error);
    return res.status(500).json({ error: 'Error al registrar la cancelación de la clase.' });
  }
});

/**
 * PATCH /api/class-cancellations/:id/reschedule
 * Definir o modificar fecha y horario de recuperación (EXCLUSIVO SUPER_ADMIN)
 */
router.patch('/:id/reschedule', requireSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  try {
    const {
      rescheduledDate,
      rescheduledStartTime,
      rescheduledEndTime,
      rescheduledNotes,
      sendPush = true,
      resetRsvps,
    } = req.body || {};

    if (!isValidIsoDate(rescheduledDate)) {
      return res.status(400).json({ error: 'Indicá una fecha válida para la recuperación (YYYY-MM-DD).' });
    }
    if (!isValidTimeHHmm(rescheduledStartTime)) {
      return res.status(400).json({ error: 'Indicá un horario de inicio válido (HH:mm).' });
    }
    if (rescheduledEndTime && !isValidTimeHHmm(rescheduledEndTime)) {
      return res.status(400).json({ error: 'El horario de fin debe tener formato HH:mm.' });
    }
    if (rescheduledEndTime && rescheduledEndTime <= rescheduledStartTime) {
      return res.status(400).json({ error: 'El horario de fin debe ser posterior al horario de inicio.' });
    }

    const existing = await prisma.classCancellation.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Cancelación de clase no encontrada.' });
    }
    if (existing.status === 'RESTORED') {
      return res.status(400).json({ error: 'No se puede reprogramar una clase que fue restaurada.' });
    }
    if (existing.status === 'COMPLETED') {
      return res.status(400).json({ error: 'Esta recuperación ya fue dictada y completada.' });
    }

    const dateOrTimeChanged =
      Boolean(existing.rescheduledDate) &&
      (existing.rescheduledDate !== rescheduledDate || existing.rescheduledStartTime !== rescheduledStartTime);

    if (dateOrTimeChanged && resetRsvps !== false) {
      await prisma.classRecoveryRsvp.deleteMany({ where: { cancellationId: id } });
    }

    const now = new Date();
    const adminId = await resolveExistingAdminId(req.auth);
    let updated = await prisma.classCancellation.update({
      where: { id },
      data: {
        status: 'RESCHEDULED',
        rescheduledDate,
        rescheduledStartTime,
        rescheduledEndTime: rescheduledEndTime ? String(rescheduledEndTime) : null,
        rescheduledNotes: rescheduledNotes ? String(rescheduledNotes).trim() : null,
        rescheduledByAdminId: adminId,
        rescheduledAt: now,
      },
      include: ADMIN_INCLUDE,
    });

    if (sendPush !== false) {
      const affectedIds = parseAffectedIds(updated.affectedStudentIds);
      const students = await resolveAffectedStudents(updated.originalShift, updated.originalDate, affectedIds);
      const pushPayload = buildReschedulePushPayload({
        originalDate: updated.originalDate,
        originalShift: updated.originalShift,
        rescheduledDate,
        rescheduledStartTime,
        rescheduledEndTime: updated.rescheduledEndTime,
      });

      const stats = await dispatchPushToStudents(
        students.map((s) => s.id),
        pushPayload
      );

      updated = await prisma.classCancellation.update({
        where: { id },
        data: { reschedulePushStats: stats as any },
        include: ADMIN_INCLUDE,
      });
    }

    return res.json(await enrichCancellationForAdmin(updated));
  } catch (error) {
    console.error('Error al reprogramar clase:', error);
    return res.status(500).json({ error: 'Error al guardar la reprogramación.' });
  }
});

/**
 * PATCH /api/class-cancellations/:id/restore
 * Restaurar una clase cancelada por error (EXCLUSIVO SUPER_ADMIN)
 */
router.patch('/:id/restore', requireSuperAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const { sendPush = true } = req.body || {};

  try {
    const existing = await prisma.classCancellation.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Cancelación no encontrada.' });
    }
    if (existing.status === 'COMPLETED') {
      return res.status(400).json({ error: 'No se puede restaurar una clase cuya recuperación ya fue dictada.' });
    }

    const adminId = await resolveExistingAdminId(req.auth);
    const updated = await prisma.classCancellation.update({
      where: { id },
      data: {
        status: 'RESTORED',
        restoredByAdminId: adminId,
        restoredAt: new Date(),
      },
      include: ADMIN_INCLUDE,
    });

    if (sendPush !== false) {
      const affectedIds = parseAffectedIds(updated.affectedStudentIds);
      const students = await resolveAffectedStudents(updated.originalShift, updated.originalDate, affectedIds);
      await dispatchPushToStudents(
        students.map((s) => s.id),
        buildRestorePushPayload({
          originalDate: updated.originalDate,
          originalShift: updated.originalShift,
        })
      );
    }

    return res.json(await enrichCancellationForAdmin(updated));
  } catch (error) {
    console.error('Error al restaurar clase:', error);
    return res.status(500).json({ error: 'Error al restaurar la clase.' });
  }
});

/**
 * POST /api/class-cancellations/:id/rsvp
 * Confirmar Sí o No para una clase reprogramada (hasta 1 hora antes del inicio).
 */
router.post('/:id/rsvp', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const { studentId, response } = req.body || {};

  if (!studentId || !['YES', 'NO'].includes(response)) {
    return res.status(400).json({ error: 'studentId y response (YES o NO) son requeridos.' });
  }
  if (!canAccessStudent(req.auth, String(studentId))) {
    return res.status(403).json({ error: 'Acceso denegado. Solo podés confirmar asistencia para tu propia alumna.' });
  }

  try {
    const cancellation = await prisma.classCancellation.findUnique({
      where: { id },
      include: {
        rsvps: { select: { studentId: true, response: true, respondedAt: true } },
      },
    });

    if (!cancellation) {
      return res.status(404).json({ error: 'Clase reprogramada no encontrada.' });
    }
    if (cancellation.status !== 'RESCHEDULED') {
      return res.status(400).json({ error: 'Esta clase no tiene confirmación de asistencia habilitada.' });
    }

    const student = await prisma.student.findUnique({ where: { id: String(studentId) } });
    if (!student) {
      return res.status(404).json({ error: 'Alumna no encontrada.' });
    }

    const snapshotIds = parseAffectedIds(cancellation.affectedStudentIds);
    const isInvited =
      snapshotIds.length > 0
        ? snapshotIds.includes(student.id)
        : studentAttendsShift(student, cancellation.originalShift, cancellation.originalDate);

    if (!isInvited) {
      return res.status(403).json({ error: 'Esta clase reprogramada no corresponde al turno de la alumna.' });
    }

    if (!isRsvpVotingOpen(cancellation.rescheduledDate, cancellation.rescheduledStartTime)) {
      return res.status(400).json({
        error: 'La votación cerró 1 hora antes del inicio de la clase. Ya no se pueden modificar respuestas.',
      });
    }

    await prisma.classRecoveryRsvp.upsert({
      where: {
        cancellationId_studentId: {
          cancellationId: id,
          studentId: student.id,
        },
      },
      update: {
        response,
        respondedAt: new Date(),
      },
      create: {
        cancellationId: id,
        studentId: student.id,
        response,
        respondedAt: new Date(),
      },
    });

    const refreshed = await prisma.classCancellation.findUnique({
      where: { id },
      include: {
        rsvps: { select: { studentId: true, response: true, respondedAt: true } },
      },
    });

    return res.json(serializeCancellationForParent(refreshed, student.id));
  } catch (error) {
    console.error('Error al registrar confirmación de recuperación:', error);
    return res.status(500).json({ error: 'Error al guardar tu confirmación.' });
  }
});

export default router;
