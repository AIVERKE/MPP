import { defineStore } from "pinia";
import { ref } from "vue";
import http, { apiErrorMessage } from "@/api/http";
import { API_URL } from "@/config/env";
import { LIST_FIELDS, nuevoItemLista } from "@/utils/matrizRow";

export const useMppCoreStore = defineStore("mpp_core", () => {
    const unidades = ref([]);
    const cargos = ref([]);
    const procesos = ref([]);
    /** Procedimientos del proceso seleccionado (o todos si no hay proceso). */
    const procedimientos = ref([]);
    /** Todos los procedimientos visibles para el usuario. */
    const allProcedimientos = ref([]);
    const cargoProcesos = ref([]);
    const acciones = ref([]);
    const figuras = ref([]); 
    const pasos = ref([]); 
    const operaciones = ref([]); 
    
    const riesgos = ref([]);
    const controles = ref([]);
    const requisitos = ref([]);
    const normativas = ref([]);
    const indicadores = ref([]);
    const equipos = ref([]);
    const instalaciones = ref([]);
    const sistemasInformacion = ref([]);
    const documentosReferencia = ref([]);

    // --- REGISTRO DE ESQUEMAS ---
    const schemas = ref({
        proceso: {
            title: "Proceso",
            icon: "mdi-hexagon-multiple",
            fields: [
                { key: "nombre", label: "Nombre del Proceso", type: "text", required: true, cols: 8 },
                { key: "codigo", label: "Código Único", type: "text", cols: 4 },
                { key: "descripcion", label: "Descripción Detallada", type: "textarea", cols: 12 }
            ],
            endpoints: { save: "procesos", update: "procesos", fetch: "procesos" }
        },
        procedimiento: {
            title: "Procedimiento",
            icon: "mdi-file-edit",
            fields: [
                { key: "nombre", label: "Nombre del Procedimiento", type: "text", required: true, cols: 8 },
                { key: "codigo", label: "Código Único", type: "text", cols: 4 },
                { key: "id_proceso", label: "Proceso Padre", type: "hidden" },
                { key: "objetivos", label: "Objetivos", type: "textarea", cols: 6 },
                { key: "alcance", label: "Alcance", type: "textarea", cols: 6 },
                { key: "periodicidad", label: "Periodicidad", type: "text", cols: 6 },
                // El estado solo cambia con las transiciones (PATCH .../estado).
                { key: "estado_version", label: "Estado de Versión", type: "readonly", default: "Borrador", cols: 6 },
                { key: "version", label: "Versión (automática)", type: "readonly", cols: 6 },
                { key: "id_instalaciones", label: "Instalaciones", type: "select-multiple", optionsSource: "instalaciones", itemTitle: "nombre", itemValue: "id_instalacion", cols: 12 }
            ],
            endpoints: { save: "procedimientos", update: "procedimientos", fetch: "procedimientos" }
        },
        normativa: {
            title: "Marco Normativo",
            icon: "mdi-gavel",
            fields: [
                { key: "nombre", label: "Nombre de la Norma", type: "text", required: true, cols: 8 },
                { key: "codigo", label: "Código / Referencia", type: "text", cols: 4 },
                { key: "url", label: "Enlace al Documento", type: "text", cols: 6 },
                { key: "fecha_emision", label: "Fecha de Emisión", type: "date", cols: 6 },
                { key: "descripcion", label: "Resumen / Detalle", type: "textarea", cols: 12 }
            ],
            endpoints: { save: "normativas", update: "normativas", fetch: "normativas" },
            parentLink: { key: "id_procedimientos", type: "array" }
        },
        accion: {
            title: "Acción / Verbo",
            icon: "mdi-play-network-outline",
            fields: [
                { key: "nombre_accion", label: "Nombre de la Acción (Verbo)", type: "text", required: true },
                { key: "id_figura", label: "Figura Visual", type: "select", optionsSource: "figuras", itemTitle: "nombre", itemValue: "id_figura", required: true }
            ],
            endpoints: { save: "acciones", update: "acciones", fetch: "acciones" }
        }
    });

    const currentContext = ref({ unidad: null, proceso: null, subproceso: null, procedimiento: null });
    const loading = ref(false);
    const error = ref(null);

    const BASE_URL_MPP = `${API_URL}/procesos`;
    const BASE_URL_FLUX = `${API_URL}/flujo`;
    const BASE_URL_ORG = `${API_URL}/estructura-organizacional`;
    const BASE_URL_REC = `${API_URL}/recursos`;
    const BASE_URL_CAL = `${API_URL}/calidad`;
    const BASE_URL_MOF = `${API_URL}/mof`;

    // --- LECTURA ---
    const fetchAcciones = async () => {
        loading.value = true;
        try {
            const response = await http.get(`${BASE_URL_FLUX}/acciones`);
            acciones.value = response.data.data || response.data;
        } catch (err) { error.value = err.message; }
        finally { loading.value = false; }
    };

    const fetchFiguras = async () => {
        loading.value = true;
        try {
            const response = await http.get(`${BASE_URL_FLUX}/figuras`);
            figuras.value = response.data.data || response.data;
        } catch (err) { error.value = err.message; }
        finally { loading.value = false; }
    };

    const fetchUnidades = async () => {
        loading.value = true;
        try {
            const response = await http.get(`${BASE_URL_ORG}/unidades`);
            unidades.value = response.data.data || response.data;
        } catch (err) { error.value = err.message; }
        finally { loading.value = false; }
    };

    const fetchInstalaciones = async () => {
        loading.value = true;
        try {
            const response = await http.get(`${BASE_URL_ORG}/instalaciones`);
            instalaciones.value = response.data.data || response.data;
        } catch (err) { error.value = err.message; }
        finally { loading.value = false; }
    };

    const fetchCargos = async () => {
        loading.value = true;
        try {
            const response = await http.get(`${BASE_URL_ORG}/cargos`);
            cargos.value = response.data.data || response.data;
        } catch (err) { error.value = err.message; }
        finally { loading.value = false; }
    };

    const fetchProcesos = async () => {
        loading.value = true;
        try {
            await Promise.all([fetchUnidades(), fetchInstalaciones()]);
            const response = await http.get(`${BASE_URL_MPP}/procesos`);
            procesos.value = response.data.data || response.data;
        } catch (err) { error.value = err.message; }
        finally { loading.value = false; }
    };

    const procesoDe = (p) => Number(p.proceso?.id_proceso || p.id_proceso || p.proceso);

    // Solo la última llamada escribe: si el usuario cambia de proceso deprisa,
    // una respuesta lenta anterior no pisa la lista del proceso actual.
    let procedimientosRequest = 0;
    const fetchProcedimientos = async (procesoId) => {
        const requestId = ++procedimientosRequest;
        loading.value = true;
        const targetId = procesoId ? Number(procesoId) : null;
        try {
            const response = await http.get(`${BASE_URL_MPP}/procedimientos`);
            if (requestId !== procedimientosRequest) return;
            const all = (response.data.data || response.data).map(p => ({
                ...p,
                estado_version: p.estado_version || "Borrador"
            }));
            allProcedimientos.value = all;
            procedimientos.value = targetId ? all.filter(p => procesoDe(p) === targetId) : all;
            error.value = null;
        } catch (err) {
            if (requestId === procedimientosRequest) error.value = apiErrorMessage(err);
            throw err;
        } finally {
            if (requestId === procedimientosRequest) loading.value = false;
        }
    };

    const fetchCargoProcesos = async (procesoId) => {
        loading.value = true;
        const targetId = Number(procesoId);
        try {
            const response = await http.get(`${BASE_URL_MPP}/cargo-procesos`);
            const all = response.data.data || response.data;
            cargoProcesos.value = all.filter(cp => {
                const cpId = cp.proceso?.id_proceso || cp.id_proceso || cp.proceso;
                return Number(cpId) === targetId;
            });
        } catch (err) { error.value = err.message; }
        finally { loading.value = false; }
    };

    const fetchOperaciones = async () => {
        loading.value = true;
        try {
            const response = await http.get(`${BASE_URL_FLUX}/operaciones`);
            operaciones.value = response.data.data || response.data;
        } catch (err) { error.value = err.message; }
        finally { loading.value = false; }
    };

    const fetchPasos = async (procedimientoId) => {
        loading.value = true;
        try {
            const response = await http.get(`${BASE_URL_FLUX}/pasos/procedimiento/${procedimientoId}`);
            pasos.value = response.data.data || response.data;
            return pasos.value;
        } catch (err) { error.value = err.message; return []; }
        finally { loading.value = false; }
    };

    const fetchRiesgos = () => http.get(`${BASE_URL_REC}/riesgos`).then(r => riesgos.value = r.data.data || r.data);
    const fetchControles = () => http.get(`${BASE_URL_REC}/controles`).then(r => controles.value = r.data.data || r.data);
    const fetchRequisitos = () => http.get(`${BASE_URL_REC}/requisitos`).then(r => requisitos.value = r.data.data || r.data);
    const fetchNormativas = () => http.get(`${BASE_URL_CAL}/normativas`).then(r => normativas.value = r.data.data || r.data);
    const fetchIndicadores = () => http.get(`${BASE_URL_CAL}/indicadores`).then(r => indicadores.value = r.data.data || r.data);
    const fetchEquipos = () => http.get(`${BASE_URL_REC}/equipos`).then(r => equipos.value = r.data.data || r.data);
    const fetchSistemasInformacion = () => http.get(`${BASE_URL_REC}/sistemas-informacion`).then(r => sistemasInformacion.value = r.data.data || r.data);
    const fetchDocumentosReferencia = () => http.get(`${BASE_URL_REC}/documentos-referencia`).then(r => documentosReferencia.value = r.data.data || r.data);

    const syncUnidades = async () => {
        try {
            const response = await http.post(`${BASE_URL_MOF}/sync`);
            return response.status === 201;
        } catch (e) { console.error(e); return false; }
    };

    const syncCargos = async () => {
        try {
            const response = await http.post(`${BASE_URL_MOF}/cargos/sync`);
            return response.status === 201;
        } catch (e) { console.error(e); return false; }
    };

    // --- ESCRITURA ---
    const saveProceso = (data) => http.post(`${BASE_URL_MPP}/procesos`, data).then(r => r.data);
    const updateProceso = (id, data) => http.patch(`${BASE_URL_MPP}/procesos/${id}`, data);
    const deleteProceso = (id) => http.delete(`${BASE_URL_MPP}/procesos/${id}`);

    /** Sustituye un procedimiento en las listas locales con lo que devolvió la API. */
    const replaceProcedimientoLocal = (updated) => {
        if (!updated?.id_procedimiento) return;
        const id = Number(updated.id_procedimiento);
        for (const list of [procedimientos, allProcedimientos]) {
            const index = list.value.findIndex(p => Number(p.id_procedimiento) === id);
            if (index !== -1) list.value[index] = { ...list.value[index], ...updated };
        }
    };

    const saveProcedimiento = (data) => http.post(`${BASE_URL_MPP}/procedimientos`, data).then(r => r.data);
    /**
     * Edita el contenido del procedimiento. El estado no viaja aquí: la API
     * rechaza cambiar estado y contenido a la vez; usar cambiarEstadoProcedimiento.
     */
    const updateProcedimiento = async (id, data) => {
        const payload = { ...data };
        delete payload.estado_version;
        delete payload.estado;
        const res = await http.patch(`${BASE_URL_MPP}/procedimientos/${id}`, payload);
        const updated = res.data?.data || res.data;
        replaceProcedimientoLocal(updated);
        return updated;
    };
    const deleteProcedimiento = (id) => http.delete(`${BASE_URL_MPP}/procedimientos/${id}`);
    const fetchHistorialVersiones = async (procedimientoId) => {
        const response = await http.get(`${BASE_URL_MPP}/procedimientos/${procedimientoId}/versiones`);
        return response.data?.data || response.data || [];
    };

    // --- ESTADOS Y VERSIONES ---
    /** { estado_actual, disponibles }: transiciones que la API permite a este usuario. */
    const fetchTransiciones = async (id) => {
        const res = await http.get(`${BASE_URL_MPP}/procedimientos/${id}/transiciones`);
        return res.data;
    };
    const cambiarEstadoProcedimiento = async (id, estado_version, motivo_cambio) => {
        const body = { estado_version };
        if (motivo_cambio?.trim()) body.motivo_cambio = motivo_cambio.trim();
        const res = await http.patch(`${BASE_URL_MPP}/procedimientos/${id}/estado`, body);
        replaceProcedimientoLocal(res.data);
        return res.data;
    };
    /** Copia un procedimiento Aprobado/Renovado como nueva versión en Borrador. */
    const crearNuevaVersion = async (id) => {
        const res = await http.post(`${BASE_URL_MPP}/procedimientos/${id}/nueva-version`);
        return res.data;
    };

    const saveCargoProceso = (data) => http.post(`${BASE_URL_MPP}/cargo-procesos`, data);
    const updateCargoProceso = (id, data) => http.patch(`${BASE_URL_MPP}/cargo-procesos/${id}`, data);
    const deleteCargoProceso = (id) => http.delete(`${BASE_URL_MPP}/cargo-procesos/${id}`);

    const saveRiesgo = (data) => http.post(`${BASE_URL_REC}/riesgos`, data);
    const updateRiesgo = (id, data) => http.patch(`${BASE_URL_REC}/riesgos/${id}`, data);
    const deleteRiesgo = (id) => http.delete(`${BASE_URL_REC}/riesgos/${id}`);

    const saveControl = (data) => http.post(`${BASE_URL_REC}/controles`, data);
    const updateControl = (id, data) => http.patch(`${BASE_URL_REC}/controles/${id}`, data);
    const deleteControl = (id) => http.delete(`${BASE_URL_REC}/controles/${id}`);

    const saveRequisito = (data) => http.post(`${BASE_URL_REC}/requisitos`, data);
    const updateRequisito = (id, data) => http.patch(`${BASE_URL_REC}/requisitos/${id}`, data);
    const deleteRequisito = (id) => http.delete(`${BASE_URL_REC}/requisitos/${id}`);

    const saveNormativa = (data) => http.post(`${BASE_URL_CAL}/normativas`, data);
    const updateNormativa = (id, data) => http.patch(`${BASE_URL_CAL}/normativas/${id}`, data);
    const deleteNormativa = (id) => http.delete(`${BASE_URL_CAL}/normativas/${id}`);

    const saveIndicador = (data) => http.post(`${BASE_URL_CAL}/indicadores`, data);
    const updateIndicador = (id, data) => http.patch(`${BASE_URL_CAL}/indicadores/${id}`, data);
    const deleteIndicador = (id) => http.delete(`${BASE_URL_CAL}/indicadores/${id}`);

    const saveEquipo = (data) => http.post(`${BASE_URL_REC}/equipos`, data);
    const updateEquipo = (id, data) => http.patch(`${BASE_URL_REC}/equipos/${id}`, data);
    const deleteEquipo = (id) => http.delete(`${BASE_URL_REC}/equipos/${id}`);

    const saveSistemaInformacion = (data) => http.post(`${BASE_URL_REC}/sistemas-informacion`, data);
    const updateSistemaInformacion = (id, data) => http.patch(`${BASE_URL_REC}/sistemas-informacion/${id}`, data);
    const deleteSistemaInformacion = (id) => http.delete(`${BASE_URL_REC}/sistemas-informacion/${id}`);

    const saveAccion = (data) => http.post(`${BASE_URL_FLUX}/acciones`, data);
    const updateAccion = (id, data) => http.patch(`${BASE_URL_FLUX}/acciones/${id}`, data);
    const deleteAccion = (id) => http.delete(`${BASE_URL_FLUX}/acciones/${id}`);

    const saveFigura = (data) => http.post(`${BASE_URL_FLUX}/figuras`, data);
    const updateFigura = (id, data) => http.patch(`${BASE_URL_FLUX}/figuras/${id}`, data);
    const deleteFigura = (id) => http.delete(`${BASE_URL_FLUX}/figuras/${id}`);

    const fetchCondicionesByTarea = async (idTarea) => {
        const response = await http.get(`${BASE_URL_FLUX}/condiciones/tarea/${idTarea}`);
        return response.data?.data || response.data || [];
    };
    const saveCondicion = (data) => http.post(`${BASE_URL_FLUX}/condiciones`, data);
    const updateCondicion = (id, data) => http.patch(`${BASE_URL_FLUX}/condiciones/${id}`, data);
    const deleteCondicion = (id) => http.delete(`${BASE_URL_FLUX}/condiciones/${id}`);

    /** Ítems con texto de una lista de la fila, en orden (los vacíos no se guardan). */
    const itemsConTexto = (lista) => (lista || []).filter((r) => r.descripcion?.trim());

    /** Lista de la fila tal como la espera la API: [{ id?, descripcion }]. */
    const itemsPayload = (lista) => itemsConTexto(lista).map((r) => ({
        ...(r.id ? { id: Number(r.id) } : {}),
        descripcion: r.descripcion,
    }));

    /** Ids de la fila sin las listas (sus ids van dentro de cada ítem). */
    const idsSinListas = (ids) => Object.fromEntries(
        Object.entries(ids || {}).filter(([k]) => !LIST_FIELDS.has(k)),
    );

    /** Cuerpo de PUT /flujo/procedimientos/:id/filas a partir de una fila del editor. */
    const matrixRowPayload = (row) => {
        const ids = Object.fromEntries(
            Object.entries(idsSinListas(row.savedIds))
                .filter(([, v]) => v != null && !Number.isNaN(Number(v)))
                .map(([k, v]) => [k, Number(v)])
        );
        return {
            ids,
            orden: Number(row.nro) || 0,
            salidas: itemsPayload(row.salidas),
            plazo: Number(row.plazo || 0),
            actividad: row.actividad || "",
            tarea: (row.tarea || "").trim(),
            texto_figura: (row.texto_figura || row.tarea || "").trim(),
            id_accion: row.accionId ? Number(row.accionId) : null,
            id_cargo_responsable: row.responsableCargoId ? Number(row.responsableCargoId) : null,
            id_unidad_responsable: row.responsableUnidadId ? Number(row.responsableUnidadId) : null,
            riesgo: row.riesgo || "",
            control: row.control || "",
            requisitos: itemsPayload(row.requisitos),
            solicitante: row.solicitante || "",
            referencia: row.referencia || "",
        };
    };

    /** Guarda una fila completa en una sola transacción y devuelve sus ids. */
    const saveMatrixRow = async (row, procedimientoId) => {
        // Claves locales de los ítems enviados: reciben su id aunque la lista
        // haya cambiado (o se hayan reemplazado los objetos) mientras se guardaba.
        const enviados = Object.fromEntries(
            [...LIST_FIELDS].map((campo) => [campo, itemsConTexto(row[campo]).map((r) => r.key)]),
        );
        const res = await http.put(
            `${BASE_URL_FLUX}/procedimientos/${Number(procedimientoId)}/filas`,
            matrixRowPayload(row),
        );
        const data = res.data || {};
        for (const campo of LIST_FIELDS) {
            const idsServidor = data[campo] || [];
            enviados[campo].forEach((key, i) => {
                const item = (row[campo] || []).find((r) => r.key === key);
                if (item && idsServidor[i] != null) item.id = idsServidor[i];
            });
        }
        return idsSinListas(data);
    };

    /** Filas del editor a partir de GET /flujo/procedimientos/:id/matriz. */
    const fetchMatrixData = async (procedimientoId) => {
        loading.value = true;
        try {
            const res = await http.get(`${BASE_URL_FLUX}/procedimientos/${Number(procedimientoId)}/matriz`);
            const filas = Array.isArray(res.data) ? res.data : [];
            return filas.map((f) => ({
                id: `db-${f.id_operaciones}`,
                nro: f.orden || 1,
                requisitos: (f.requisitos || []).map((r) => nuevoItemLista(r.descripcion || "", r.id_requisitos)),
                actividad: f.actividad?.descripcion || "",
                tarea: f.tarea?.descripcion || "",
                texto_figura: f.tarea?.texto_figura || f.tarea?.descripcion || "",
                referencia: f.referencia?.nombre || "",
                solicitante: f.solicitante?.descripcion || "",
                riesgo: f.riesgo?.descripcion || "",
                control: f.control?.descripcion || "",
                salidas: (f.salidas || []).map((d) => nuevoItemLista(d.descripcion || "", d.id_documento_salida)),
                plazo: f.plazo || 0,
                accionId: f.tarea?.id_accion || null,
                responsableCargoId: f.responsable?.id_cargo || null,
                responsableUnidadId: f.responsable?.id_unidad || null,
                status: "idle",
                savedIds: idsSinListas(f.ids),
            })).sort((a, b) => a.nro - b.nro);
        } finally {
            loading.value = false;
        }
    };

    /** Borra una fila (operación y todo lo que cuelga de ella) en una transacción. */
    const deleteMatrixRow = async (savedIds, procedimientoId) => {
        if (!savedIds?.operacion) return;
        await http.delete(`${BASE_URL_FLUX}/procedimientos/${Number(procedimientoId)}/filas/${Number(savedIds.operacion)}`);
    };

    const saveEntity = async (type, data) => {
        const schema = schemas.value[type];
        const payload = { ...data };
        schema.fields
            .filter((field) => field.type === "readonly")
            .forEach((field) => delete payload[field.key]);
        let baseUrl = schema.endpoints.save === "normativas" ? BASE_URL_CAL : BASE_URL_MPP;
        const res = await http.post(`${baseUrl}/${schema.endpoints.save}`, payload);
        return res.data.data || res.data;
    };

    const updateEntity = async (type, id, data) => {
        const schema = schemas.value[type];
        const payload = { ...data };
        schema.fields
            .filter((field) => field.type === "readonly")
            .forEach((field) => delete payload[field.key]);
        let baseUrl = schema.endpoints.update === "normativas" ? BASE_URL_CAL : BASE_URL_MPP;
        const res = await http.patch(`${baseUrl}/${schema.endpoints.update}/${id}`, payload);
        return res.data.data || res.data;
    };

    const deleteEntity = async (type, id) => {
        const schema = schemas.value[type];
        let baseUrl = schema.endpoints.save === "normativas" ? BASE_URL_CAL : BASE_URL_MPP;
        return await http.delete(`${baseUrl}/${schema.endpoints.save}/${id}`);
    };

    return {
        unidades, cargos, procesos, procedimientos, allProcedimientos, cargoProcesos, pasos, operaciones, acciones, figuras,
        riesgos, controles, requisitos, normativas, indicadores, equipos, instalaciones, sistemasInformacion, documentosReferencia,
        currentContext, loading, error, schemas,
        fetchUnidades, fetchRiesgos, fetchControles, fetchRequisitos, fetchNormativas, fetchIndicadores, fetchEquipos, fetchInstalaciones, fetchSistemasInformacion, fetchDocumentosReferencia,
        syncUnidades, syncCargos, fetchCargos, fetchProcesos, fetchProcedimientos, fetchCargoProcesos, fetchOperaciones, fetchPasos, fetchAcciones, fetchFiguras,
        saveProceso, updateProceso, deleteProceso,
        saveProcedimiento, updateProcedimiento, deleteProcedimiento, fetchHistorialVersiones,
        fetchTransiciones, cambiarEstadoProcedimiento, crearNuevaVersion,
        saveCargoProceso, updateCargoProceso, deleteCargoProceso,
        saveRiesgo, updateRiesgo, deleteRiesgo,
        saveControl, updateControl, deleteControl,
        saveRequisito, updateRequisito, deleteRequisito,
        saveNormativa, updateNormativa, deleteNormativa,
        saveIndicador, updateIndicador, deleteIndicador,
        saveEquipo, updateEquipo, deleteEquipo,
        saveSistemaInformacion, updateSistemaInformacion, deleteSistemaInformacion,
        saveAccion, updateAccion, deleteAccion,
        saveFigura, updateFigura, deleteFigura,
        fetchCondicionesByTarea, saveCondicion, updateCondicion, deleteCondicion,
        saveMatrixRow, fetchMatrixData, deleteMatrixRow,
        saveEntity, updateEntity, deleteEntity,
        BASE_URL_MPP, BASE_URL_FLUX, BASE_URL_ORG, BASE_URL_REC, BASE_URL_CAL, BASE_URL_MOF
    };
});
