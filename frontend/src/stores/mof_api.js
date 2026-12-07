import http from "@/api/http";
import { API_URL } from "@/config/env";

export const MOF_URL = `${API_URL}/mof`;

export async function getMof(path) {
  const response = await http.get(`${MOF_URL}${path}`);
  return response.data;
}

export function mofErrorMessage(err) {
  if (!err.response) {
    return "No se puede conectar al servidor. Comuníquese con el administrador del sistema.";
  }
  return err.response.data?.message || err.message;
}
