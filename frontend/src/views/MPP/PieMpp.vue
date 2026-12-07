<template>
  <div class="fill-height d-flex flex-column bg-transparent px-3 pt-3 pb-3 overflow-hidden" style="width: 100%;">
    <!-- TOOLBAR SUPERIOR CORPORATIVO (ESTÁNDAR MOF - AMPLIO, HOMOLOGADO Y SIEMPRE VISIBLE) -->
    <v-card elevation="2" class="mb-3 rounded-xl border pa-4 bg-white flex-shrink-0 overflow-hidden">
      <!-- Fila 1: Identificación y Estado -->
      <div class="d-flex align-center justify-space-between flex-wrap ga-3">
        <div class="d-flex align-center ga-3">
          <v-btn
            icon="mdi-arrow-left"
            variant="tonal"
            color="primary"
            size="small"
            class="rounded-lg"
            @click="$emit('back')"
            title="Volver a la Matriz"
          ></v-btn>
          <v-divider vertical class="my-1"></v-divider>
          <v-avatar color="primary-lighten-5" class="rounded-lg" size="40">
            <v-icon color="primary" size="22">mdi-check-decagram-outline</v-icon>
          </v-avatar>
          <div>
            <div class="text-subtitle-1 font-weight-bold text-slate-800 leading-tight uppercase">
              Información Complementaria
            </div>
            <div class="d-flex align-center ga-2 mt-0.5">
              <span class="text-caption text-grey-darken-1">{{ procesoNombre }} — {{ procedimientoNombre }}</span>
              <v-chip size="x-small" color="primary" variant="tonal" class="font-weight-bold">v{{ procedimientoVersion }}</v-chip>
              <v-chip size="x-small" :color="estadoVersionColor" variant="tonal" class="font-weight-bold uppercase">
                {{ procedimientoEstadoVersion }}
              </v-chip>
            </div>
          </div>
        </div>

        <div class="d-flex align-center ga-3">
          <div class="d-flex align-center ga-2">
            <span class="text-caption font-weight-bold text-uppercase text-grey-darken-1">Estado:</span>
            <EstadoVersionSelector
              :procedimiento-id="Number(procedimientoId)"
              :estado="procedimientoEstadoVersion"
              @changed="onEstadoCambiado"
              @error="(msg) => showNotification(msg, 'error')"
            />
          </div>

          <v-btn
            color="success"
            variant="flat"
            size="small"
            prepend-icon="mdi-content-save-all"
            class="rounded-lg font-weight-bold text-none px-4"
            @click="handleSaveAndExit"
          >
            Guardar y Salir
          </v-btn>
        </div>
      </div>

      <!-- Separador homogéneo -->
      <v-divider class="my-3"></v-divider>

      <!-- Fila 2: Pestañas de Navegación Homologadas -->
      <v-tabs
        v-model="activeTab"
        color="primary"
        density="comfortable"
        class="custom-mpp-tabs"
      >
        <v-tab value="instalaciones" class="font-weight-bold text-none">
          <v-icon start size="18">mdi-office-building-cog</v-icon>
          Instalaciones
        </v-tab>
        <v-tab value="indicadores" class="font-weight-bold text-none">
          <v-icon start size="18">mdi-chart-line</v-icon>
          KPIs (Indicadores)
        </v-tab>
        <v-tab value="normativas" class="font-weight-bold text-none">
          <v-icon start size="18">mdi-gavel</v-icon>
          Marco Normativo
        </v-tab>
        <v-tab value="sistemas" class="font-weight-bold text-none">
          <v-icon start size="18">mdi-laptop-account</v-icon>
          Sistemas
        </v-tab>
        <v-tab value="equipos" class="font-weight-bold text-none">
          <v-icon start size="18">mdi-toolbox-outline</v-icon>
          Equipos
        </v-tab>
      </v-tabs>
    </v-card>

    <!-- TARJETA DE CONTENIDO DE LA PESTAÑA ACTIVA -->
    <v-card elevation="2" class="flex-grow-1 rounded-xl border bg-white overflow-hidden d-flex flex-column">
      <v-card-text class="pa-6 flex-grow-1 overflow-y-auto">
        <v-alert
          v-if="soloLectura"
          type="info"
          variant="tonal"
          density="compact"
          class="mb-4"
          icon="mdi-lock-outline"
        >
          El procedimiento está en estado <strong>{{ procedimientoEstadoVersion }}</strong> y no se puede editar.
          <template v-if="procedimientoEstadoVersion === 'Aprobado' || procedimientoEstadoVersion === 'Renovado'">
            Para cambiarlo, cree una nueva versión desde el historial.
          </template>
        </v-alert>
        <v-window v-model="activeTab">
        <!-- PESTAÑA: INSTALACIONES -->
        <v-window-item value="instalaciones">
          <div class="mb-4">
            <h3 class="text-h6 font-weight-bold text-grey-darken-3">
              Unidades / Instalaciones Participantes
            </h3>
            <p class="text-caption text-grey-darken-1">
              Seleccione de la lista de dependencias físicas u oficinas donde se realiza o supervisa este procedimiento. Los cambios se guardan automáticamente.
            </p>
          </div>

          <div class="mt-4">
            <v-autocomplete
              v-model="selectedInstallationIds"
              :disabled="soloLectura"
              :items="mppStore.unidades"
              item-title="nombre"
              item-value="id_unidad"
              label="Buscar y asociar dependencias físicas..."
              placeholder="Escriba el nombre de la oficina..."
              multiple
              chips
              closable-chips
              clearable
              variant="outlined"
              density="comfortable"
              prepend-inner-icon="mdi-office-building-cog"
              no-data-text="No se encontraron dependencias"
            >
              <template v-slot:chip="{ props, item }">
                <v-chip
                  v-bind="props"
                  color="primary"
                  variant="tonal"
                  class="font-weight-bold"
                >
                  <template v-slot:prepend>
                    <v-icon start size="16">mdi-domain</v-icon>
                  </template>
                  {{ item.title }}
                </v-chip>
              </template>

            </v-autocomplete>
          </div>
        </v-window-item>

        <!-- PESTAÑA: KPIs (INDICADORES) -->
        <v-window-item value="indicadores">
          <div class="d-flex align-center justify-space-between mb-4">
            <div>
              <h3 class="text-h6 font-weight-bold text-grey-darken-3">
                Indicadores de Rendimiento (KPIs)
              </h3>
              <p class="text-caption text-grey-darken-1">
                Métricas y fórmulas para medir la eficiencia y calidad del
                trámite.
              </p>
            </div>
            <v-btn
              color="primary"
              prepend-icon="mdi-plus"
              class="rounded-lg font-weight-bold"
              :disabled="soloLectura"
              @click="openModal('indicador')"
            >
              Nuevo Indicador
            </v-btn>
          </div>

          <v-table class="rounded-xl border bg-surface overflow-hidden">
            <thead class="bg-slate-50">
              <tr>
                <th class="font-weight-bold text-left">Denominación</th>
                <th class="font-weight-bold text-left">Fórmula</th>
                <th class="font-weight-bold text-center">Meta</th>
                <th class="font-weight-bold text-center">Frecuencia</th>
                <th class="font-weight-bold text-center" width="120">
                  Acciones
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="indicadoresFiltrados.length === 0">
                <td colspan="5" class="text-center py-8 text-grey">
                  No hay indicadores registrados para este procedimiento.
                  ¡Agrega uno!
                </td>
              </tr>
              <tr v-for="item in indicadoresFiltrados" :key="item.id_indicador">
                <td class="text-body-2 font-weight-bold text-grey-darken-3">
                  {{ item.denominacion }}
                </td>
                <td class="text-caption font-mono text-grey-darken-1">
                  {{ item.formula || "No definida" }}
                </td>
                <td
                  class="text-body-2 text-center font-weight-bold text-green-darken-2"
                >
                  {{ item.meta || "-" }}
                </td>
                <td class="text-caption text-center">
                  {{ item.frecuencia || "Mensual" }}
                </td>
                <td class="text-center">
                  <v-btn
                    icon
                    size="small"
                    variant="tonal"
                    color="primary"
                    class="mr-1"
                    :disabled="soloLectura"
                    @click="openModal('indicador', item)"
                    ><v-icon size="16">mdi-pencil</v-icon></v-btn
                  >
                  <v-btn
                    icon
                    size="small"
                    variant="tonal"
                    color="error"
                    :disabled="soloLectura"
                    @click="deleteResource('indicador', item.id_indicador)"
                    ><v-icon size="16">mdi-link-variant-off</v-icon></v-btn
                  >
                </td>
              </tr>
            </tbody>
          </v-table>
        </v-window-item>

        <!-- PESTAÑA: MARCO NORMATIVO -->
        <v-window-item value="normativas">
          <div class="d-flex align-center justify-space-between mb-4">
            <div>
              <h3 class="text-h6 font-weight-bold text-grey-darken-3">
                Marco Legal y Directivas
              </h3>
              <p class="text-caption text-grey-darken-1">
                Leyes, reglamentos y normativas de calidad que amparan el
                procedimiento.
              </p>
            </div>
            <v-btn
              color="primary"
              prepend-icon="mdi-plus"
              class="rounded-lg font-weight-bold"
              :disabled="soloLectura"
              @click="openModal('normativa')"
            >
              Nueva Norma
            </v-btn>
          </div>

          <v-table class="rounded-xl border bg-surface overflow-hidden">
            <thead class="bg-slate-50">
              <tr>
                <th class="font-weight-bold text-left">Código / Referencia</th>
                <th class="font-weight-bold text-left">Nombre de la Norma</th>
                <th class="font-weight-bold text-left">URL / Documento</th>
                <th class="font-weight-bold text-center" width="120">
                  Acciones
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="normativasFiltradas.length === 0">
                <td colspan="4" class="text-center py-8 text-grey">
                  No hay normativas registradas para este procedimiento. ¡Agrega
                  una!
                </td>
              </tr>
              <tr v-for="item in normativasFiltradas" :key="item.id_normativa">
                <td class="text-body-2 font-weight-bold text-grey-darken-3">
                  {{ item.codigo || "S/C" }}
                </td>
                <td class="text-body-2 text-grey-darken-2">
                  {{ item.nombre }}
                </td>
                <td class="text-caption text-left">
                  <a
                    v-if="safeHref(item.url)"
                    :href="safeHref(item.url)"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="text-primary text-decoration-none font-weight-bold"
                  >
                    <v-icon size="16">mdi-open-in-new</v-icon> Ver Documento
                  </a>
                  <span v-else class="text-grey">Sin enlace</span>
                </td>
                <td class="text-center">
                  <v-btn
                    icon
                    size="small"
                    variant="tonal"
                    color="primary"
                    class="mr-1"
                    :disabled="soloLectura"
                    @click="openModal('normativa', item)"
                    ><v-icon size="16">mdi-pencil</v-icon></v-btn
                  >
                  <v-btn
                    icon
                    size="small"
                    variant="tonal"
                    color="error"
                    :disabled="soloLectura"
                    @click="deleteResource('normativa', item.id_normativa)"
                    ><v-icon size="16">mdi-link-variant-off</v-icon></v-btn
                  >
                </td>
              </tr>
            </tbody>
          </v-table>
        </v-window-item>

        <!-- PESTAÑA: SISTEMAS DE INFORMACIÓN -->
        <v-window-item value="sistemas">
          <div class="d-flex align-center justify-space-between mb-4">
            <div>
              <h3 class="text-h6 font-weight-bold text-grey-darken-3">
                Sistemas de Información / Software
              </h3>
              <p class="text-caption text-grey-darken-1">
                Herramientas digitales e informáticas requeridas en los pasos
                del flujo.
              </p>
            </div>
            <v-btn
              color="primary"
              prepend-icon="mdi-plus"
              class="rounded-lg font-weight-bold"
              :disabled="soloLectura"
              @click="openModal('sistema')"
            >
              Nuevo Sistema
            </v-btn>
          </div>

          <v-table class="rounded-xl border bg-surface overflow-hidden">
            <thead class="bg-slate-50">
              <tr>
                <th class="font-weight-bold text-left">Nombre del Sistema</th>
                <th class="font-weight-bold text-left">Versión</th>
                <th class="font-weight-bold text-center" width="120">
                  Acciones
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="sistemasFiltrados.length === 0">
                <td colspan="3" class="text-center py-8 text-grey">
                  No hay sistemas registrados para este procedimiento. ¡Agrega
                  uno!
                </td>
              </tr>
              <tr
                v-for="item in sistemasFiltrados"
                :key="item.id_sistema_informacion"
              >
                <td class="text-body-2 font-weight-bold text-grey-darken-3">
                  {{ item.nombre }}
                </td>
                <td class="text-caption text-grey-darken-1">
                  {{ item.version || "1.0" }}
                </td>
                <td class="text-center">
                  <v-btn
                    icon
                    size="small"
                    variant="tonal"
                    color="primary"
                    class="mr-1"
                    :disabled="soloLectura"
                    @click="openModal('sistema', item)"
                    ><v-icon size="16">mdi-pencil</v-icon></v-btn
                  >
                  <v-btn
                    icon
                    size="small"
                    variant="tonal"
                    color="error"
                    :disabled="soloLectura"
                    @click="
                      deleteResource('sistema', item.id_sistema_informacion)
                    "
                    ><v-icon size="16">mdi-link-variant-off</v-icon></v-btn
                  >
                </td>
              </tr>
            </tbody>
          </v-table>
        </v-window-item>

        <!-- PESTAÑA: EQUIPOS -->
        <v-window-item value="equipos">
          <div class="d-flex align-center justify-space-between mb-4">
            <div>
              <h3 class="text-h6 font-weight-bold text-grey-darken-3">
                Equipos, Hardware y Herramientas
              </h3>
              <p class="text-caption text-grey-darken-1">
                Maquinaria, hardware u otros recursos materiales asignados.
              </p>
            </div>
            <v-btn
              color="primary"
              prepend-icon="mdi-plus"
              class="rounded-lg font-weight-bold"
              :disabled="soloLectura"
              @click="openModal('equipo')"
            >
              Nuevo Equipo
            </v-btn>
          </div>

          <v-table class="rounded-xl border bg-surface overflow-hidden">
            <thead class="bg-slate-50">
              <tr>
                <th class="font-weight-bold text-left">Nombre del Recurso</th>
                <th class="font-weight-bold text-left">
                  Descripción / Especificaciones
                </th>
                <th class="font-weight-bold text-center" width="120">
                  Acciones
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="equiposFiltrados.length === 0">
                <td colspan="3" class="text-center py-8 text-grey">
                  No hay equipos registrados para este procedimiento. ¡Agrega
                  uno!
                </td>
              </tr>
              <tr v-for="item in equiposFiltrados" :key="item.id_equipos">
                <td class="text-body-2 font-weight-bold text-grey-darken-3">
                  {{ item.nombre }}
                </td>
                <td class="text-caption text-grey-darken-1">
                  {{ item.descripcion || "Sin descripción" }}
                </td>
                <td class="text-center">
                  <v-btn
                    icon
                    size="small"
                    variant="tonal"
                    color="primary"
                    class="mr-1"
                    :disabled="soloLectura"
                    @click="openModal('equipo', item)"
                    ><v-icon size="16">mdi-pencil</v-icon></v-btn
                  >
                  <v-btn
                    icon
                    size="small"
                    variant="tonal"
                    color="error"
                    :disabled="soloLectura"
                    @click="deleteResource('equipo', item.id_equipos)"
                    ><v-icon size="16">mdi-link-variant-off</v-icon></v-btn
                  >
                </td>
              </tr>
            </tbody>
          </v-table>
        </v-window-item>
      </v-window>
    </v-card-text>
    </v-card>

    <!-- DIALOGO COMPARTIDO DE EDICIÓN/CREACIÓN (HOMOLOGADO MOF) -->
    <v-dialog v-model="showModal" max-width="600px">
      <v-card class="rounded-xl overflow-hidden">
        <v-card-title class="text-h6 font-weight-bold d-flex align-center justify-space-between">
          <div class="d-flex align-center">
            <v-icon color="primary" class="mr-2">{{ modalIcon }}</v-icon>
            <span>{{ mode === "create" ? "AGREGAR" : "EDITAR" }} {{ modalTitle.toUpperCase() }}</span>
          </div>
          <v-btn icon="mdi-close" variant="text" size="small" density="comfortable" @click="showModal = false"></v-btn>
        </v-card-title>

        <v-card-text class="px-6 py-4">
          <v-form ref="formRef" class="mt-2">
            <!-- Campos para INDICADOR -->
            <v-row dense v-if="modalType === 'indicador'">
              <v-col cols="12">
                <v-text-field
                  v-model="formData.denominacion"
                  label="Denominación del Indicador"
                  variant="outlined"
                  density="compact"
                  required
                ></v-text-field>
              </v-col>
              <v-col cols="12">
                <v-textarea
                  v-model="formData.descripcion"
                  label="Descripción Detallada"
                  variant="outlined"
                  density="compact"
                  rows="2"
                ></v-textarea>
              </v-col>
              <v-col cols="12" md="6">
                <v-text-field
                  v-model="formData.formula"
                  label="Fórmula (ej: (A/B)*100)"
                  variant="outlined"
                  density="compact"
                ></v-text-field>
              </v-col>
              <v-col cols="12" md="6">
                <v-text-field
                  v-model="formData.unidad_medida"
                  label="Unidad de Medida (ej: %)"
                  variant="outlined"
                  density="compact"
                ></v-text-field>
              </v-col>
              <v-col cols="12" md="6">
                <v-text-field
                  v-model="formData.meta"
                  label="Valor Meta (ej: >= 90%)"
                  variant="outlined"
                  density="compact"
                ></v-text-field>
              </v-col>
              <v-col cols="12" md="6">
                <v-text-field
                  v-model="formData.frecuencia"
                  label="Frecuencia (ej: Mensual)"
                  variant="outlined"
                  density="compact"
                ></v-text-field>
              </v-col>
              <v-col cols="12">
                <v-text-field
                  v-model="formData.fuente_datos"
                  label="Fuente de Datos"
                  variant="outlined"
                  density="compact"
                ></v-text-field>
              </v-col>
              <v-col cols="12">
                <v-text-field
                  v-model="formData.metodo_verificacion"
                  label="Método de Verificación"
                  variant="outlined"
                  density="compact"
                ></v-text-field>
              </v-col>
            </v-row>

            <!-- Campos para NORMATIVA -->
            <v-row dense v-if="modalType === 'normativa'">
              <v-col cols="12">
                <v-text-field
                  v-model="formData.nombre"
                  label="Nombre de la Norma"
                  variant="outlined"
                  density="compact"
                  required
                ></v-text-field>
              </v-col>
              <v-col cols="12" md="6">
                <v-text-field
                  v-model="formData.codigo"
                  label="Código / Referencia"
                  variant="outlined"
                  density="compact"
                ></v-text-field>
              </v-col>
              <v-col cols="12" md="6">
                <v-text-field
                  v-model="formData.fecha_emision"
                  label="Fecha de Emisión"
                  type="date"
                  variant="outlined"
                  density="compact"
                ></v-text-field>
              </v-col>
              <v-col cols="12">
                <v-text-field
                  v-model="formData.url"
                  label="URL / Enlace del Documento"
                  variant="outlined"
                  density="compact"
                ></v-text-field>
              </v-col>
              <v-col cols="12">
                <v-textarea
                  v-model="formData.descripcion"
                  label="Resumen / Detalle"
                  variant="outlined"
                  density="compact"
                  rows="2"
                ></v-textarea>
              </v-col>
            </v-row>

            <!-- Campos para SISTEMA -->
            <v-row dense v-if="modalType === 'sistema'">
              <v-col cols="12">
                <v-text-field
                  v-model="formData.nombre"
                  label="Nombre del Sistema"
                  variant="outlined"
                  density="compact"
                  required
                ></v-text-field>
              </v-col>
              <v-col cols="12">
                <v-text-field
                  v-model="formData.version"
                  label="Versión"
                  variant="outlined"
                  density="compact"
                ></v-text-field>
              </v-col>
            </v-row>

            <!-- Campos para EQUIPO -->
            <v-row dense v-if="modalType === 'equipo'">
              <v-col cols="12">
                <v-text-field
                  v-model="formData.nombre"
                  label="Nombre del Equipo / Recurso"
                  variant="outlined"
                  density="compact"
                  required
                ></v-text-field>
              </v-col>
              <v-col cols="12">
                <v-textarea
                  v-model="formData.descripcion"
                  label="Descripción / Especificaciones"
                  variant="outlined"
                  density="compact"
                  rows="2"
                ></v-textarea>
              </v-col>
            </v-row>
          </v-form>
        </v-card-text>

        <v-card-actions class="px-6 pb-4">
          <v-spacer></v-spacer>
          <v-btn
            color="primary"
            variant="outlined"
            class="rounded-lg font-weight-bold text-uppercase text-caption mr-2"
            @click="showModal = false"
            >Cancelar</v-btn
          >
          <v-btn
            color="primary"
            variant="flat"
            class="rounded-lg font-weight-bold text-uppercase text-caption px-6"
            :loading="isSaving"
            @click="saveModal"
            >Guardar</v-btn
          >
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Snackbar de notificaciones rápidas -->
    <v-snackbar v-model="sb.show" :color="sb.color" timeout="3000">
      {{ sb.text }}
      <template v-slot:actions>
        <v-btn icon="mdi-close" variant="text" @click="sb.show = false"></v-btn>
      </template>
    </v-snackbar>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from "vue";
