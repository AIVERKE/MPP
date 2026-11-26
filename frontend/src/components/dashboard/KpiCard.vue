<script setup>
defineProps({
  title: { type: String, required: true },
  value: { type: [Number, String], default: 0 },
  icon: { type: String, required: true },
  color: { type: String, required: true },
  badge: { type: String, default: "" },
  loading: { type: Boolean, default: false },
});
</script>

<template>
  <article class="dash-card kpi-card h-100 d-flex flex-column justify-space-between">
    <div class="d-flex align-start justify-space-between mb-4">
      <div class="kpi-card__icon" :style="{ backgroundColor: color, boxShadow: `0 4px 12px ${color}40` }">
        <v-icon color="white" size="24">{{ icon }}</v-icon>
      </div>
      <span v-if="badge" class="kpi-card__badge">{{ badge }}</span>
    </div>
    <div>
      <v-skeleton-loader v-if="loading" type="heading" class="kpi-card__skeleton" />
      <div v-else class="kpi-card__value">{{ value }}</div>
      <p class="kpi-card__title">{{ title }}</p>
    </div>
  </article>
</template>

<style scoped>
.kpi-card {
  padding: 20px;
  transition: box-shadow 0.2s ease;
}
.kpi-card:hover {
  box-shadow: 0 10px 24px -6px rgba(16, 24, 40, 0.1);
}
.kpi-card__icon {
  width: 48px;
  height: 48px;
  border-radius: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.kpi-card__badge {
  padding: 2px 10px;
  border-radius: 9999px;
  font-size: 11px;
  font-weight: 600;
  color: #4f46e5;
  background: #eef2ff;
  border: 1px solid #e0e7ff;
}
.kpi-card__value {
  font-size: 1.875rem;
  font-weight: 800;
  letter-spacing: -0.02em;
  line-height: 1;
  margin-bottom: 4px;
}
.kpi-card__skeleton {
  background: transparent;
  margin-left: -16px;
}
.kpi-card__title {
  margin: 0;
  font-size: 12px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: #64748b;
}
</style>
