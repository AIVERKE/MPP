<script setup>
defineProps({
  items: { type: Array, default: () => [] },
});
</script>

<template>
  <section class="dash-card pa-6">
    <h2 class="dash-card__title mb-4">Acceso Rápido</h2>
    <div class="quick__grid">
      <router-link
        v-for="item in items"
        :key="item.to"
        :to="item.to"
        class="quick__item"
        :style="{ '--quick-color': item.color, '--quick-soft': item.soft, '--quick-border': item.border }"
      >
        <v-icon size="20" class="quick__icon">{{ item.icon }}</v-icon>
        <span>{{ item.label }}</span>
      </router-link>
    </div>
  </section>
</template>

<style scoped>
.quick__grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
  gap: 14px;
}
.quick__item {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 16px 12px;
  border-radius: 12px;
  border: 1px solid var(--quick-border);
  background: var(--quick-soft);
  color: var(--quick-color);
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  text-decoration: none;
  transition: filter 0.15s ease;
}
.quick__item:hover {
  filter: brightness(0.96);
}
.quick__icon {
  transition: transform 0.15s ease;
}
.quick__item:hover .quick__icon {
  transform: scale(1.08);
}
</style>
