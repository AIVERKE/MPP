<script setup>
/**
 * Celda de la matriz con una lista ordenada de ítems de texto (requisitos,
 * documentos de salida). Cada acción emite un array nuevo: el autoguardado y
 * el historial deshacer/rehacer comparan su texto. Los ítems conservan su
 * `key` (y su `id` del servidor) al editarse.
 */
import { nextTick, ref } from "vue";
import { nuevoItemLista } from "@/utils/matrizRow";

const props = defineProps({
  modelValue: { type: Array, default: () => [] },
  readonly: { type: Boolean, default: false },
  placeholder: { type: String, default: "..." },
  addLabel: { type: String, default: "Agregar" },
  ariaLabel: { type: String, default: "" },
});

const emit = defineEmits(["update:modelValue"]);

const contenedor = ref(null);

const resize = (el) => {
  el.style.height = "auto";
  el.style.height = Math.max(el.scrollHeight, 24) + "px";
};

const enfocar = (key) => {
  nextTick(() => {
    const el = contenedor.value?.querySelector(`[data-item-key="${key}"]`);
    if (el) {
      resize(el);
      el.focus();
    }
  });
};

const actualizar = (index, descripcion) => {
  emit(
    "update:modelValue",
    props.modelValue.map((item, i) =>
      i === index ? { ...item, descripcion } : item,
    ),
  );
};

const onInput = (event, index) => {
  resize(event.target);
  actualizar(index, event.target.value);
};

const agregar = (index = props.modelValue.length) => {
  if (props.readonly) return;
  const item = nuevoItemLista();
  const lista = [...props.modelValue];
  lista.splice(index, 0, item);
  emit("update:modelValue", lista);
  enfocar(item.key);
};

const quitar = (index) => {
  if (props.readonly) return;
  emit(
    "update:modelValue",
    props.modelValue.filter((_, i) => i !== index),
  );
};

const mover = (index, delta) => {
  if (props.readonly) return;
  const destino = index + delta;
  if (destino < 0 || destino >= props.modelValue.length) return;
  const lista = [...props.modelValue];
  [lista[index], lista[destino]] = [lista[destino], lista[index]];
  emit("update:modelValue", lista);
  enfocar(lista[destino].key);
};

/** Enter: nuevo ítem debajo. Retroceso en uno vacío: lo quita. */
const onKeydown = (event, index) => {
  if (props.readonly) return;
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    agregar(index + 1);
  } else if (
    event.key === "Backspace" &&
    !props.modelValue[index]?.descripcion
  ) {
    event.preventDefault();
    const anterior = props.modelValue[index - 1] ?? props.modelValue[index + 1];
    quitar(index);
    if (anterior) enfocar(anterior.key);
  }
};

defineExpose({ agregar, quitar, mover });
</script>

<template>
  <div
    ref="contenedor"
    class="lista-celda"
  >
    <ul
      v-if="modelValue.length"
      class="lista-celda__items"
    >
      <li
        v-for="(item, i) in modelValue"
        :key="item.key"
        class="lista-celda__item"
      >
        <span class="lista-celda__bullet">•</span>
        <textarea
          :value="item.descripcion"
          :readonly="readonly"
          :data-item-key="item.key"
          :placeholder="placeholder"
          :aria-label="ariaLabel || placeholder"
          rows="1"
          class="cell-textarea lista-celda-textarea"
          @input="onInput($event, i)"
          @keydown="onKeydown($event, i)"
        />
        <div
          v-if="!readonly"
          class="lista-celda__actions"
        >
          <button
            type="button"
            class="lista-celda__btn"
            title="Subir"
            :disabled="i === 0"
            @click="mover(i, -1)"
          >
            <v-icon size="12">
              mdi-chevron-up
            </v-icon>
          </button>
          <button
            type="button"
            class="lista-celda__btn"
            title="Bajar"
            :disabled="i === modelValue.length - 1"
            @click="mover(i, 1)"
          >
            <v-icon size="12">
              mdi-chevron-down
            </v-icon>
          </button>
          <button
            type="button"
            class="lista-celda__btn lista-celda__btn--danger"
            title="Quitar"
            @click="quitar(i)"
          >
            <v-icon size="12">
              mdi-close
            </v-icon>
          </button>
        </div>
      </li>
    </ul>
    <span
      v-else-if="readonly"
      class="lista-celda__empty"
    >—</span>
    <button
      v-if="!readonly"
      type="button"
      class="lista-celda__add"
      @click="agregar()"
    >
      <v-icon size="12">
        mdi-plus
      </v-icon> {{ addLabel }}
    </button>
  </div>
</template>

<style scoped>
.lista-celda {
  min-width: 160px;
}
.lista-celda__items {
  list-style: none;
  margin: 0;
  padding: 2px 0 0;
}
.lista-celda__item {
  display: flex;
  align-items: flex-start;
  gap: 2px;
  border-bottom: 1px dashed #e2e8f0;
}
.lista-celda__bullet {
  font-size: 0.75rem;
  line-height: 24px;
  padding-left: 4px;
  color: var(--mof-turquesa);
}
.lista-celda-textarea {
  min-width: 80px;
  width: 100%;
  min-height: 24px;
  padding: 4px;
  border: none;
  outline: none;
  resize: none;
  font-family: inherit;
  font-size: 0.75rem;
  line-height: 1.35;
  display: block;
  background: transparent;
  overflow: hidden;
  box-sizing: border-box;
  margin: 0;
  color: var(--mof-text-main);
}
.lista-celda-textarea:focus {
  background: #fff;
  box-shadow: inset 0 0 0 1.5px var(--mof-turquesa);
}
.lista-celda__actions {
  display: flex;
  flex-direction: column;
  opacity: 0;
  transition: opacity 0.15s;
}
.lista-celda__item:hover .lista-celda__actions,
.lista-celda__item:focus-within .lista-celda__actions {
  opacity: 1;
}
.lista-celda__btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 12px;
  border: none;
  background: transparent;
  color: #64748b;
  cursor: pointer;
}
.lista-celda__btn:disabled {
  opacity: 0.3;
  cursor: default;
}
.lista-celda__btn:not(:disabled):hover {
  color: var(--mof-turquesa);
}
.lista-celda__btn--danger:hover {
  color: #dc2626 !important;
}
.lista-celda__add {
  display: flex;
  align-items: center;
  gap: 2px;
  width: 100%;
  padding: 3px 8px;
  border: none;
  background: transparent;
  font-size: 0.68rem;
  color: #64748b;
  cursor: pointer;
}
.lista-celda__add:hover {
  color: var(--mof-turquesa);
  background: #f1f5f9;
}
.lista-celda__empty {
  display: block;
  padding: 6px 8px;
  font-size: 0.75rem;
  color: #94a3b8;
}
</style>
