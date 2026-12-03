import axios from "axios";

/**
 * Cierra la sesión y vuelve al login cuando la API responde 401
 * (token caducado, usuario desactivado o eliminado).
 * Toda la API exige JWT, así que sin esto las pantallas quedarían vacías.
 */
export function installAuthInterceptor(router, authStore) {
  let redirecting = false;

  axios.interceptors.response.use(
    (response) => response,
    async (error) => {
      const status = error?.response?.status;
      const url = error?.config?.url || "";
      const isLoginRequest = url.includes("/auth/login");

      if (status === 401 && !isLoginRequest && authStore.isAuthenticated && !redirecting) {
        redirecting = true;
        authStore.logout();
        const current = router.currentRoute.value;
        try {
          await router.replace({
            name: "login",
            query: current.name !== "login" ? { redirect: current.fullPath } : {},
          });
        } finally {
          redirecting = false;
        }
      }
      return Promise.reject(error);
    },
  );
}
