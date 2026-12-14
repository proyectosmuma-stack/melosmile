/**
 * Cálculo puro y determinista de etapas de cadencia de recordatorios de cita.
 * Sin dependencias de Supabase ni I/O, apto para tests unitarios puros.
 */

export interface CadenceStagePlan {
  stage: 1 | 2 | 3;
  scheduledAt: string;
  subject: string;
  message: string;
}

/**
 * Offset (ms) de Europe/Madrid para un instante dado (calcula DST de forma dinámica).
 */
export function getMadridOffsetMs(date: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Madrid",
    timeZoneName: "longOffset",
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const map: Record<string, string> = {};
  for (const p of parts) map[p.type] = p.value;
  const m = /GMT([+-])(\d{2}):(\d{2})/.exec(map.timeZoneName || "");
  if (!m) return 0;
  const sign = m[1] === "-" ? -1 : 1;
  return sign * (parseInt(m[2], 10) * 3600 + parseInt(m[3], 10) * 60) * 1000;
}

/**
 * Devuelve el instante UTC correspondiente a las HH:MM de Europe/Madrid
 * del día (en Madrid) de `base` desplazado `dayShiftDays` días.
 */
export function madridHourDate(base: Date, hour: number, dayShiftDays = 0, minute = 0): Date {
  const dayStr = base.toLocaleDateString("en-CA", { timeZone: "Europe/Madrid" }); // YYYY-MM-DD en Madrid
  const [y, m, d] = dayStr.split("-").map(Number);
  const utcDay = Date.UTC(y, m - 1, d) + dayShiftDays * 86_400_000;
  const candidate = new Date(utcDay + hour * 3_600_000 + minute * 60_000); // tentativo UTC+0
  return new Date(candidate.getTime() - getMadridOffsetMs(candidate));
}

/**
 * Calcula las etapas de recordatorio vigentes para una cita dada.
 *
 * Cadencia estándar:
 * 1) 1 semana antes (7 días antes a las 13:00 Madrid): confirmación con enlace.
 * 2) 2 días antes (48h antes a las 13:00 Madrid): recordatorio o segunda solicitud de confirmación.
 * 3) Fallback (< 48h): si la cita se crea cuando ni Etapa 1 ni Etapa 2 aplican y aún no está
 *    confirmada, programa una confirmación (stage 1, copy neutro con enlace) para 1 día antes
 *    a las 13:00 Madrid — o, si ya pasaron las 13:00 del día anterior, en el siguiente instante
 *    dentro de horario humano (09:00–20:30 Madrid) siempre que queden al menos 2h antes de la
 *    Etapa 3 (o de la cita).
 * 4) El día de la cita a las 13:00 Madrid (o 1h antes si la cita es antes de las 13:00; si
 *    caería antes de las 09:00 Madrid, se adelanta a la noche anterior a las 19:30 Madrid).
 */
export function computeAppointmentCadenceStages(params: {
  appointmentDate: string | Date;
  now?: Date;
  isConfirmed?: boolean;
}): CadenceStagePlan[] {
  const apptDateObj = params.appointmentDate instanceof Date
    ? params.appointmentDate
    : new Date(params.appointmentDate);
  const now = params.now ?? new Date();
  const isConfirmed = Boolean(params.isConfirmed);

  const dateStr = apptDateObj.toLocaleDateString("es-ES", {
    timeZone: "Europe/Madrid",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const timeStr = apptDateObj.toLocaleTimeString("es-ES", {
    timeZone: "Europe/Madrid",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

  const stages: CadenceStagePlan[] = [];

  // Etapa 1: 1 semana antes (7 días antes a las 13:00, hora de Madrid)
  const weekBefore = madridHourDate(apptDateObj, 13, -7);
  if (weekBefore > now) {
    stages.push({
      stage: 1,
      scheduledAt: weekBefore.toISOString(),
      subject: `Recordatorio de tu cita en Melosmile — ${dateStr}`,
      message: `[Mensaje dinámico que se generará al momento del envío]`,
    });
  }

  // Etapa 2: 2 días antes (48 horas antes a las 13:00, hora de Madrid)
  const twoDaysBefore = madridHourDate(apptDateObj, 13, -2);
  if (twoDaysBefore > now) {
    stages.push({
      stage: 2,
      scheduledAt: twoDaysBefore.toISOString(),
      subject: `Tu cita en Melosmile es en 2 días`,
      message: `[Mensaje dinámico que se generará al momento del envío]`,
    });
  }

  // Etapa 3: El día de la cita a las 13:00 Madrid, o exactamente 1 hora antes si la cita es antes de las 13:00.
  // Si ese aviso caería antes de las 09:00 Madrid, se adelanta a la noche anterior a las 19:30 Madrid.
  const apptHourMadrid = Number(
    apptDateObj
      .toLocaleTimeString("en-GB", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit" })
      .slice(0, 2)
  );

  let sameDay: Date;
  if (apptHourMadrid < 13) {
    const oneHourBefore = new Date(apptDateObj.getTime() - 60 * 60 * 1000);
    const reminderHourMadrid = Number(
      oneHourBefore
        .toLocaleTimeString("en-GB", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit" })
        .slice(0, 2)
    );
    sameDay = reminderHourMadrid < 9
      ? madridHourDate(apptDateObj, 19, -1, 30)
      : oneHourBefore;
  } else {
    sameDay = madridHourDate(apptDateObj, 13, 0);
  }

  const hasSameDay = sameDay > now && sameDay < apptDateObj;

  // Fallback de confirmación para citas creadas con < 48h (ni Etapa 1 ni Etapa 2 aplican)
  if (stages.length === 0 && !isConfirmed && apptDateObj > now) {
    const MIN_GAP_MS = 2 * 60 * 60 * 1000; // al menos 2h antes de sameDay / cita
    const upperBoundMs = hasSameDay
      ? sameDay.getTime() - MIN_GAP_MS
      : apptDateObj.getTime() - MIN_GAP_MS;

    const oneDayBefore = madridHourDate(apptDateObj, 13, -1);
    let fallbackAt: Date | null = null;

    if (oneDayBefore > now) {
      fallbackAt = oneDayBefore;
    } else {
      // Ya pasaron las 13:00 del día anterior: respetar ventana humana 09:00–20:30 Madrid
      const nowParts = now
        .toLocaleTimeString("en-GB", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit" })
        .split(":")
        .map(Number);
      const nowMinutes = nowParts[0] * 60 + nowParts[1];

      if (nowMinutes < 9 * 60) {
        fallbackAt = madridHourDate(now, 9, 0);
      } else if (nowMinutes <= 20 * 60 + 30) {
        fallbackAt = now;
      } else {
        fallbackAt = madridHourDate(now, 9, 1);
      }
    }

    if (fallbackAt && fallbackAt.getTime() <= upperBoundMs) {
      stages.push({
        stage: 1,
        scheduledAt: fallbackAt.toISOString(),
        subject: `Recordatorio de tu cita en Melosmile — ${dateStr}`,
        message: `[Mensaje dinámico que se generará al momento del envío]`,
      });
    }
  }

  if (hasSameDay) {
    stages.push({
      stage: 3,
      scheduledAt: sameDay.toISOString(),
      subject: `¡Hoy es tu cita en Melosmile! (${timeStr})`,
      message: `[Mensaje dinámico que se generará al momento del envío]`,
    });
  }

  return stages;
}
