import axios from "axios";
import { API_URL } from "@/config/env";

/**
 * Cliente HTTP único de la aplicación.
 *
 * - `baseURL` sale de `config/env.js`: las rutas relativas ("/auth/profile")
 *   van a la API; las absolutas se respetan tal cual.
 * - El token se añade en cada petición (no en `axios.defaults`), así un
 *   logout surte efecto inmediato en todas las pantallas.
 * - Un 401 fuera del login llama al manejador registrado con
 *   `onUnauthorized` (cerrar sesión y volver al login).
 */
const http = axios.create({ baseURL: API_URL });

let tokenProvider = () => localStorage.getItem("token");
let unauthorizedHandler = null;

export function setTokenProvider(fn) {
  tokenProvider = fn;
}

export function onUnauthorized(fn) {
  unauthorizedHandler = fn;
}

http.interceptors.request.use((config) => {
  const token = tokenProvider();
  if (token && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

http.interceptors.response.use(
  (response) => response,
  async (error) => {
    const status = error?.response?.status;
    const url = error?.config?.url || "";
    // `skipAuthRedirect`: quien llama gestiona el 401 (p. ej. la comprobación
    // de sesión al arrancar, que deja la redirección al router).
    const skip = error?.config?.skipAuthRedirect;
    if (status === 401 && !skip && !url.includes("/auth/login") && unauthorizedHandler) {
      await unauthorizedHandler(error);
    }
    return Promise.reject(error);
  },
);

/** Petición cancelada con AbortController (no es un error que mostrar). */
export const isCancel = (err) => axios.isCancel(err) || err?.name === "CanceledError";

/** Mensaje legible de un error de la API. */
export function apiErrorMessage(err, fallback = "Error de comunicación con el servidor") {
  if (!err?.response) {
    return err?.code === "ECONNABORTED"
      ? "El servidor tardó demasiado en responder."
      : "No se puede conectar al servidor.";
  }
  const msg = err.response.data?.message;
  if (Array.isArray(msg)) return msg.join(". ");
  return msg || fallback;
}

export default http;
