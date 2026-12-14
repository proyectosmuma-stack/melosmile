import { describe, it, expect } from 'vitest';
import { validateDateRange, isValidStatus } from '../src/lib/utils/reminders';
import { computeAppointmentCadenceStages } from '../src/lib/reminders/cadence-plan';

// Simulamos funciones puras para el test ya que la UI/API depende de la BD.
// Esto cumple el requisito "Tests unitarios puros sin mocking de Supabase".

describe('Reminders Logic Validation', () => {
  describe('Status Validation', () => {
    it('should allow valid statuses', () => {
      expect(isValidStatus('pendiente')).toBe(true);
      expect(isValidStatus('enviado')).toBe(true);
      expect(isValidStatus('cancelado')).toBe(true);
    });

    it('should reject invalid statuses', () => {
      expect(isValidStatus('sent')).toBe(false); // Estamos usando los ENUMs en español
      expect(isValidStatus('pending')).toBe(false);
      expect(isValidStatus('')).toBe(false);
      expect(isValidStatus('completed')).toBe(false);
    });
  });

  describe('Date Filtering Logic (Next 7 days)', () => {
    it('should identify dates within the next 7 days as valid', () => {
      const now = new Date();
      const tomorrow = new Date(now.getTime() + 1 * 24 * 60 * 60 * 1000);
      const inSixDays = new Date(now.getTime() + 6 * 24 * 60 * 60 * 1000);

      expect(validateDateRange(tomorrow, now)).toBe(true);
      expect(validateDateRange(inSixDays, now)).toBe(true);
    });

    it('should identify dates outside the next 7 days or in the past as invalid', () => {
      const now = new Date();
      const yesterday = new Date(now.getTime() - 1 * 24 * 60 * 60 * 1000);
      const inEightDays = new Date(now.getTime() + 8 * 24 * 60 * 60 * 1000);

      expect(validateDateRange(yesterday, now)).toBe(false);
      expect(validateDateRange(inEightDays, now)).toBe(false);
    });
  });

  describe('Cadence Fallback (<48h booking)', () => {
    it('schedules confirmation at 13:00 Madrid one day before when booked early morning before appointment day', () => {
      // Caso real 14 dic 01:13 Madrid para cita el 15 dic 16:00 Madrid (15:00Z)
      const now = new Date('2026-12-14T00:13:00Z');
      const appt = new Date('2026-12-15T15:00:00Z');
      const stages = computeAppointmentCadenceStages({ appointmentDate: appt, now, isConfirmed: false });

      expect(stages.map((s) => s.stage)).toEqual([1, 3]);
      expect(stages[0].scheduledAt).toBe('2026-12-14T12:00:00.000Z'); // 14 dic 13:00 Madrid
      expect(stages[1].scheduledAt).toBe('2026-12-15T12:00:00.000Z'); // 15 dic 13:00 Madrid
    });

    it('schedules immediate confirmation when booked after 13:00 Madrid the day before (within 09:00-20:30)', () => {
      const now = new Date('2026-12-14T15:00:00Z'); // 16:00 Madrid
      const appt = new Date('2026-12-15T15:00:00Z'); // 16:00 Madrid
      const stages = computeAppointmentCadenceStages({ appointmentDate: appt, now, isConfirmed: false });

      expect(stages.map((s) => s.stage)).toEqual([1, 3]);
      expect(stages[0].scheduledAt).toBe('2026-12-14T15:00:00.000Z');
    });

    it('defers confirmation to 09:00 Madrid next morning when booked late at night (>20:30)', () => {
      const now = new Date('2026-12-14T21:00:00Z'); // 22:00 Madrid
      const appt = new Date('2026-12-15T15:00:00Z'); // 16:00 Madrid (sameDay = 13:00 Madrid)
      const stages = computeAppointmentCadenceStages({ appointmentDate: appt, now, isConfirmed: false });

      expect(stages.map((s) => s.stage)).toEqual([1, 3]);
      expect(stages[0].scheduledAt).toBe('2026-12-15T08:00:00.000Z'); // 15 dic 09:00 Madrid
    });

    it('skips fallback if appointment is already confirmed', () => {
      const now = new Date('2026-12-14T00:13:00Z');
      const appt = new Date('2026-12-15T15:00:00Z');
      const stages = computeAppointmentCadenceStages({ appointmentDate: appt, now, isConfirmed: true });

      expect(stages.map((s) => s.stage)).toEqual([3]);
    });

    it('skips fallback if too close (<2h) to sameDay reminder', () => {
      const now = new Date('2026-12-15T11:00:00Z'); // 12:00 Madrid, sameDay es 13:00 Madrid (1h)
      const appt = new Date('2026-12-15T15:00:00Z');
      const stages = computeAppointmentCadenceStages({ appointmentDate: appt, now, isConfirmed: false });

      expect(stages.map((s) => s.stage)).toEqual([3]);
    });

    it('keeps standard 3-stage cadence when booked >7 days in advance', () => {
      const now = new Date('2026-12-01T10:00:00Z');
      const appt = new Date('2026-12-15T15:00:00Z');
      const stages = computeAppointmentCadenceStages({ appointmentDate: appt, now, isConfirmed: false });

      expect(stages.map((s) => s.stage)).toEqual([1, 2, 3]);
    });
  });
});
