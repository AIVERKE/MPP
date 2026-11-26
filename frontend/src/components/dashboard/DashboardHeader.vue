<script setup>
defineProps({
  title: { type: String, required: true },
  crumb: { type: String, default: "Vista General" },
  canCreate: { type: Boolean, default: false },
});
</script>

<template>
  <div class="mb-6">
    <nav aria-label="Breadcrumb" class="dash-crumbs d-flex align-center mb-2">
      <v-icon size="14" color="primary" class="mr-1">mdi-home-outline</v-icon>
      <router-link to="/" class="dash-crumbs__link">Inicio</router-link>
      <span class="mx-1">›</span>
      <span class="text-primary font-weight-bold">{{ crumb }}</span>
    </nav>

    <div class="d-flex flex-column flex-sm-row align-sm-center justify-space-between ga-4">
      <h1 class="dash-title">{{ title }}</h1>
      <div class="d-flex align-center ga-3">
        <slot name="actions" />
        <v-btn
          v-if="canCreate"
          color="primary"
          variant="flat"
          class="dash-btn"
          prepend-icon="mdi-plus"
          to="/mpp/gestion-mpp"
        >
          Nuevo Procedimiento
        </v-btn>
      </div>
    </div>
  </div>
</template>

<style scoped>
.dash-crumbs {
  font-size: 12px;
  font-weight: 500;
  color: #64748b;
}
.dash-crumbs__link {
  color: inherit;
  text-decoration: none;
}
.dash-crumbs__link:hover {
  color: rgb(var(--v-theme-primary));
}
.dash-title {
  font-size: clamp(1.5rem, 2.5vw, 1.875rem);
  font-weight: 800;
  letter-spacing: -0.02em;
  line-height: 1.2;
}
.dash-btn {
  border-radius: 12px;
  font-size: 12px;
  font-weight: 600;
  text-transform: none;
  letter-spacing: 0;
}
</style>