import { useMppCoreStore } from "@/stores/mpp_core";
import EstadoVersionSelector from "@/components/mpp/EstadoVersionSelector.vue";
import { safeHref } from "@/utils/mofHelpers";
import { apiErrorMessage } from "@/api/http";

const props = defineProps({
  procedimientoId: {
    type: [Number, String],
    required: true,
  },
  procesoId: {
    type: [Number, String],
    required: true,
  },
});

const emit = defineEmits(["back", "exit"]);

const mppStore = useMppCoreStore();

// UI States
const activeTab = ref("instalaciones");
const showModal = ref(false);
const isSaving = ref(false);
const sb = ref({ show: false, text: "", color: "success" });

// Modal Configuration States
const mode = ref("create"); // 'create' | 'edit'
const modalType = ref(""); // 'indicador' | 'normativa' | 'sistema' | 'equipo'
const editingId = ref(null);
const formData = ref({});

onMounted(async () => {
  try {
    // Cargar dependencias de la tienda si no están en memoria
    if (!mppStore.unidades.length) await mppStore.fetchUnidades();
    if (!mppStore.indicadores.length) await mppStore.fetchIndicadores();
    if (!mppStore.normativas.length) await mppStore.fetchNormativas();
    if (!mppStore.sistemasInformacion.length)
      await mppStore.fetchSistemasInformacion();
    if (!mppStore.equipos.length) await mppStore.fetchEquipos();

    // Recuperar datos específicos del procedimiento
    await loadProcedimientoDetails();
  } catch (err) {
    console.error(
      "Error cargando dependencias en formulario complementario:",
      err,
    );
    showNotification("Error al cargar datos previos del formulario", "error");
  }
});

