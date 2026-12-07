import { onUnauthorized } from "@/api/http";

/**
 * Cierra la sesión y vuelve al login cuando la API responde 401
 * (token caducado, usuario desactivado o eliminado), recordando la ruta
 * para volver a ella tras iniciar sesión.
 */
export function installAuthInterceptor(router, authStore) {
  let redirecting = false;

  onUnauthorized(async () => {
    if (!authStore.isAuthenticated || redirecting) return;
    redirecting = true;
    authStore.logout();
    const current = router.currentRoute.value;
    try {
      await router.replace({
        name: "login",
        query: current.name && current.name !== "login" ? { redirect: current.fullPath } : {},
      });
    } finally {
      redirecting = false;
    }
  });
}
