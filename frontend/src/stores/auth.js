import { defineStore } from "pinia";
import { ref, computed } from "vue";
import http, { setTokenProvider } from "@/api/http";

const AUTH_TIMEOUT_MS = 5000;

const MSG_BAD_CREDENTIALS = "Usuario o contraseña incorrectos";
const MSG_SERVER_DOWN = "El servidor de autenticación no está disponible.";

/** `exp` del JWT en milisegundos, o null si no se puede leer. */
function tokenExpiry(jwt) {
  try {
    const payload = jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const { exp } = JSON.parse(atob(payload));
    return typeof exp === "number" ? exp * 1000 : null;
  } catch {
    return null;
  }
}

export function isTokenExpired(jwt, now = Date.now()) {
  const exp = tokenExpiry(jwt);
  return exp !== null && exp <= now;
}

export const useAuthStore = defineStore("auth", () => {
  localStorage.removeItem("is_local_token");

  const token = ref(localStorage.getItem("token") || null);
  const user = ref(JSON.parse(localStorage.getItem("user") || "null"));
  const isAuthenticated = computed(() => !!token.value);

  setTokenProvider(() => token.value);

  function formatDisplayName(username, nombre) {
    if (nombre && !nombre.includes("@")) return nombre;
    const raw = (nombre || username || "Usuario").trim();
    if (raw.includes("@")) {
      const prefix = raw.split("@")[0];
      return prefix.toLowerCase() === "admin"
        ? "Administrador"
        : prefix.charAt(0).toUpperCase() + prefix.slice(1);
    }
    if (/^user\d+$/i.test(raw)) {
      return `Usuario ${raw.replace(/\D/g, "")}`;
    }
    if (raw.toLowerCase() === "admin") {
      return "Administrador";
    }
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }

  function setUser(data) {
    const roleNames = (data.roles || []).map((r) => (typeof r === "string" ? r : r.nombre));
    user.value = {
      id: data.id,
      username: data.username,
      nombre: formatDisplayName(data.username, data.nombre),
      roles: roleNames,
      rol: roleNames.length ? roleNames.join(", ") : "Usuario",
    };
    localStorage.setItem("user", JSON.stringify(user.value));
  }

  function applySession(data) {
    token.value = data.access_token;
    localStorage.setItem("token", token.value);
    setUser(data.user);
  }

  async function login(username, password) {
    let response;
    try {
      response = await http.post(
        "/auth/login",
        { username, password },
        { timeout: AUTH_TIMEOUT_MS },
      );
    } catch (err) {
      const status = err.response?.status;
      if (status === 401) throw new Error(MSG_BAD_CREDENTIALS, { cause: err });
      if (status === 429) {
        throw new Error("Demasiados intentos. Espere un momento y vuelva a intentarlo.", { cause: err });
      }
      throw new Error(MSG_SERVER_DOWN, { cause: err });
    }
    applySession(response.data);
    return true;
  }

  function logout() {
    token.value = null;
    user.value = null;
    localStorage.removeItem("token");
    localStorage.removeItem("user");
  }

  /**
   * Comprobación de la sesión guardada al arrancar: un token caducado se
   * descarta sin llamar a la API; uno vigente se valida con /auth/profile,
   * que además trae los roles actuales (pueden haber cambiado desde el login).
   * Si la API no responde se conserva la sesión: la primera petición que
   * reciba un 401 la cerrará.
   */
  let initPromise = null;
  function init() {
    if (!initPromise) initPromise = refreshSession();
    return initPromise;
  }

  async function refreshSession() {
    if (!token.value) return;
    if (isTokenExpired(token.value)) {
      logout();
      return;
    }
    try {
      const { data } = await http.get("/auth/profile", {
        timeout: AUTH_TIMEOUT_MS,
        skipAuthRedirect: true,
      });
      setUser({
        id: data.userId,
        username: data.username,
        nombre: user.value?.nombre,
        roles: data.roles,
      });
    } catch (err) {
      if (err.response?.status === 401) logout();
    }
  }

  function hasRole(roleName) {
    const roles = user.value?.roles;
    if (Array.isArray(roles) && roles.length) {
      return roles.includes(roleName);
    }
    return user.value?.rol === roleName;
  }

  const roleList = computed(() => {
    if (Array.isArray(user.value?.roles) && user.value.roles.length) {
      return user.value.roles;
    }
    return user.value?.rol ? [user.value.rol] : [];
  });

  const MPP_WRITE_ROLES = [
    "Elaborador",
    "Validador de Planificación",
    "Validador Técnico",
    "Super admin",
  ];

  const canEditMpp = computed(() =>
    roleList.value.some((r) => MPP_WRITE_ROLES.includes(r)),
  );

  const isSoloConsultor = computed(() => {
    const roles = roleList.value;
    return (
      roles.includes("Consultor") &&
      !roles.some((r) => MPP_WRITE_ROLES.includes(r))
    );
  });

  return {
    token,
    isAuthenticated,
    user,
    login,
    logout,
    init,
    hasRole,
    canEditMpp,
    isSoloConsultor,
  };
});