import { useRouter } from "vue-router";
const router = useRouter();

const procedimientoNombre = computed(() => {
  return currentProcedimiento.value?.nombre || "Procedimiento";
});

const procedimientoVersion = computed(() => {
  return currentProcedimiento.value?.version || "1.0";
});

const procedimientoEstadoVersion = computed(
  () => currentProcedimiento.value?.estado_version || "Borrador",
);

/** Solo un Borrador admite cambios de contenido (la API responde 409 si no). */
const soloLectura = computed(() => procedimientoEstadoVersion.value !== "Borrador");

const estadoVersionColor = computed(() => {
  const st = procedimientoEstadoVersion.value;
  if (st === "Aprobado") return "success";
  if (st === "En revisión") return "info";
  if (st === "Borrador") return "warning";
  return "grey";
});

const onEstadoCambiado = (proc) => {
  showNotification(`Estado de versión actualizado a '${proc?.estado_version}'`, "success");
};

const handleSaveAndExit = () => {
  emit("exit");
  router.push("/mpp/historial-mpp");
};

const procesoNombre = computed(() => {
  const proc = mppStore.procesos.find((p) => Number(p.id_proceso) === Number(props.procesoId));
  return proc
    ? proc.nombre || proc.nombre_proceso
    : `Proceso #${props.procesoId}`;
});

