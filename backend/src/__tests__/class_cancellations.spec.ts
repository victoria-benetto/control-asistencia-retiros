import { describe, it, expect } from 'vitest';
import request from 'supertest';
import app from '../index';
import { prisma } from '../utils/prisma';
import { signAuthToken } from '../utils/auth';
import {
  computeRsvpSummary,
  getVotingDeadline,
  isRsvpVotingOpen,
  isPickupEnabledForShift,
  buildCancellationPushPayload,
  buildReschedulePushPayload,
  buildRestorePushPayload,
} from '../utils/classCancellations';
import { formatShiftLabel } from '../utils/plans';

const superAdminAuth = `Bearer ${signAuthToken({
  sub: 'super-admin-victoria-44122509',
  role: 'SUPER_ADMIN',
  dni: '44122509',
  fullName: 'Victoria',
})}`;

const teacherAdminAuth = `Bearer ${signAuthToken({
  sub: 'admin-maria-43213538',
  role: 'ADMIN',
  dni: '43213538',
  fullName: 'Profe María',
})}`;

describe('Class Cancellations & Recovery RSVP', () => {
  describe('Pure business logic (deadline 1h before, percentage over respondents, pickup shift rule)', () => {
    it('computes percentages strictly over respondents (not total invited)', () => {
      const empty = computeRsvpSummary(18, []);
      expect(empty).toEqual({
        totalInvited: 18,
        respondedCount: 0,
        yesCount: 0,
        noCount: 0,
        pendingCount: 18,
        yesPercent: 0,
        noPercent: 0,
      });

      const partial = computeRsvpSummary(18, [
        { response: 'YES' },
        { response: 'YES' },
        { response: 'YES' },
        { response: 'NO' },
      ]);
      expect(partial.respondedCount).toBe(4);
      expect(partial.pendingCount).toBe(14);
      expect(partial.yesPercent).toBe(75);
      expect(partial.noPercent).toBe(25);
    });

    it('closes voting exactly 1 hour before class start in Argentina time (UTC-3)', () => {
      // Clase: 2027-06-12 a las 10:00 AR (13:00 UTC) -> cierre exacto: 09:00 AR (12:00 UTC)
      const deadline = getVotingDeadline('2027-06-12', '10:00');
      expect(deadline).not.toBeNull();
      expect(deadline!.toISOString()).toBe('2027-06-12T12:00:00.000Z');

      const beforeClose = new Date('2027-06-12T11:59:59.000Z'); // 08:59:59 AR
      const exactClose = new Date('2027-06-12T12:00:00.000Z');  // 09:00:00 AR
      const afterClose = new Date('2027-06-12T12:15:00.000Z');  // 09:15:00 AR

      expect(isRsvpVotingOpen('2027-06-12', '10:00', beforeClose)).toBe(true);
      expect(isRsvpVotingOpen('2027-06-12', '10:00', exactClose)).toBe(false);
      expect(isRsvpVotingOpen('2027-06-12', '10:00', afterClose)).toBe(false);
    });

    it('enables recovery pickups strictly for the 16:45 a 18 shift', () => {
      expect(isPickupEnabledForShift('Lunes, miércoles y viernes de 16:45 a 18')).toBe(true);
      expect(isPickupEnabledForShift('Lunes, miércoles y viernes de 17:30 a 19')).toBe(false);
      expect(isPickupEnabledForShift('Martes y Jueves de 16 a 18')).toBe(false);
      expect(isPickupEnabledForShift('Lunes y miércoles de 8 a 10')).toBe(false);
    });

    it('formats shift labels and push notification payloads with hs.', () => {
      expect(formatShiftLabel('Lunes y miércoles de 8 a 10')).toBe('Lunes y miércoles de 8 a 10 hs.');
      expect(formatShiftLabel('Lunes, miércoles y viernes de 16:45 a 18')).toBe('Lunes, miércoles y viernes de 16:45 a 18 hs.');
      expect(formatShiftLabel('Martes y Jueves de 16 a 18 hs.')).toBe('Martes y Jueves de 16 a 18 hs.');

      const cancelPush = buildCancellationPushPayload({
        originalDate: '2026-12-09',
        originalShift: 'Lunes y miércoles de 8 a 10',
        reason: 'Feriado',
        status: 'RESCHEDULED',
        rescheduledDate: '2026-12-12',
        rescheduledStartTime: '10:00',
        rescheduledEndTime: '12:00',
      });
      expect(cancelPush.title).toContain('(8 a 10 hs.)');
      expect(cancelPush.body).toContain('10:00 a 12:00 hs.');

      const reschedPush = buildReschedulePushPayload({
        originalDate: '2026-12-09',
        originalShift: 'Lunes y miércoles de 8 a 10',
        rescheduledDate: '2026-12-12',
        rescheduledStartTime: '10:00',
        rescheduledEndTime: '12:00',
      });
      expect(reschedPush.body).toContain('10:00 a 12:00 hs.');

      const restorePush = buildRestorePushPayload({
        originalDate: '2026-12-09',
        originalShift: 'Lunes y miércoles de 8 a 10',
      });
      expect(restorePush.title).toContain('(8 a 10 hs.)');
      expect(restorePush.body).toContain('(8 a 10 hs.)');
    });
  });

  describe('Integration tests on dev schema (RBAC, privacy, 1h cutoff, attendance & pickup rule)', () => {
    it('blocks non-SUPER_ADMIN users from creating, rescheduling, or restoring cancellations', async () => {
      const anonRes = await request(app).post('/api/class-cancellations').send({
        originalDate: '2027-07-05',
        originalShift: 'Lunes y miércoles de 8 a 10',
        reason: 'Lluvia',
      });
      expect(anonRes.status).toBe(401);

      const teacherRes = await request(app)
        .post('/api/class-cancellations')
        .set('Authorization', teacherAdminAuth)
        .send({
          originalDate: '2027-07-05',
          originalShift: 'Lunes y miércoles de 8 a 10',
          reason: 'Lluvia',
        });
      expect(teacherRes.status).toBe(403);

      const teacherReschedule = await request(app)
        .patch('/api/class-cancellations/fake-id/reschedule')
        .set('Authorization', teacherAdminAuth)
        .send({ rescheduledDate: '2027-07-10', rescheduledStartTime: '10:00' });
      expect(teacherReschedule.status).toBe(403);

      const teacherRestore = await request(app)
        .patch('/api/class-cancellations/fake-id/restore')
        .set('Authorization', teacherAdminAuth)
        .send({});
      expect(teacherRestore.status).toBe(403);
    });

    it('runs full lifecycle: cancel -> reschedule -> anonymous RSVP -> 1h cutoff -> recovery attendance & pickup rules', async () => {
      const shiftNonPickup = 'Lunes, miércoles y viernes de 17:30 a 19';
      const shiftPickup = 'Lunes, miércoles y viernes de 16:45 a 18';
      // Miércoles lejano en el futuro para evitar colisiones y mantener votación abierta
      const origDate1 = '2028-03-08';
      const recDate1 = '2028-03-11';
      const origDate2 = '2028-03-10';
      const recDate2 = '2028-03-12';
      const suffix = Date.now().toString().slice(-6);

      // Limpieza preventiva de fechas de prueba lejanas
      await prisma.classCancellation.deleteMany({
        where: { originalDate: { in: [origDate1, origDate2] } },
      });

      const studentA = await prisma.student.create({
        data: {
          firstName: 'AnaCancelTest',
          lastName: 'Zeta',
          dni: `91${suffix}`,
          shift: shiftNonPickup,
          status: 'ACTIVE',
          authorizedPeople: {
            create: {
              fullName: 'Tutor Ana',
              dni: `21${suffix}`,
              relationship: 'Madre',
            },
          },
        },
        include: { authorizedPeople: true },
      });

      const studentB = await prisma.student.create({
        data: {
          firstName: 'BelenCancelTest',
          lastName: 'Zeta',
          dni: `92${suffix}`,
          shift: shiftNonPickup,
          status: 'ACTIVE',
        },
      });

      const studentPickup = await prisma.student.create({
        data: {
          firstName: 'CamiPickupTest',
          lastName: 'Zeta',
          dni: `93${suffix}`,
          shift: shiftPickup,
          status: 'ACTIVE',
          authorizedPeople: {
            create: {
              fullName: 'Mama Cami',
              dni: `23${suffix}`,
              relationship: 'Madre',
            },
          },
        },
        include: { authorizedPeople: true },
      });

      const parentAToken = `Bearer ${signAuthToken({
        sub: studentA.id,
        role: 'PARENT',
        dni: studentA.dni,
        studentId: studentA.id,
      })}`;
      const parentBToken = `Bearer ${signAuthToken({
        sub: studentB.id,
        role: 'PARENT',
        dni: studentB.dni,
        studentId: studentB.id,
      })}`;

      let cancellation1Id: string | null = null;
      let cancellation2Id: string | null = null;

      try {
        // 1. SUPER_ADMIN cancela turno 17:30 a 19 como pendiente de reprogramar
        const createRes = await request(app)
          .post('/api/class-cancellations')
          .set('Authorization', superAdminAuth)
          .send({
            originalDate: origDate1,
            originalShift: shiftNonPickup,
            reason: 'Lluvia intensa',
            mode: 'PENDING_RESCHEDULE',
            sendPush: false,
          });

        expect(createRes.status).toBe(201);
        expect(createRes.body.status).toBe('PENDING_RESCHEDULE');
        expect(createRes.body.pickupEnabled).toBe(false);
        cancellation1Id = createRes.body.id;

        // 2. SUPER_ADMIN reprograma para fecha futura -> abre votación
        const reschedRes = await request(app)
          .patch(`/api/class-cancellations/${cancellation1Id}/reschedule`)
          .set('Authorization', superAdminAuth)
          .send({
            rescheduledDate: recDate1,
            rescheduledStartTime: '10:00',
            rescheduledEndTime: '11:30',
            rescheduledNotes: 'Traer agua',
            sendPush: false,
          });

        expect(reschedRes.status).toBe(200);
        expect(reschedRes.body.status).toBe('RESCHEDULED');
        expect(reschedRes.body.isVotingOpen).toBe(true);
        expect(reschedRes.body.votingClosesAtLabel).toBe('09:00');

        // 3. Alumna A vota YES y Alumna B vota NO (anti-IDOR también verificado)
        const idorVote = await request(app)
          .post(`/api/class-cancellations/${cancellation1Id}/rsvp`)
          .set('Authorization', parentAToken)
          .send({ studentId: studentB.id, response: 'YES' });
        expect(idorVote.status).toBe(403);

        const voteA = await request(app)
          .post(`/api/class-cancellations/${cancellation1Id}/rsvp`)
          .set('Authorization', parentAToken)
          .send({ studentId: studentA.id, response: 'YES' });
        expect(voteA.status).toBe(200);
        expect(voteA.body.myResponse).toBe('YES');
        expect(voteA.body.rsvpSummary.yesPercent).toBe(100);
        expect(voteA.body.rsvpSummary.noPercent).toBe(0);

        const voteB = await request(app)
          .post(`/api/class-cancellations/${cancellation1Id}/rsvp`)
          .set('Authorization', parentBToken)
          .send({ studentId: studentB.id, response: 'NO' });
        expect(voteB.status).toBe(200);
        expect(voteB.body.myResponse).toBe('NO');
        expect(voteB.body.rsvpSummary.respondedCount).toBe(2);
        expect(voteB.body.rsvpSummary.yesPercent).toBe(50);
        expect(voteB.body.rsvpSummary.noPercent).toBe(50);

        // 4. Privacidad estricta en vista familiar: no debe incluir nombres ni rsvpDetails ni affectedStudentIds
        const parentListRes = await request(app)
          .get(`/api/class-cancellations/student/${studentA.id}`)
          .set('Authorization', parentAToken);
        expect(parentListRes.status).toBe(200);
        const itemForA = parentListRes.body.find((x: any) => x.id === cancellation1Id);
        expect(itemForA).toBeDefined();
        expect(itemForA.myResponse).toBe('YES');
        expect(itemForA.rsvpSummary.yesPercent).toBe(50);
        expect(itemForA.rsvpSummary.noPercent).toBe(50);
        expect(itemForA.rsvpDetails).toBeUndefined();
        expect(itemForA.affectedStudentIds).toBeUndefined();
        expect(JSON.stringify(itemForA)).not.toContain('BelenCancelTest');

        // 5. Vista Admin SÍ recibe detalle con nombres
        const adminListRes = await request(app)
          .get('/api/class-cancellations')
          .set('Authorization', superAdminAuth)
          .query({ originalDate: origDate1 });
        expect(adminListRes.status).toBe(200);
        const adminItem = adminListRes.body.find((x: any) => x.id === cancellation1Id);
        expect(adminItem.rsvpDetails.yes.some((s: any) => s.id === studentA.id)).toBe(true);
        expect(adminItem.rsvpDetails.no.some((s: any) => s.id === studentB.id)).toBe(true);

        // 6. Cierre de votación 1h antes: mover fecha a ayer bloquea votar pero muestra resultado final
        await prisma.classCancellation.update({
          where: { id: cancellation1Id! },
          data: { rescheduledDate: '2026-01-05', rescheduledStartTime: '10:00' },
        });
        const lateVote = await request(app)
          .post(`/api/class-cancellations/${cancellation1Id}/rsvp`)
          .set('Authorization', parentAToken)
          .send({ studentId: studentA.id, response: 'NO' });
        expect(lateVote.status).toBe(400);
        expect(lateVote.body.error).toMatch(/1 hora antes/i);

        const afterCloseView = await request(app)
          .get(`/api/class-cancellations/student/${studentA.id}`)
          .set('Authorization', parentAToken);
        const closedItem = afterCloseView.body.find((x: any) => x.id === cancellation1Id);
        expect(closedItem.isVotingOpen).toBe(false);
        expect(closedItem.rsvpSummary.yesPercent).toBe(50);
        expect(closedItem.rsvpSummary.noPercent).toBe(50);

        // 7. Tomar asistencia en recuperación de 17:30 a 19 -> pasa a COMPLETED y bloquea retiro
        const attNonPickup = await request(app)
          .post('/api/attendance')
          .set('Authorization', superAdminAuth)
          .send({
            studentId: studentA.id,
            status: 'PRESENT',
            date: recDate1,
            shift: shiftNonPickup,
            classCancellationId: cancellation1Id,
          });
        expect(attNonPickup.status).toBe(200);
        expect(attNonPickup.body.classCancellationId).toBe(cancellation1Id);

        const completedCheck = await prisma.classCancellation.findUnique({ where: { id: cancellation1Id! } });
        expect(completedCheck?.status).toBe('COMPLETED');

        const blockedPickup = await request(app)
          .post('/api/pickups')
          .set('Authorization', superAdminAuth)
          .send({
            attendanceId: attNonPickup.body.id,
            authorizedPersonId: studentA.authorizedPeople[0].id,
          });
        expect(blockedPickup.status).toBe(400);
        expect(blockedPickup.body.error).toMatch(/16:45 a 18/i);

        // 8. Recuperación del turno 16:45 a 18 -> SÍ permite registrar retiros
        const cancelPickupRes = await request(app)
          .post('/api/class-cancellations')
          .set('Authorization', superAdminAuth)
          .send({
            originalDate: origDate2,
            originalShift: shiftPickup,
            reason: 'Corte de luz',
            mode: 'RESCHEDULED',
            rescheduledDate: recDate2,
            rescheduledStartTime: '11:00',
            rescheduledEndTime: '12:15',
            sendPush: false,
          });
        expect(cancelPickupRes.status).toBe(201);
        expect(cancelPickupRes.body.pickupEnabled).toBe(true);
        cancellation2Id = cancelPickupRes.body.id;

        const attPickup = await request(app)
          .post('/api/attendance')
          .set('Authorization', superAdminAuth)
          .send({
            studentId: studentPickup.id,
            status: 'PRESENT',
            date: recDate2,
            shift: shiftPickup,
            classCancellationId: cancellation2Id,
          });
        expect(attPickup.status).toBe(200);

        const allowedPickup = await request(app)
          .post('/api/pickups')
          .set('Authorization', superAdminAuth)
          .send({
            attendanceId: attPickup.body.id,
            authorizedPersonId: studentPickup.authorizedPeople[0].id,
          });
        expect(allowedPickup.status).toBe(201);
      } finally {
        // Limpieza total en dev
        await prisma.attendanceRecord.deleteMany({
          where: { studentId: { in: [studentA.id, studentB.id, studentPickup.id] } },
        });
        if (cancellation1Id) {
          await prisma.classCancellation.deleteMany({ where: { id: cancellation1Id } });
        }
        if (cancellation2Id) {
          await prisma.classCancellation.deleteMany({ where: { id: cancellation2Id } });
        }
        await prisma.student.deleteMany({
          where: { id: { in: [studentA.id, studentB.id, studentPickup.id] } },
        });
      }
    }, 60000);
  });
});
