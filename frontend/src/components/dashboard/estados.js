export const ESTADOS_MPP = [
  { estado: "Borrador", icon: "mdi-pencil-outline", color: "#475569", soft: "#F1F5F9", border: "#E2E8F0" },
  { estado: "En revisión", icon: "mdi-eye-outline", color: "#F59E0B", soft: "#FFFBEB", border: "#FDE68A" },
  { estado: "Aprobado", icon: "mdi-check", color: "#10B981", soft: "#ECFDF5", border: "#A7F3D0" },
  { estado: "Renovado", icon: "mdi-autorenew", color: "#0EA5E9", soft: "#F0F9FF", border: "#BAE6FD" },
];

/** Valores válidos de estado_version (deben coincidir con el backend). */
export const ESTADOS_VERSION = ESTADOS_MPP.map((e) => e.estado);

export const estadoInfo = (estado) =>
  ESTADOS_MPP.find((e) => e.estado === estado) || ESTADOS_MPP[0];
