// Cómo se guarda lo agendado por voz (5b): por el gateway, como el formulario
// (requiere red). Separado para que el test de contrato use exactamente esto.
import { fechaHoraLocalAISO } from '@rv/client';

export function crearGuardadoAgenda({ endpoints, userId, alGuardar = () => {} }) {
  return {
    guardarMedicacion: async ({ nombre, dosis, horarios }) => {
      await endpoints.createMedication(userId, {
        nombre, ...(dosis ? { dosis } : {}), horarios: horarios.map((hora) => ({ hora })),
      });
      alGuardar();
    },
    guardarCita: async ({ titulo, categoria, fecha, hora }) => {
      await endpoints.createAppointment(userId, { categoria, titulo, fecha_hora: fechaHoraLocalAISO(fecha, hora) });
      alGuardar();
    },
  };
}