const currentProcedimiento = computed(() => {
  const pId = Number(props.procedimientoId);
  return mppStore.procedimientos.find(
    (p) => Number(p.id_procedimiento) === pId,
  ) || null;
});

const loadProcedimientoDetails = async () => {
  if (!currentProcedimiento.value) {
    await mppStore.fetchProcedimientos(props.procesoId);
  }
};

// --- LOGICA DE INSTALACIONES (UNIDADES) ---
const selectedInstallationIds = computed({
  get() {
    if (!currentProcedimiento.value || !currentProcedimiento.value.instalaciones) return [];
    return currentProcedimiento.value.instalaciones.map((u) => Number(u.id_unidad || u.id));
  },
  async set(newIds) {
    const pId = Number(props.procedimientoId);
    try {
      console.log(`📡 [Form-Comp] Sincronizando instalaciones para procedimiento ${pId}:`, newIds);
      await mppStore.updateProcedimiento(pId, { id_instalaciones: newIds.map(Number) });
      showNotification("Instalaciones sincronizadas con éxito", "success");
    } catch (err) {
      console.error("Error actualizando instalaciones:", err);
      showNotification(apiErrorMessage(err, "Error al asociar la instalación con el procedimiento"), "error");
    }
  }
});

// --- FILTROS PARA LAS TABLAS DE RECURSOS ---
const indicadoresFiltrados = computed(() => {
  const pId = Number(props.procedimientoId);
  return mppStore.indicadores.filter(
    (item) =>
      Array.isArray(item.procedimientos) &&
      item.procedimientos.some((p) => Number(p.id_procedimiento) === pId),
  );
});

