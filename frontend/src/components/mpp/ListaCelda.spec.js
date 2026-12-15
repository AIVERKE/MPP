import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import { createVuetify } from "vuetify";
import ListaCelda from "./ListaCelda.vue";
import { nuevoItemLista } from "@/utils/matrizRow";

const montar = (items, props = {}) =>
  mount(ListaCelda, {
    props: { modelValue: items, ...props },
    global: { plugins: [createVuetify()] },
    attachTo: document.body,
  });

const ultimo = (w) => w.emitted("update:modelValue").at(-1)[0];
const textos = (lista) => lista.map((r) => r.descripcion);

describe("ListaCelda", () => {
  it("agrega un ítem vacío al final", async () => {
    const w = montar([nuevoItemLista("A")]);
    await w.find(".lista-celda__add").trigger("click");
    expect(textos(ultimo(w))).toEqual(["A", ""]);
    expect(ultimo(w)[1].id).toBeNull();
    w.unmount();
  });

  it("editar emite una lista nueva que conserva key e id", async () => {
    const a = nuevoItemLista("A", 5);
    const w = montar([a]);
    await w.find("textarea").setValue("A2");
    const [editado] = ultimo(w);
    expect(editado).toMatchObject({ key: a.key, id: 5, descripcion: "A2" });
    expect(a.descripcion).toBe("A"); // no muta el prop
    w.unmount();
  });

  it("Enter inserta debajo y Retroceso en vacío lo quita", async () => {
    const w = montar([nuevoItemLista("A"), nuevoItemLista("B")]);
    await w.findAll("textarea")[0].trigger("keydown", { key: "Enter" });
    expect(textos(ultimo(w))).toEqual(["A", "", "B"]);

    await w.setProps({ modelValue: ultimo(w) });
    await w.findAll("textarea")[1].trigger("keydown", { key: "Backspace" });
    expect(textos(ultimo(w))).toEqual(["A", "B"]);
    w.unmount();
  });

  it("sube, baja y quita (subir el primero o bajar el último no hace nada)", async () => {
    const w = montar([nuevoItemLista("A"), nuevoItemLista("B"), nuevoItemLista("C")]);
    const botones = () => w.findAll(".lista-celda__btn");
    // 3 botones por ítem: subir, bajar, quitar
    await botones()[3].trigger("click"); // subir B
    expect(textos(ultimo(w))).toEqual(["B", "A", "C"]);
    // Sin v-model en el test el prop no cambia: cada acción parte de [A, B, C]
    await botones()[1].trigger("click"); // bajar A
    expect(textos(ultimo(w))).toEqual(["B", "A", "C"]);
    await botones()[8].trigger("click"); // quitar C
    expect(textos(ultimo(w))).toEqual(["A", "B"]);
    expect(botones()[0].attributes("disabled")).toBeDefined();
    expect(botones()[7].attributes("disabled")).toBeDefined();
    w.unmount();
  });

  it("en solo lectura no hay botones y la lista vacía muestra un guion", () => {
    const w = montar([], { readonly: true });
    expect(w.find(".lista-celda__add").exists()).toBe(false);
    expect(w.find(".lista-celda__empty").text()).toBe("—");
    w.unmount();
  });
});
