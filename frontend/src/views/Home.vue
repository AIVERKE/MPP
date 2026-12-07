<script setup>
import { ref, onMounted, computed, watch } from "vue";
import { useRouter } from "vue-router";
import http from "@/api/http";
import { useAuthStore } from "@/stores/auth";
import { useMppCoreStore } from "@/stores/mpp_core";
import { API_URL } from "@/config/env";
import { ESTADOS_MPP } from "@/components/dashboard/estados";
import DashboardHeader from "@/components/dashboard/DashboardHeader.vue";
import KpiCard from "@/components/dashboard/KpiCard.vue";
import RecentProceduresCard from "@/components/dashboard/RecentProceduresCard.vue";
import StatusBreakdownCard from "@/components/dashboard/StatusBreakdownCard.vue";
import QuickAccessCard from "@/components/dashboard/QuickAccessCard.vue";

const router = useRouter();
const authStore = useAuthStore();
const mppStore = useMppCoreStore();

const isSoloConsultor = computed(() => authStore.isSoloConsultor);
const PUBLICADOS = ["Aprobado", "Renovado"];

const statsData = ref({
  totalProcesos: 0,
  totalProcedimientos: 0,
  totalUsuarios: 0,
  totalUnidades: 0,
});

const loadingConsultor = ref(false);
const publicados = ref([]);
const searchQuery = ref("");
const filterUnidad = ref(null);
const filterProceso = ref(null);
const filterCategoria = ref(null);
const filterEstado = ref("Aprobado");
const favorites = ref([]);
const lastVisitIso = ref(null);
const avisosDismissed = ref(false);

const FAV_KEY = computed(
  () => `mpp_consultor_favorites_${authStore.user?.id || "anon"}`,
);
const VISIT_KEY = computed(
  () => `mpp_consultor_last_visit_${authStore.user?.id || "anon"}`,
);

function loadFavorites() {
  try {
    favorites.value = JSON.parse(localStorage.getItem(FAV_KEY.value) || "[]");
  } catch {
    favorites.value = [];
  }
}

function saveFavorites() {
  localStorage.setItem(FAV_KEY.value, JSON.stringify(favorites.value));
}

function toggleFavorite(id) {
  const n = Number(id);
  if (favorites.value.includes(n)) {
    favorites.value = favorites.value.filter((x) => x !== n);
  } else {
    favorites.value = [...favorites.value, n];
  }
  saveFavorites();
}

function isFavorite(id) {
  return favorites.value.includes(Number(id));
}

function touchLastVisit() {
  const prev = localStorage.getItem(VISIT_KEY.value);
  lastVisitIso.value = prev;
  localStorage.setItem(VISIT_KEY.value, new Date().toISOString());
}

const fetchStats = async () => {
  try {
    const response = await http.get(`${API_URL}/dashboard/stats`);
    if (response.data) {
      statsData.value = response.data;
    }
  } catch (err) {
    console.error("Error al obtener estadísticas del dashboard:", err);
  }
};

const fetchPublicados = async () => {
  loadingConsultor.value = true;
  try {
    const params = {};
    if (searchQuery.value?.trim()) params.q = searchQuery.value.trim();
    if (filterUnidad.value != null) params.id_unidad = filterUnidad.value;
    if (filterCategoria.value) params.tipo_proceso = filterCategoria.value;
    const response = await http.get(
      `${API_URL}/procesos/procedimientos`,
      { params },
    );
    const list = response.data?.data || response.data || [];
    publicados.value = list.filter((p) =>
      PUBLICADOS.includes(p.estado_version),
    );
  } catch (err) {
    console.error("Error al cargar procedimientos publicados:", err);
    publicados.value = [];
  } finally {
    loadingConsultor.value = false;
  }
};

const fechaPublicacion = (p) => {
  const d = p.updatedAt || p.createdAt || p.updated_at || p.created_at;
  return d ? new Date(d) : null;
};