const normativasFiltradas = computed(() => {
  const pId = Number(props.procedimientoId);
  return mppStore.normativas.filter(
    (item) =>
      Array.isArray(item.procedimientos) &&
      item.procedimientos.some((p) => Number(p.id_procedimiento) === pId),
  );
});

const sistemasFiltrados = computed(() => {
  const pId = Number(props.procedimientoId);
  return mppStore.sistemasInformacion.filter(
    (item) =>
      Array.isArray(item.procedimientos) &&
      item.procedimientos.some((p) => Number(p.id_procedimiento) === pId),
  );
});

const equiposFiltrados = computed(() => {
  const pId = Number(props.procedimientoId);
  return mppStore.equipos.filter(
    (item) =>
      Array.isArray(item.procedimientos) &&
      item.procedimientos.some((p) => Number(p.id_procedimiento) === pId),
  );
});

// --- DIALOG CONFIGURATIONS ---
const modalTitle = computed(() => {
  switch (modalType.value) {
    case "indicador":
      return "Indicador (KPI)";
    case "normativa":
      return "Marco Normativo";
    case "sistema":
      return "Sistema de Información";
    case "equipo":
      return "Equipo";
    default:
      return "Recurso";
  }
});

const modalIcon = computed(() => {
  switch (modalType.value) {
    case "indicador":
      return "mdi-chart-line";
    case "normativa":
      return "mdi-gavel";
    case "sistema":
      return "mdi-laptop-account";
    case "equipo":
      return "mdi-toolbox-outline";
    default:
      return "mdi-plus-box";
  }
});

