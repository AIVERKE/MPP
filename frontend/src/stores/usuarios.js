import { defineStore } from "pinia";
import { ref } from "vue";
import http from "@/api/http";
import { API_URL } from "@/config/env";

const BASE_URL = `${API_URL}/seguridad`;
const ORG_URL = `${API_URL}/estructura-organizacional`;

export const useUsuariosStore = defineStore("usuarios", () => {
  const usuarios = ref([]);
  const roles = ref([]);
  const unidades = ref([]);
  const loading = ref(false);
  const error = ref(null);

  async function fetchUsuarios(incluirInactivos = false) {
    loading.value = true;
    error.value = null;
    try {
      const response = await http.get(`${BASE_URL}/usuarios`, {
        params: incluirInactivos ? { incluirInactivos: true } : undefined,
      });
      usuarios.value = response.data || [];
      return usuarios.value;
    } catch (err) {
      error.value =
        err.response?.data?.message || "Error al cargar usuarios";
      throw err;
    } finally {
      loading.value = false;
    }
  }

  async function fetchRoles() {
    try {
      const response = await http.get(`${BASE_URL}/roles`);
      roles.value = response.data || [];
      return roles.value;
    } catch (err) {
      error.value = err.response?.data?.message || "Error al cargar roles";
      throw err;
    }
  }

  async function fetchUnidades() {
    try {
      const response = await http.get(`${ORG_URL}/unidades`);
      unidades.value = response.data?.data || response.data || [];
      return unidades.value;
    } catch (err) {
      error.value =
        err.response?.data?.message || "Error al cargar unidades";
      throw err;
    }
  }

  async function createUsuario(payload) {
    const response = await http.post(`${BASE_URL}/usuarios`, payload);
    await fetchUsuarios();
    return response.data;
  }

  async function updateUsuario(id, payload) {
    const response = await http.put(`${BASE_URL}/usuarios/${id}`, payload);
    await fetchUsuarios();
    return response.data;
  }

  async function deleteUsuario(id) {
    const response = await http.delete(`${BASE_URL}/usuarios/${id}`);
    await fetchUsuarios();
    return response.data;
  }

  async function updateEstado(id, activo) {
    const response = await http.patch(
      `${BASE_URL}/usuarios/${id}/estado`,
      { activo },
    );
    await fetchUsuarios();
    return response.data;
  }

  async function updateRoles(id, rolesIds) {
    const response = await http.put(
      `${BASE_URL}/usuarios/${id}/roles`,
      { roles: rolesIds },
    );
    await fetchUsuarios();
    return response.data;
  }

  async function updateAlcances(id, alcances) {
    const response = await http.put(
      `${BASE_URL}/usuarios/${id}/alcances`,
      { alcances },
    );
    await fetchUsuarios();
    return response.data;
  }

  return {
    usuarios,
    roles,
    unidades,
    loading,
    error,
    fetchUsuarios,
    fetchRoles,
    fetchUnidades,
    createUsuario,
    updateUsuario,
    deleteUsuario,
    updateEstado,
    updateRoles,
    updateAlcances,
  };
});
