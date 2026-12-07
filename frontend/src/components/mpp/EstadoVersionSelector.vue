<script setup>
import { ref, computed } from "vue";
import { useMppCoreStore } from "@/stores/mpp_core";
import { estadoInfo } from "@/components/dashboard/estados";
import { apiErrorMessage } from "@/api/http";

/**
 * Estado de versión de un procedimiento y sus transiciones.
 * Solo ofrece las que la API permite al usuario (GET .../transiciones) y
 * cambia el estado con PATCH .../estado; el contenido nunca viaja aquí.
 */
const props = defineProps({
  procedimientoId: { type: [Number, String], required: true },
  estado: { type: String, default: "Borrador" },
  disabled: { type: Boolean, default: false },
  /**
   * Se llama antes de pedir el cambio (p. ej. para guardar lo pendiente:
   * fuera de Borrador la API ya no acepta cambios). Si devuelve false, no
   * se cambia el estado.
   */
  beforeChange: { type: Function, default: null },
});
const emit = defineEmits(["changed", "error"]);

const mppStore = useMppCoreStore();

const menu = ref(false);
const loading = ref(false);
const disponibles = ref([]);
const loadError = ref("");

const dialog = ref(false);
const destino = ref(null);
const motivo = ref("");
const saving = ref(false);

const info = computed(() => estadoInfo(props.estado));

const ACCIONES = {
  "Borrador>En revisión": { label: "Enviar a revisión", icon: "mdi-send-outline" },
  "En revisión>Borrador": { label: "Devolver a borrador con observaciones", icon: "mdi-undo-variant" },
  "En revisión>Aprobado": { label: "Aprobar", icon: "mdi-check-decagram-outline" },
};
const accion = (a) =>
  ACCIONES[`${props.estado}>${a}`] || { label: `Cambiar a ${a}`, icon: estadoInfo(a).icon };

/** Devolver a Borrador sin explicar por qué no le sirve al elaborador. */
const motivoObligatorio = computed(
  () => props.estado === "En revisión" && destino.value === "Borrador",
);

const cargarTransiciones = async () => {
  loading.value = true;
  loadError.value = "";
  try {
    const res = await mppStore.fetchTransiciones(props.procedimientoId);
    disponibles.value = res?.disponibles || [];
  } catch (err) {
    disponibles.value = [];
    loadError.value = apiErrorMessage(err, "No se pudieron cargar las transiciones");
  } finally {
    loading.value = false;
  }
};

const onMenu = (open) => {
  menu.value = open;
  if (open) cargarTransiciones();
};

const elegir = (estado) => {
  destino.value = estado;
  motivo.value = "";
  menu.value = false;
  dialog.value = true;
};

const confirmar = async () => {
  if (motivoObligatorio.value && !motivo.value.trim()) return;
  saving.value = true;
  try {
    if (props.beforeChange && (await props.beforeChange()) === false) {
      emit("error", "Hay cambios sin guardar. Revise las filas marcadas en rojo antes de cambiar el estado.");
      return;
    }
    const actualizado = await mppStore.cambiarEstadoProcedimiento(
      props.procedimientoId,
      destino.value,
      motivo.value,
    );
    dialog.value = false;
    emit("changed", actualizado);
  } catch (err) {
    emit("error", apiErrorMessage(err, "No se pudo cambiar el estado"));
  } finally {
    saving.value = false;
  }
};
</script>

<template>
  <v-menu :model-value="menu" :disabled="disabled" location="bottom end" @update:model-value="onMenu">
    <template #activator="{ props: act }">
      <v-btn
        v-bind="act"
        variant="tonal"
        size="small"
        class="rounded-lg font-weight-bold text-none"
        :style="{ color: info.color, backgroundColor: info.soft }"
        :prepend-icon="info.icon"
        :append-icon="disabled ? undefined : 'mdi-chevron-down'"
        :aria-label="`Estado: ${estado}. Cambiar estado`"
      >
        {{ estado }}
      </v-btn>
    </template>
    <v-list density="compact" min-width="260">
      <v-list-subheader>Cambiar estado</v-list-subheader>
      <v-list-item v-if="loading">
        <v-progress-linear indeterminate color="primary" />
      </v-list-item>
      <v-list-item v-else-if="loadError" class="text-error">{{ loadError }}</v-list-item>
      <v-list-item v-else-if="!disponibles.length" class="text-medium-emphasis">
        No tiene transiciones disponibles en este estado.
      </v-list-item>
      <v-list-item
        v-for="a in disponibles"
        v-else
        :key="a"
        :prepend-icon="accion(a).icon"
        :title="accion(a).label"
        :subtitle="`Pasa a: ${a}`"
        @click="elegir(a)"
      />
    </v-list>
  </v-menu>

  <v-dialog v-model="dialog" max-width="480" :persistent="saving">
    <v-card class="rounded-xl">
      <v-card-title class="text-subtitle-1 font-weight-bold">
        {{ destino ? accion(destino).label : "" }}
      </v-card-title>
      <v-card-text>
        <p class="mb-3 text-body-2">
          El procedimiento pasará de <strong>{{ estado }}</strong> a <strong>{{ destino }}</strong>.
          <template v-if="destino === 'Aprobado'">
            Una vez aprobado, su contenido queda congelado: los cambios se harán en una nueva versión.
          </template>
          <template v-else-if="destino === 'En revisión'">
            Mientras esté en revisión no se podrá editar.
          </template>
        </p>
        <v-textarea
          v-model="motivo"
          :label="motivoObligatorio ? 'Observaciones (obligatorio)' : 'Motivo (opcional)'"
          variant="outlined"
          rows="3"
          auto-grow
          hide-details="auto"
          :rules="motivoObligatorio ? [(v) => !!v?.trim() || 'Indique las observaciones'] : []"
        />
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" :disabled="saving" @click="dialog = false">Cancelar</v-btn>
        <v-btn
          color="primary"
          variant="flat"
          :loading="saving"
          :disabled="motivoObligatorio && !motivo.trim()"
          @click="confirmar"
        >
          Confirmar
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