const openModal = (type, item = null) => {
  modalType.value = type;
  if (item) {
    mode.value = "edit";
    editingId.value =
      item.id_indicador ||
      item.id_normativa ||
      item.id_sistema_informacion ||
      item.id_equipos;
    formData.value = { ...item };
    if (type === "normativa" && item.fecha_emision) {
      // Formatear fecha a YYYY-MM-DD para el input nativo
      formData.value.fecha_emision = new Date(item.fecha_emision)
        .toISOString()
        .substring(0, 10);
    }
  } else {
    mode.value = "create";
    editingId.value = null;
    formData.value = {};
  }
  showModal.value = true;
};

// --- GUARDAR MODALES ---
/**
 * Normativas, indicadores, sistemas y equipos son catálogos compartidos entre
 * procedimientos. La API reemplaza la lista `id_procedimientos` completa, así
 * que al editar hay que conservar los vínculos con los demás procedimientos.
 */
/**
 * Campos que acepta la API por tipo (sus DTO). Al editar, el formulario parte
 * del registro completo (con creado_en, modificado_por, ids...), y la API
 * responde 400 a cualquier campo que no esté en el DTO.
 */
const CAMPOS_EDITABLES = {
  indicador: [
    "denominacion", "descripcion", "formula", "frecuencia", "fuente_datos",
    "meta", "metodo_verificacion", "unidad_medida",
  ],
  normativa: ["codigo", "nombre", "descripcion", "fecha_emision", "url"],
  sistema: ["nombre", "version"],
  equipo: ["nombre", "descripcion"],
};

