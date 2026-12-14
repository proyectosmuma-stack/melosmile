import { supabaseAdmin as supabase } from "@/lib/supabase/server";
import { computeAppointmentCadenceStages } from "./cadence-plan";
export { computeAppointmentCadenceStages, type CadenceStagePlan } from "./cadence-plan";

export interface CreateCadenceOptions {
  appointmentId: string;
  patientId: string;
  patientName: string;
  patientPhone?: string;
  patientEmail?: string;
  appointmentDate: string; // ISO string
  reason?: string;
  isConfirmed?: boolean;
  channels?: string[]; // Por defecto ["whatsapp"]
}

/**
 * Genera la cadencia automática de recordatorios de cita:
 * 1) 1 semana antes (7 días antes a las 13:00): Recordatorio con link de confirmación
 * 2) 2 días antes (48 horas antes a las 13:00): Si confirmado -> recordatorio amistoso; si no confirmado -> link de confirmación
 *    (Fallback: si la cita se crea con <48h y sin confirmar, programa confirmación 1 día antes a las 13:00 o en la siguiente ventana 09:00–20:30)
 * 3) El día de la cita (a las 13:00, o 1h antes si la cita es antes de las 13:00): Recordatorio de cortesía del mismo día
 */
export async function createAutomaticAppointmentReminders(options: CreateCadenceOptions) {
  const {
    appointmentId,
    patientId,
    appointmentDate,
    isConfirmed = false,
    channels = ["whatsapp"],
  } = options;

  const stages = computeAppointmentCadenceStages({
    appointmentDate,
    now: new Date(),
    isConfirmed,
  });

  const created = [];

  for (const stage of stages) {
    for (const channel of channels) {
      const { data: reminder, error } = await (supabase as any)
        .from("reminders")
        .insert({
          patient_id: patientId,
          appointment_id: appointmentId,
          reminder_type: "recordatorio_cita",
          channel,
          scheduled_at: stage.scheduledAt,
          subject: stage.subject,
          message: stage.message,
          stage: stage.stage,
          status: "pendiente",
          created_by: "auto_cadence",
        })
        .select("*")
        .single();

      if (!error && reminder) {
        created.push(reminder);
        await (supabase as any).from("reminder_events").insert({
          reminder_id: reminder.id,
          event_type: "created",
          description: `Cadencia automática programada para canal ${channel}`,
        });
      }
    }
  }

  return created;
}

/** Resuelve el canal preferente: WhatsApp si hay teléfono (>=9 dígitos), si no email válido. */
export function resolveReminderChannel(
  patient: { phone?: string | null; email?: string | null } | null | undefined
): "whatsapp" | "email" | null {
  const digits = (patient?.phone || "").replace(/\D/g, "");
  if (digits.length >= 9) return "whatsapp";
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (patient?.email && emailRegex.test(patient.email)) return "email";
  return null;
}

/**
 * Cancela (y archiva) los recordatorios de cita aún PENDIENTES de una cita.
 * Los ya enviados/leídos/erróneos NUNCA se tocan (histórico inmutable).
 * Devuelve el número de recordatorios cancelados.
 */
export async function cancelPendingAppointmentReminders(
  appointmentId: string,
  reason: string
): Promise<number> {
  const nowIso = new Date().toISOString();
  const { data, error } = await (supabase as any)
    .from("reminders")
    .update({ status: "cancelado", archived_at: nowIso })
    .eq("appointment_id", appointmentId)
    .eq("reminder_type", "recordatorio_cita")
    .eq("status", "pendiente")
    .is("archived_at", null)
    .select("id");

  if (error) {
    console.warn("[cancelPendingAppointmentReminders] Error:", error.message);
    return 0;
  }

  const ids: string[] = (data || []).map((r: any) => r.id);
  if (ids.length > 0) {
    await (supabase as any).from("reminder_events").insert(
      ids.map((id: string) => ({
        reminder_id: id,
        event_type: "cancelled",
        description: `Cancelado automáticamente (${reason})`,
      }))
    );
  }
  return ids.length;
}

export interface SyncCadenceResult {
  created: number;
  cancelled: number;
  skipped?: string;
}

