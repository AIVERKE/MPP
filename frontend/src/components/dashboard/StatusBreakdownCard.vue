<script setup>
defineProps({
  items: { type: Array, default: () => [] },
  total: { type: Number, default: 0 },
  loading: { type: Boolean, default: false },
});
</script>

<template>
  <section class="dash-card pa-6">
    <div class="d-flex align-center ga-2 mb-6">
      <v-icon color="primary" size="20">mdi-chart-donut</v-icon>
      <h2 class="dash-card__title">Procedimientos por estado</h2>
    </div>

    <v-skeleton-loader v-if="loading" type="list-item@4" />

    <div v-else-if="!total" class="status__empty">
      <v-icon size="40" color="#CBD5E1">mdi-chart-box-outline</v-icon>
      <p class="mt-2 mb-0">Sin procedimientos para mostrar</p>
    </div>

    <div v-else class="d-flex flex-column ga-4">
      <div v-for="e in items" :key="e.estado">
        <div class="status__row">
          <span class="d-flex align-center">
            <v-icon size="14" class="mr-2" :color="e.color">{{ e.icon }}</v-icon>
            {{ e.estado }}
          </span>
          <span class="font-weight-bold">
            {{ e.count }}
            <span class="status__percent">({{ e.percent }}%)</span>
          </span>
        </div>
        <div class="status__track">
          <div class="status__bar" :style="{ width: `${e.percent}%`, backgroundColor: e.color }" />
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.status__row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 12px;
  font-weight: 500;
  margin-bottom: 6px;
}
.status__percent {
  font-weight: 400;
  font-size: 11px;
  color: #64748b;
}
.status__track {
  width: 100%;
  height: 8px;
  border-radius: 9999px;
  overflow: hidden;
  background: rgba(var(--v-theme-on-surface), 0.06);
}
.status__bar {
  height: 100%;
  border-radius: 9999px;
  transition: width 0.5s ease;
}
.status__empty {
  padding: 24px 0;
  text-align: center;
  font-size: 12px;
  color: #94a3b8;
}
</style>