const payloadDe = (type, data) =>
  Object.fromEntries(
    (CAMPOS_EDITABLES[type] || [])
      .filter((k) => data[k] !== undefined)
      .map((k) => [k, data[k]]),
  );

const idsProcedimientosDe = (item) =>
  (item?.procedimientos || []).map((p) => Number(p.id_procedimiento)).filter(Boolean);

const catalogoDe = (type) =>
  ({
    indicador: mppStore.indicadores,
    normativa: mppStore.normativas,
    sistema: mppStore.sistemasInformacion,
    equipo: mppStore.equipos,
  })[type] || [];

const idDe = (item) =>
  item.id_indicador || item.id_normativa || item.id_sistema_informacion || item.id_equipos;

const saveModal = async () => {
  isSaving.value = true;
  const pId = Number(props.procedimientoId);
  try {
    const payload = payloadDe(modalType.value, formData.value);
    if (mode.value === "create") {
      payload.id_procedimientos = [pId];
    } else {
      const actual = catalogoDe(modalType.value).find((i) => idDe(i) === editingId.value);
      payload.id_procedimientos = Array.from(new Set([...idsProcedimientosDe(actual), pId]));
    }

    if (mode.value === "create") {
      if (modalType.value === "indicador") {
        await mppStore.saveIndicador(payload);
        await mppStore.fetchIndicadores();
      } else if (modalType.value === "normativa") {
        await mppStore.saveNormativa(payload);
        await mppStore.fetchNormativas();
      } else if (modalType.value === "sistema") {
        await mppStore.saveSistemaInformacion(payload);
        await mppStore.fetchSistemasInformacion();
      } else if (modalType.value === "equipo") {
        await mppStore.saveEquipo(payload);
        await mppStore.fetchEquipos();
      }
      showNotification(`${modalTitle.value} agregado exitosamente`, "success");
    } else {
      const id = editingId.value;
      if (modalType.value === "indicador") {
        await mppStore.updateIndicador(id, payload);
        await mppStore.fetchIndicadores();
      } else if (modalType.value === "normativa") {
        await mppStore.updateNormativa(id, payload);
        await mppStore.fetchNormativas();
      } else if (modalType.value === "sistema") {
        await mppStore.updateSistemaInformacion(id, payload);
        await mppStore.fetchSistemasInformacion();
      } else if (modalType.value === "equipo") {
        await mppStore.updateEquipo(id, payload);
        await mppStore.fetchEquipos();
      }
      showNotification(
        `${modalTitle.value} actualizado exitosamente`,
        "success",
      );
    }
    showModal.value = false;
  } catch (err) {
    console.error("Error al guardar recurso:", err);
    showNotification(apiErrorMessage(err, "Error al intentar guardar el recurso"), "error");
  } finally {
    isSaving.value = false;
  }
};

