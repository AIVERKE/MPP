import { createRouter, createWebHistory } from 'vue-router'
import { useAuthStore } from '../stores/auth'
import Login from '../views/Login.vue'

const SUPER_ADMIN = 'Super admin'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/login',
      name: 'login',
      component: Login,
      meta: { requiresAuth: false }
    },
    {
      path: '/',
      name: 'home',
      component: () => import('../views/Home.vue'),
      meta: { requiresAuth: true }
    },
    {
      path: '/usuarios',
      name: 'usuarios',
      component: () => import('../views/Usuarios.vue'),
      meta: { requiresAuth: true, roles: [SUPER_ADMIN] }
    },
    {
      // Figuras y acciones: la API las deja crear a cualquier rol de escritura.
      path: '/configuracion',
      name: 'configuracion',
      component: () => import('../views/Configuracion.vue'),
      meta: { requiresAuth: true, requiresMppWrite: true }
    },
    {
      path: '/auditoria',
      name: 'auditoria_sistema',
      component: () => import('../views/AuditoriaSistema.vue'),
      meta: { requiresAuth: true, roles: [SUPER_ADMIN] }
    },
    {
        path:"/mpp/gestion-mpp",
        name:"cabecera_mpp",
        component: () => import('../views/MPP/CabeceraMpp.vue'),
        meta: { requiresAuth: true, requiresMppWrite: true }
    },
    {
        path:"/mpp/historial-mpp",
        name:"historial_mpp",
        component: () => import('../views/MPP/HistorialMpp.vue'),
        meta: { requiresAuth: true }
    },
    // Rutas MOF del repositorio anterior
    {
      path: '/reportes/ejecutivo',
      name: 'dashboard_ejecutivo',
      component: () => import('../views/MOF/DashboardEjecutivo.vue'),
      meta: { requiresAuth: true }
    },
    {
      path: '/reportes/facultativo',
      name: 'dashboard_facultativo',
      component: () => import('../views/MOF/DashboardFacultativo.vue'),
      meta: { requiresAuth: true }
    },
    {
      path: "/mof/listar-unidades",
      name: 'mof_listar_unidades',
      component: () => import('../views/MOF/ListarUnidades.vue'),
      meta: { requiresAuth: true }
    },
    {
      path: "/mof/arbol-unidades",
      name: "mof_tree_unidades",
      component: () => import('../views/MOF/TreeUnidades.vue'),
      meta: { requiresAuth: true }
    },
    {
      path: "/mof/organigrama-unidades",
      name: "organigrama_unidades",
      component: () => import('../views/MOF/OrganigramaVueFlow.vue'),
      meta: { requiresAuth: true }
    },
    {
      path: '/:pathMatch(.*)*',
      name: 'no_encontrado',
      component: () => import('../views/NoEncontrado.vue'),
      meta: { requiresAuth: true }
    }
  ]
})

/**
 * Decide a dónde va una navegación. Exportada para poder probarla.
 * - Sin sesión: al login, recordando la ruta pedida.
 * - `meta.roles`: hace falta alguno de esos roles.
 * - `meta.requiresMppWrite`: hace falta un rol de escritura MPP.
 */
export function resolveNavigation(to, authStore) {
  if (to.meta.requiresAuth && !authStore.isAuthenticated) {
    return { name: 'login', query: { redirect: to.fullPath } }
  }
  if (to.name === 'login' && authStore.isAuthenticated) {
    return { path: '/' }
  }
  const roles = to.meta.roles
  if (Array.isArray(roles) && roles.length && !roles.some((r) => authStore.hasRole(r))) {
    return { path: '/' }
  }
  if (to.meta.requiresMppWrite && !authStore.canEditMpp) {
    return { name: 'historial_mpp' }
  }
  return true
}

router.beforeEach(async (to) => {
  const authStore = useAuthStore()
  // La primera navegación espera a validar la sesión guardada (token
  // caducado o roles cambiados desde el último login).
  await authStore.init()
  return resolveNavigation(to, authStore)
})

export default router