<script setup>
import { estadoInfo } from "./estados";

defineProps({
  items: { type: Array, default: () => [] },
  total: { type: Number, default: 0 },
  loading: { type: Boolean, default: false },
  canCreate: { type: Boolean, default: false },
  formatFecha: { type: Function, required: true },
});

defineEmits(["open", "ver-historial"]);
</script>

<template>
  <section class="dash-card overflow-hidden">
    <header class="recent__header">
      <div class="d-flex align-center ga-2">
        <v-icon color="primary" size="20">mdi-clock-outline</v-icon>
        <h2 class="dash-card__title">Últimos procedimientos modificados</h2>
      </div>
      <span class="recent__total">{{ total }} en total</span>
    </header>

    <div v-if="loading" class="pa-3">
      <v-skeleton-loader v-for="n in 4" :key="n" type="list-item-avatar-two-line" />
    </div>

    <ul v-else-if="items.length" class="recent__list">
      <li
        v-for="p in items"
        :key="p.id_procedimiento"
        class="recent__item"
        tabindex="0"
        @click="$emit('open', p)"
        @keyup.enter="$emit('open', p)"
      >
        <div class="d-flex align-start ga-3 recent__main">
          <div
            class="recent__avatar"
            :style="{ backgroundColor: estadoInfo(p.estado_version).soft, color: estadoInfo(p.estado_version).color }"
          >
            <v-icon size="16">{{ estadoInfo(p.estado_version).icon }}</v-icon>
          </div>
          <div class="min-w-0">
            <h3 class="recent__name">{{ p.nombre }}</h3>
            <p class="recent__meta">
              <span class="recent__code">{{ p.codigo || "S/C" }}</span>
              <span v-if="p.proceso?.nombre"> · {{ p.proceso.nombre }}</span>
              · v{{ p.version || "—" }} · {{ formatFecha(p) }}
            </p>
          </div>
        </div>
        <span
          class="recent__chip"
          :style="{
            backgroundColor: estadoInfo(p.estado_version).soft,
            color: estadoInfo(p.estado_version).color,
            borderColor: estadoInfo(p.estado_version).border,
          }"
        >
          {{ p.estado_version }}
        </span>
      </li>
    </ul>

    <div v-else class="recent__empty">
      <v-icon size="56" color="#CBD5E1">mdi-file-document-outline</v-icon>
      <p class="mt-3 mb-4 font-weight-bold">Aún no hay procedimientos registrados</p>
      <v-btn v-if="canCreate" color="primary" variant="tonal" to="/mpp/gestion-mpp">
        Crear el primero
      </v-btn>
    </div>

    <footer class="recent__footer">
      <button type="button" class="recent__link" @click="$emit('ver-historial')">
        Ver historial completo
        <v-icon size="16" class="ml-1">mdi-arrow-right</v-icon>
      </button>
    </footer>
  </section>
</template>

<style scoped>
.recent__header {
  padding: 20px 24px;
  border-bottom: 1px solid rgba(var(--v-border-color), 0.08);
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}
.recent__total {
  padding: 4px 12px;
  border-radius: 9999px;
  font-size: 12px;
  font-weight: 500;
  color: #475569;
  background: #f1f5f9;
  border: 1px solid #e2e8f0;
}
.recent__list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.recent__item {
  padding: 16px 24px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  cursor: pointer;
  transition: background-color 0.15s ease;
}
.recent__item + .recent__item {
  border-top: 1px solid rgba(var(--v-border-color), 0.08);
}
.recent__item:hover,
.recent__item:focus-visible {
  background: rgba(var(--v-theme-on-surface), 0.03);
  outline: none;
}
.recent__main {
  min-width: 0;
}
.min-w-0 {
  min-width: 0;
}
.recent__avatar {
  width: 32px;
  height: 32px;
  border-radius: 9999px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  margin-top: 2px;
}
.recent__name {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.35;
}
.recent__meta {
  margin: 2px 0 0;
  font-size: 12px;
  color: #64748b;
}
.recent__code {
  font-weight: 600;
  color: rgb(var(--v-theme-primary));
}
.recent__chip {
  flex-shrink: 0;
  padding: 4px 10px;
  border-radius: 6px;
  border: 1px solid;
  font-size: 12px;
  font-weight: 600;
}
.recent__empty {
  padding: 48px 16px;
  text-align: center;
  color: #94a3b8;
}
.recent__footer {
  padding: 16px;
  text-align: center;
  border-top: 1px solid rgba(var(--v-border-color), 0.08);
  background: rgba(var(--v-theme-on-surface), 0.015);
}
.recent__link {
  display: inline-flex;
  align-items: center;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: rgb(var(--v-theme-primary));
}
.recent__link:hover {
  opacity: 0.8;
}

@media (max-width: 599px) {
  .recent__header,
  .recent__item {
    padding-left: 16px;
    padding-right: 16px;
  }
  .recent__chip {
    display: none;
  }
}
</style>