// --- QUITAR RECURSOS ---
/**
 * Quita el vínculo del recurso con este procedimiento. No se borra el
 * registro: es un catálogo que pueden usar otros procedimientos.
 */
const deleteResource = async (type, id) => {
  if (!confirm("¿Quitar este recurso del procedimiento? Seguirá disponible para otros procedimientos.")) return;
  const pId = Number(props.procedimientoId);
  const item = catalogoDe(type).find((i) => idDe(i) === id);
  const restantes = idsProcedimientosDe(item).filter((x) => x !== pId);
  try {
    if (type === "indicador") {
      await mppStore.updateIndicador(id, { id_procedimientos: restantes });
      await mppStore.fetchIndicadores();
    } else if (type === "normativa") {
      await mppStore.updateNormativa(id, { id_procedimientos: restantes });
      await mppStore.fetchNormativas();
    } else if (type === "sistema") {
      await mppStore.updateSistemaInformacion(id, { id_procedimientos: restantes });
      await mppStore.fetchSistemasInformacion();
    } else if (type === "equipo") {
      await mppStore.updateEquipo(id, { id_procedimientos: restantes });
      await mppStore.fetchEquipos();
    }
    showNotification("Recurso quitado del procedimiento", "success");
  } catch (err) {
    console.error("Error al quitar recurso:", err);
    showNotification(apiErrorMessage(err, "Error al quitar el recurso"), "error");
  }
};

const showNotification = (text, color = "success") => {
  sb.value = { show: true, text, color };
};
</script>

<style scoped>
.transition-all {
  transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
}
.hover-elevation:hover {
  transform: translateY(-2px);
  box-shadow: 0 8px 16px rgba(0, 0, 0, 0.06) !important;
}
.font-mono {
  font-family: monospace;
}
.border-bottom {
  border-bottom: 1px solid #e0e0e0;
}
.cursor-pointer {
  cursor: pointer;
}
</style>