const formatFecha = (p) => {
  const d = fechaPublicacion(p);
  if (!d) return "—";
  return d.toLocaleDateString("es-BO", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
};

const unidadResponsable = (p) => {
  const unidades = p.proceso?.unidades || [];
  if (unidades.length) return unidades.map((u) => u.nombre).join(", ");
  const inst = p.instalaciones || [];
  if (inst.length) return inst.map((u) => u.nombre).join(", ");
  return "—";
};

const filteredPublicados = computed(() => {
  let list = [...publicados.value];

  if (filterEstado.value && filterEstado.value !== "Todos") {
    list = list.filter((p) => p.estado_version === filterEstado.value);
  }

  if (filterProceso.value != null) {
    list = list.filter(
      (p) => Number(p.proceso?.id_proceso || p.id_proceso) === Number(filterProceso.value),
    );
  }

  const q = searchQuery.value?.trim().toLowerCase() || "";
  if (q) {
    list = list.filter((p) => {
      const haystack = [
        p.nombre,
        p.codigo,
        p.objetivos,
        p.alcance,
        p.proceso?.nombre,
        p.proceso?.codigo,
        p.proceso?.tipo_proceso,
        unidadResponsable(p),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }

  return list.sort((a, b) => {
    const da = fechaPublicacion(a)?.getTime() || 0;
    const db = fechaPublicacion(b)?.getTime() || 0;
    return db - da;
  });
});

// La lista completa se necesita para los totales, favoritos y novedades; solo
// se pinta una página de resultados para no renderizar cientos de tarjetas.
const RESULTADOS_POR_PAGINA = 10;
const paginaResultados = ref(1);
const totalPaginasResultados = computed(() =>
  Math.max(1, Math.ceil(filteredPublicados.value.length / RESULTADOS_POR_PAGINA)),
);
const publicadosPagina = computed(() => {
  const inicio = (paginaResultados.value - 1) * RESULTADOS_POR_PAGINA;
  return filteredPublicados.value.slice(inicio, inicio + RESULTADOS_POR_PAGINA);
});
// Cualquier cambio de filtros o de datos vuelve a la primera página.
watch(filteredPublicados, () => {
  paginaResultados.value = 1;
});

const totalPublicados = computed(() =>
  publicados.value.filter((p) => PUBLICADOS.includes(p.estado_version)).length,
);

const actualizadosRecientes = computed(() => {
  const since = Date.now() - 30 * 24 * 60 * 60 * 1000;
  return publicados.value.filter((p) => {
    const d = fechaPublicacion(p);
    return d && d.getTime() >= since;
  }).length;
});

const proximosRevision = computed(() =>
  publicados.value.filter((p) => p.estado_version === "Renovado").length,
);

const modificadosDesdeVisita = computed(() => {
  if (!lastVisitIso.value) return filteredPublicados.value.slice(0, 8);
  const since = new Date(lastVisitIso.value).getTime();
  return filteredPublicados.value
    .filter((p) => {
      const d = fechaPublicacion(p);
      return d && d.getTime() > since;
    })
    .slice(0, 12);
});

const favoritosProcedimientos = computed(() =>
  filteredPublicados.value.filter((p) => isFavorite(p.id_procedimiento)),
);

const avisosNuevasVersiones = computed(() => {
  const since = Date.now() - 14 * 24 * 60 * 60 * 1000;
  return publicados.value
    .filter((p) => {
      const d = fechaPublicacion(p);
      return d && d.getTime() >= since && PUBLICADOS.includes(p.estado_version);
    })
    .slice(0, 5);
});

const unidadFilterItems = computed(() => {
  const items = [{ title: "Todas las unidades", value: null }];
  const seen = new Set();
  for (const p of publicados.value) {
    for (const u of p.proceso?.unidades || []) {
      if (!seen.has(u.id_unidad)) {
        seen.add(u.id_unidad);
        items.push({ title: u.nombre, value: u.id_unidad });
      }
    }
  }
  for (const u of mppStore.unidades || []) {
    if (!seen.has(u.id_unidad)) {
      seen.add(u.id_unidad);
      items.push({ title: u.nombre, value: u.id_unidad });
    }
  }
  return items;
});

const procesoFilterItems = computed(() => {
  const items = [{ title: "Todos los procesos", value: null }];
  const seen = new Set();
  for (const p of publicados.value) {
    const id = p.proceso?.id_proceso || p.id_proceso;
    const nombre = p.proceso?.nombre;
    if (id && nombre && !seen.has(id)) {
      seen.add(id);
      items.push({ title: nombre, value: id });
    }
  }
  return items;
});

const categoriaItems = ["Sustantivo", "Apoyo", "Estratégico"];
const estadoItems = ["Aprobado", "Renovado", "Todos"];

function openDetalle(proc) {
  router.push({
    name: "historial_mpp",
    query: { procedimientoId: String(proc.id_procedimiento) },
  });
}

function irHistorial() {
  router.push({ name: "historial_mpp" });
}

watch([filterUnidad, filterCategoria], () => {
  if (isSoloConsultor.value) fetchPublicados();
});

onMounted(async () => {
  if (isSoloConsultor.value) {
    loadFavorites();
    touchLastVisit();
    await Promise.all([
      fetchPublicados(),
      mppStore.fetchUnidades?.() || Promise.resolve(),
      mppStore.fetchProcesos?.() || Promise.resolve(),
    ]);
    return;
  }

  loadingMpp.value = true;
  try {
    await Promise.all([fetchStats(), mppStore.fetchProcedimientos().catch(() => {})]);
  } finally {
    loadingMpp.value = false;
  }
});

const canEditMpp = computed(() => authStore.canEditMpp);
const loadingMpp = ref(false);

const totalProcedimientosMpp = computed(() => mppStore.procedimientos.length);

const estadoResumen = computed(() => {
  const total = totalProcedimientosMpp.value;
  return ESTADOS_MPP.map((e) => {
    const count = mppStore.procedimientos.filter(
      (p) => p.estado_version === e.estado,
    ).length;
    return { ...e, count, percent: total ? Math.round((count * 100) / total) : 0 };
  });
});

const totalPublicadosMpp = computed(() =>
  mppStore.procedimientos.filter((p) => PUBLICADOS.includes(p.estado_version)).length,
);

const ultimosModificados = computed(() =>
  [...mppStore.procedimientos]
    .sort(
      (a, b) =>
        (fechaPublicacion(b)?.getTime() || 0) - (fechaPublicacion(a)?.getTime() || 0),
    )
    .slice(0, 6),
);

const stats = computed(() => [
  {
    title: "Procesos",
    value: statsData.value.totalProcesos,
    icon: "mdi-format-list-text",
    color: "#F43F5E",
    badge: "Registrados",
  },
  {
    title: "Procedimientos",
    value: statsData.value.totalProcedimientos,
    icon: "mdi-file-document-outline",
    color: "#10B981",
    badge: "Registrados",
  },
  {
    title: "Usuarios del Sistema",
    value: statsData.value.totalUsuarios,
    icon: "mdi-account-group-outline",
    color: "#4F46E5",
    badge: "Activos",
  },
  {
    title: "Procedimientos Publicados",
    value: totalPublicadosMpp.value,
    icon: "mdi-check-circle-outline",
    color: "#22D3EE",
    badge: "Vigentes",
  },
]);

const quickAccess = computed(() => [
  ...(canEditMpp.value
    ? [{ label: "Generador", icon: "mdi-sitemap-outline", to: "/mpp/gestion-mpp", color: "#4338CA", soft: "#EEF2FF", border: "#E0E7FF" }]
    : []),
  { label: "Historial", icon: "mdi-history", to: "/mpp/historial-mpp", color: "#0F766E", soft: "#F0FDFA", border: "#CCFBF1" },
]);
</script>

<template>
  <!-- ===================== DASHBOARD CONSULTOR ===================== -->
  <v-container v-if="isSoloConsultor" fluid class="pa-0">
    <div class="mb-6">
      <h1 class="text-h4 font-weight-black mb-1 text-slate-800">
        Consulta de procedimientos
      </h1>
      <div class="text-body-2 d-flex align-center text-slate-500">
        <v-icon size="18" class="mr-2">mdi-book-open-page-variant</v-icon>
        <span>Inicio</span>
        <v-icon size="16" class="mx-1">mdi-chevron-right</v-icon>
        <span class="font-weight-bold text-primary">Procedimientos publicados</span>
      </div>
      <p class="text-body-2 text-slate-500 mt-2 mb-0">
        Encuentre y consulte la versión vigente de procedimientos Aprobados o Renovados
        de toda la universidad. Solo lectura.
      </p>
    </div>

    <!-- Buscador principal -->
    <v-card class="rounded-xl border-0 shadow-sm mb-4" elevation="2">
      <v-card-text class="pa-4">
        <v-row dense align="center">
          <v-col cols="12" md="4">
            <v-text-field
              v-model="searchQuery"
              label="Buscar por nombre, código, unidad, categoría o palabra clave"
              prepend-inner-icon="mdi-magnify"
              variant="outlined"
              density="comfortable"
              hide-details
              clearable
              @keyup.enter="fetchPublicados"
            />
          </v-col>
          <v-col cols="12" sm="6" md="2">
            <v-select
              v-model="filterUnidad"
              :items="unidadFilterItems"
              item-title="title"
              item-value="value"
              label="Unidad"
              variant="outlined"
              density="comfortable"
              hide-details
              clearable
            />
          </v-col>
          <v-col cols="12" sm="6" md="2">
            <v-select
              v-model="filterProceso"
              :items="procesoFilterItems"
              item-title="title"
              item-value="value"
              label="Proceso"
              variant="outlined"
              density="comfortable"
              hide-details
              clearable
            />
          </v-col>
          <v-col cols="6" sm="3" md="2">
            <v-select
              v-model="filterCategoria"
              :items="categoriaItems"
              label="Categoría"
              variant="outlined"
              density="comfortable"
              hide-details
              clearable
            />
          </v-col>
          <v-col cols="6" sm="3" md="2">
            <v-select
              v-model="filterEstado"
              :items="estadoItems"
              label="Estado"
              variant="outlined"
              density="comfortable"
              hide-details
            />
          </v-col>
        </v-row>
      </v-card-text>
    </v-card>

    <!-- Resumen -->
    <v-row>
      <v-col cols="12" sm="4">
        <v-card class="rounded-xl border-0 shadow-sm" elevation="2">
          <v-card-text class="pa-5">
            <div class="text-caption font-weight-bold text-uppercase text-slate-500 mb-1">
              Publicados disponibles
            </div>
            <div class="text-h4 font-weight-black text-slate-800">{{ totalPublicados }}</div>
          </v-card-text>
        </v-card>
      </v-col>
      <v-col cols="12" sm="4">
        <v-card class="rounded-xl border-0 shadow-sm" elevation="2">
          <v-card-text class="pa-5">
            <div class="text-caption font-weight-bold text-uppercase text-slate-500 mb-1">
              Actualizados (30 días)
            </div>
            <div class="text-h4 font-weight-black text-teal-darken-2">{{ actualizadosRecientes }}</div>
          </v-card-text>
        </v-card>
      </v-col>
      <v-col cols="12" sm="4">
        <v-card class="rounded-xl border-0 shadow-sm" elevation="2">
          <v-card-text class="pa-5">
            <div class="text-caption font-weight-bold text-uppercase text-slate-500 mb-1">
              Renovados
            </div>
            <div class="text-h4 font-weight-black text-indigo-darken-2">{{ proximosRevision }}</div>
            <div class="text-caption text-slate-400">Estado Renovado (sin calendario de vigencia)</div>
          </v-card-text>
        </v-card>
      </v-col>
    </v-row>

    <!-- Avisos -->
    <v-alert
      v-if="!avisosDismissed && avisosNuevasVersiones.length"
      type="info"
      variant="tonal"
      class="mt-4 rounded-lg"
      closable
      title="Nuevas versiones publicadas"
      @click:close="avisosDismissed = true"
    >
      <ul class="mb-0 pl-4">
        <li v-for="a in avisosNuevasVersiones" :key="a.id_procedimiento">
          <a href="#" class="text-primary font-weight-bold" @click.prevent="openDetalle(a)">
            {{ a.codigo || "S/C" }} — {{ a.nombre }}
          </a>
          <span class="text-caption text-slate-500">
            · v{{ a.version || "—" }} · {{ formatFecha(a) }}
          </span>
        </li>
      </ul>
    </v-alert>

    <v-row class="mt-2">
      <!-- Lista principal -->
      <v-col cols="12" md="8">
        <v-card class="rounded-xl border-0 shadow-sm" elevation="2">
          <v-card-title class="pa-5 pb-2 d-flex align-center justify-space-between flex-wrap ga-2">
            <div class="d-flex align-center">
              <v-icon start color="primary" class="mr-2">mdi-file-document-multiple</v-icon>
              <span class="text-h6 font-weight-black text-slate-800">Resultados</span>
              <v-chip size="small" class="ml-3" variant="tonal">{{ filteredPublicados.length }}</v-chip>
            </div>
            <v-btn variant="text" color="primary" class="font-weight-bold" @click="irHistorial">
              Ir al historial completo
            </v-btn>
          </v-card-title>
          <v-divider class="mx-5" />
          <v-card-text class="pa-0">
            <div v-if="loadingConsultor" class="text-center py-12">
              <v-progress-circular indeterminate color="primary" />
            </div>
            <div v-else-if="!filteredPublicados.length" class="text-center py-12 text-slate-400">
              <v-icon size="56" color="#CBD5E1">mdi-file-search-outline</v-icon>
              <p class="mt-3 font-weight-bold mb-0">No hay procedimientos publicados con esos filtros</p>
            </div>
            <v-list v-else lines="three" class="bg-transparent">
              <v-list-item
                v-for="p in publicadosPagina"
                :key="p.id_procedimiento"
                class="px-5 border-b"
              >
                <template #prepend>
                  <v-avatar color="indigo-lighten-4" size="40">
                    <v-icon color="indigo-darken-2" size="20">mdi-file-check</v-icon>
                  </v-avatar>
                </template>
                <v-list-item-title class="font-weight-bold text-body-1">
                  {{ p.nombre }}
                </v-list-item-title>
                <v-list-item-subtitle class="text-caption mt-1">
                  <span class="font-weight-black text-primary">{{ p.codigo || "S/C" }}</span>
                  · {{ unidadResponsable(p) }}
                  · v{{ p.version || "—" }}
                  · {{ p.estado_version }}
                  · {{ formatFecha(p) }}
                  <span v-if="p.proceso?.tipo_proceso"> · {{ p.proceso.tipo_proceso }}</span>
                </v-list-item-subtitle>
                <template #append>
                  <div class="d-flex align-center ga-1">
                    <v-btn
                      icon
                      variant="text"
                      size="small"
                      :color="isFavorite(p.id_procedimiento) ? 'amber-darken-2' : 'grey'"
                      @click="toggleFavorite(p.id_procedimiento)"
                    >
                      <v-icon>{{ isFavorite(p.id_procedimiento) ? 'mdi-star' : 'mdi-star-outline' }}</v-icon>
                      <v-tooltip activator="parent">Favorito</v-tooltip>
                    </v-btn>
                    <v-btn
                      size="small"
                      color="primary"
                      variant="tonal"
                      class="rounded-lg font-weight-bold"
                      @click="openDetalle(p)"
                    >
                      Detalle
                    </v-btn>
                  </div>
                </template>
              </v-list-item>
            </v-list>
            <div
              v-if="!loadingConsultor && totalPaginasResultados > 1"
              class="d-flex justify-center py-3"
            >
              <v-pagination
                v-model="paginaResultados"
                :length="totalPaginasResultados"
                density="comfortable"
                total-visible="7"
              />
            </div>
          </v-card-text>
        </v-card>
      </v-col>

      <!-- Lateral -->
      <v-col cols="12" md="4">
        <v-card class="rounded-xl border-0 shadow-sm mb-4" elevation="2">
          <v-card-title class="pa-5 pb-2 text-subtitle-1 font-weight-black">
            Desde su última visita
          </v-card-title>
          <v-divider class="mx-5" />
          <v-card-text class="pa-0">
            <div v-if="!modificadosDesdeVisita.length" class="pa-5 text-caption text-slate-400">
              No hay cambios publicados desde su última visita.
            </div>
            <v-list v-else density="compact" class="bg-transparent">
              <v-list-item
                v-for="p in modificadosDesdeVisita"
                :key="'m-' + p.id_procedimiento"
                @click="openDetalle(p)"
              >
                <v-list-item-title class="text-body-2 font-weight-bold">{{ p.nombre }}</v-list-item-title>
                <v-list-item-subtitle>
                  v{{ p.version || "—" }} · {{ formatFecha(p) }}
                </v-list-item-subtitle>
              </v-list-item>
            </v-list>
          </v-card-text>
        </v-card>

        <v-card class="rounded-xl border-0 shadow-sm" elevation="2">
          <v-card-title class="pa-5 pb-2 text-subtitle-1 font-weight-black">
            Favoritos / acceso rápido
          </v-card-title>
          <v-divider class="mx-5" />
          <v-card-text class="pa-0">
            <div v-if="!favoritosProcedimientos.length" class="pa-5 text-caption text-slate-400">
              Marque procedimientos con la estrella para acceso rápido.
            </div>
            <v-list v-else density="compact" class="bg-transparent">
              <v-list-item
                v-for="p in favoritosProcedimientos"
                :key="'f-' + p.id_procedimiento"
                @click="openDetalle(p)"
              >
                <template #prepend>
                  <v-icon color="amber-darken-2" size="18">mdi-star</v-icon>
                </template>
                <v-list-item-title class="text-body-2 font-weight-bold">{{ p.nombre }}</v-list-item-title>
                <v-list-item-subtitle>{{ p.codigo || "S/C" }} · v{{ p.version || "—" }}</v-list-item-subtitle>
              </v-list-item>
            </v-list>
          </v-card-text>
          <v-card-actions class="pa-4">
            <v-btn block variant="tonal" color="primary" class="font-weight-bold" @click="irHistorial">
              Explorar historial MPP
            </v-btn>
          </v-card-actions>
        </v-card>
      </v-col>
    </v-row>
  </v-container>

  <!-- ===================== DASHBOARD GENERAL ===================== -->
  <v-container v-else fluid class="pa-0">
    <DashboardHeader title="Panel de Control" :can-create="canEditMpp" />

    <v-row class="mb-2">
      <v-col v-for="stat in stats" :key="stat.title" cols="12" sm="6" lg="3">
        <KpiCard v-bind="stat" :loading="loadingMpp" />
      </v-col>
    </v-row>

    <v-row align="start">
      <v-col cols="12" lg="8">
        <RecentProceduresCard
          :items="ultimosModificados"
          :total="totalProcedimientosMpp"
          :loading="loadingMpp"
          :can-create="canEditMpp"
          :format-fecha="formatFecha"
          @open="openDetalle"
          @ver-historial="irHistorial"
        />
      </v-col>

      <v-col cols="12" lg="4" class="d-flex flex-column ga-6">
        <StatusBreakdownCard
          :items="estadoResumen"
          :total="totalProcedimientosMpp"
          :loading="loadingMpp"
        />
        <QuickAccessCard :items="quickAccess" />
      </v-col>
    </v-row>
  </v-container>
</template>

<style scoped>
.border-b { border-bottom: 1px solid rgba(0, 0, 0, 0.06); }
</style>