/**
 * Avisa al doctor (campanita del sistema / `system_notifications`) de que un paciente
 * NO tiene datos de contacto válidos y, por tanto, no recibirá los recordatorios de su cita.
 *
 * Deduplicación determinista: mientras exista una alerta SIN LEER para la misma ficha de
 * paciente (`link`), no se vuelve a insertar. Así funciona en altas, reprogramaciones y
 * backfills sin inundar la campanita.
 *
 * @returns true si se insertó una nueva alerta; false si ya existía o hubo error.
 */
export async function notifyMissingContact(
  patient: { id?: string | null; first_name?: string | null; last_name?: string | null } | null | undefined
): Promise<boolean> {
  try {
    const patientId = patient?.id;
    if (!patientId) return false;

    const linkPath = `/patients/${patientId}`;

    // 1. ¿Ya hay una alerta PENDIENTE para este paciente? -> no duplicar.
    const { data: existing } = await (supabase as any)
      .from("system_notifications")
      .select("id")
      .eq("link", linkPath)
      .eq("type", "warning")
      .eq("read", false)
      .limit(1);

    if (existing && existing.length > 0) return false;

    // 2. Insertar la alerta.
    const name = `${patient?.first_name || ""} ${patient?.last_name || ""}`.trim() || "un paciente";
    const { error } = await (supabase as any).from("system_notifications").insert({
      title: "Datos de contacto incompletos",
      message: `Falta un teléfono o email válido para ${name}. Sin esta información el paciente no recibirá los recordatorios de su cita. Complétalos en su ficha.`,
      type: "warning",
      link: linkPath,
      created_by: "system_contact_alert",
      read: false,
    });

    if (error) {
      console.warn("[notifyMissingContact] Error:", error.message);
      return false;
    }
    return true;
  } catch (e: any) {
    console.warn("[notifyMissingContact] Error:", e?.message || e);
    return false;
  }
}

/**
 * Sincroniza la cadencia de una cita: cancela los pendientes previos y regenera
 * las etapas vigentes (1 semana / 2 días / día de la cita). Idempotente y determinista:
 * cualquier alta, reprogramación o cambio de estado puede invocarlo sin duplicar envíos.
 */
export async function syncAppointmentCadence(
  appointmentId: string,
  reason = "sincronización de cita"
): Promise<SyncCadenceResult> {
  try {
    const { data: appt, error } = await (supabase as any)
      .from("appointments")
      .select(
        "id, appointment_date, reason, status, patient_id, patients(id, first_name, last_name, phone, email)"
      )
      .eq("id", appointmentId)
      .maybeSingle();

    if (error || !appt) return { created: 0, cancelled: 0, skipped: "cita no encontrada" };

    // 1. Limpiar siempre los pendientes previos (idempotencia)
    const cancelled = await cancelPendingAppointmentReminders(appointmentId, reason);

    // 2. No generar cadencia para citas pasadas o canceladas
    const apptMs = appt.appointment_date ? new Date(appt.appointment_date).getTime() : 0;
    if (!apptMs || apptMs <= Date.now() || appt.status === "Cancelada") {
      return { created: 0, cancelled, skipped: "cita pasada o cancelada" };
    }

    // 3. Canal válido obligatorio
    const patient = appt.patients || {};
    const channel = resolveReminderChannel(patient);
    if (!channel) {
      // Sin contacto no hay recordatorio posible -> avisar al doctor para que complete la ficha.
      await notifyMissingContact(patient);
      return { created: 0, cancelled, skipped: "paciente sin teléfono ni email" };
    }

    // 4. Regenerar cadencia
    const created = await createAutomaticAppointmentReminders({
      appointmentId: appt.id,
      patientId: appt.patient_id || patient.id,
      patientName: `${patient.first_name || ""} ${patient.last_name || ""}`.trim() || "Paciente",
      patientPhone: patient.phone || undefined,
      patientEmail: patient.email || undefined,
      appointmentDate: appt.appointment_date,
      reason: appt.reason || "Consulta Odontológica",
      isConfirmed: appt.status === "Confirmada",
      channels: [channel],
    });

    return { created: created.length, cancelled };
  } catch (e: any) {
    console.warn("[syncAppointmentCadence] Error:", e?.message || e);
    return { created: 0, cancelled: 0, skipped: e?.message || "error" };
  }
}
