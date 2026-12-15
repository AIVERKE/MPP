import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  DataSource,
  DeepPartial,
  EntityManager,
  EntityTarget,
  In,
  ObjectLiteral,
} from 'typeorm';
import { Operacion } from './entities/operacion.entity';
import { Actividad } from './entities/actividad.entity';
import { Tarea } from './entities/tarea.entity';
import { CondicionTarea } from './entities/condicion-tarea.entity';
import { DocumentoSalida } from './entities/documento-salida.entity';
import { OperacionCargo } from './entities/operacion-cargo.entity';
import { Procedimiento } from '../procesos/entities/procedimiento.entity';
import { Riesgo } from '../recursos/entities/riesgo.entity';
import { Control } from '../recursos/entities/control.entity';
import { Requisitos } from '../recursos/entities/requisitos.entity';
import { DocumentoReferencia } from '../recursos/entities/documento-referencia.entity';
import { AuditoriaService } from '../versiones/auditoria.service';
import { FlujoService } from './flujo.service';
import { ProcedimientoAccesoService } from '../procesos/acceso/procedimiento-acceso.service';
import { GuardarFilaMatrizDto, ItemListaFilaDto } from './dto/fila-matriz.dto';
import {
  ContextoCascada,
  borrarOperaciones,
  borrarTareas,
} from './flujo-cascada';

/** Ids de los registros de una fila (mismo formato que `savedIds` en el frontend). */
export interface IdsFilaMatriz {
  operacion: number;
  actividad: number | null;
  tarea: number | null;
  responsable: number | null;
  riesgo: number | null;
  control: number | null;
  /** Requisitos (entradas) de la fila, en orden. */
  requisitos: number[];
  solicitante: number | null;
  referencia: number | null;
  /** Documentos de salida de la fila, en orden. */
  salidas: number[];
}

export interface FilaMatriz {
  id_operaciones: number;
  orden: number;
  salidas: DocumentoSalida[];
  plazo: number;
  actividad: Actividad | null;
  tarea: (Tarea & { condiciones: CondicionTarea[] }) | null;
  responsable: OperacionCargo | null;
  riesgo: Riesgo | null;
  control: Control | null;
  requisitos: Requisitos[];
  solicitante: Requisitos | null;
  referencia: DocumentoReferencia | null;
  ids: IdsFilaMatriz;
}

const TIPO_RESPONSABLE = 'Responsable';
const TIPO_SOLICITANTE = 'solicitante';
const TIPO_ENTRADA = 'entrada';

/** Compara valores de BD y del DTO ignorando tipo (1 vs '1') y null vs ''. */
function normalizar(v: unknown): string {
  if (v === null || v === undefined) return '';
  return typeof v === 'object'
    ? JSON.stringify(v)
    : String(v as string | number | boolean);
}

function mismoValor(a: unknown, b: unknown): boolean {
  return normalizar(a) === normalizar(b);
}

/** Agrupa por clave quedándose con el primer elemento (las listas ya vienen ordenadas). */
function primeroPor<T>(lista: T[], clave: (x: T) => number): Map<number, T> {
  const mapa = new Map<number, T>();
  for (const x of lista) {
    const k = Number(clave(x));
    if (!mapa.has(k)) mapa.set(k, x);
  }
  return mapa;
}

/** Agrupa por clave conservando el orden de la lista. */
function agruparPor<T>(lista: T[], clave: (x: T) => number): Map<number, T[]> {
  const mapa = new Map<number, T[]>();
  for (const x of lista) {
    const k = Number(clave(x));
    const grupo = mapa.get(k);
    if (grupo) grupo.push(x);
    else mapa.set(k, [x]);
  }
  return mapa;
}

/** Orden de los ítems de una lista de la fila (requisitos, salidas). */
const ORDEN_LISTA = { orden: 'ASC', createdAt: 'ASC' } as const;

/** Configuración de una lista ordenada de la fila para `sincronizarLista`. */
export interface ListaFila<T> {
  entidad: EntityTarget<T>;
  tabla: string;
  pk: keyof T & string;
  /** Qué ítems de la operación forman la lista (p. ej. solo los de entrada). */
  filtro?: (x: T) => boolean;
  /** Columnas fijas de cada ítem (p. ej. tipo_entrada). */
  extra?: Partial<T>;
  /** Nombre del ítem para los mensajes de error. */
  etiqueta: string;
}

/** Requisito de entrada (los antiguos pueden no tener tipo). */
const esEntrada = (r: Requisitos) =>
  !r.tipo_entrada || r.tipo_entrada === TIPO_ENTRADA;

export const LISTA_REQUISITOS: ListaFila<Requisitos> = {
  entidad: Requisitos,
  tabla: 'Requisitos',
  pk: 'id_requisitos',
  filtro: esEntrada,
  extra: { tipo_entrada: TIPO_ENTRADA },
  etiqueta: 'El requisito',
};

export const LISTA_SALIDAS: ListaFila<DocumentoSalida> = {
  entidad: DocumentoSalida,
  tabla: 'DocumentoSalida',
  pk: 'id_documento_salida',
  etiqueta: 'El documento de salida',
};

/**
 * Operaciones de la matriz de un procedimiento como unidad: lectura de la
 * matriz completa y guardado/borrado de una fila en una sola transacción
 * (antes eran 8-10 peticiones sueltas que podían dejar registros huérfanos).
 */
@Injectable()
export class FlujoMatrizService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditoriaService: AuditoriaService,
    private readonly flujoService: FlujoService,
    private readonly acceso: ProcedimientoAccesoService,
  ) {}

  // --- Lectura ---

  async obtenerMatriz(
    idProcedimiento: number,
    idUsuario?: number,
  ): Promise<FilaMatriz[]> {
    await this.assertProcedimiento(this.dataSource.manager, idProcedimiento);
    await this.flujoService.assertPuedeVerFlujo(idProcedimiento, idUsuario);

    const m = this.dataSource.manager;
    const operaciones = await m.find(Operacion, {
      where: { id_procedimiento: idProcedimiento },
      order: { orden: 'ASC', id_operaciones: 'ASC' },
    });
    if (!operaciones.length) return [];
    const opIds = operaciones.map((o) => o.id_operaciones);
    const porOperacion = { id_operacion: In(opIds) };

    const actividades = await m.find(Actividad, {
      where: { id_operaciones: In(opIds) },
      order: { orden: 'ASC', id_actividad: 'ASC' },
    });
    const actIds = actividades.map((a) => a.id_actividad);
    const tareas = actIds.length
      ? await m.find(Tarea, {
          where: { id_actividad: In(actIds) },
          relations: ['accion', 'accion.figura'],
          order: { orden: 'ASC', id_tarea: 'ASC' },
        })
      : [];
    const tareaIds = tareas.map((t) => t.id_tarea);
    const condiciones = tareaIds.length
      ? await m.find(CondicionTarea, {
          where: { id_tarea: In(tareaIds) },
          order: { orden: 'ASC', id_condicion: 'ASC' },
        })
      : [];
    const responsables = await m.find(OperacionCargo, {
      where: { ...porOperacion, tipo_participacion: TIPO_RESPONSABLE },
      relations: ['cargo', 'unidad'],
      order: { id: 'ASC' },
    });
    const orden = { order: { createdAt: 'ASC' as const } };
    const riesgos = await m.find(Riesgo, { where: porOperacion, ...orden });
    const controles = await m.find(Control, { where: porOperacion, ...orden });
    const requisitos = await m.find(Requisitos, {
      where: porOperacion,
      order: { ...ORDEN_LISTA, id_requisitos: 'ASC' },
    });
    const salidas = await m.find(DocumentoSalida, {
      where: porOperacion,
      order: { ...ORDEN_LISTA, id_documento_salida: 'ASC' },
    });
    const enlacesRef: Array<{ id_operacion: number; id: number }> =
      await m.query(
        `SELECT odr.id_operacion, d.id_documento_referencia AS id
           FROM operacion_documento_referencia odr
           JOIN documento_referencia d
             ON d.id_documento_referencia = odr.id_documento_referencia
          WHERE odr.id_operacion = ANY($1) AND d.deleted_at IS NULL
          ORDER BY d.id_documento_referencia`,
        [opIds],
      );
    const documentos = enlacesRef.length
      ? await m.find(DocumentoReferencia, {
          where: {
            id_documento_referencia: In(enlacesRef.map((e) => e.id)),
          },
        })
      : [];

    const actividadDe = primeroPor(actividades, (a) => a.id_operaciones);
    const tareaDe = primeroPor(tareas, (t) => t.id_actividad);
    const responsableDe = primeroPor(responsables, (r) => r.id_operacion);
    const riesgoDe = primeroPor(riesgos, (r) => r.id_operacion);
    const controlDe = primeroPor(controles, (c) => c.id_operacion);
    const requisitosDe = agruparPor(
      requisitos.filter(esEntrada),
      (r) => r.id_operacion,
    );
    const salidasDe = agruparPor(salidas, (s) => s.id_operacion);
    const solicitanteDe = primeroPor(
      requisitos.filter((r) => r.tipo_entrada === TIPO_SOLICITANTE),
      (r) => r.id_operacion,
    );
    const docPorId = new Map(
      documentos.map((d) => [d.id_documento_referencia, d]),
    );
    const referenciaDe = primeroPor(enlacesRef, (e) => e.id_operacion);

    return operaciones.map((op) => {
      const id = op.id_operaciones;
      const actividad = actividadDe.get(id) ?? null;
      const tareaBase = actividad
        ? (tareaDe.get(actividad.id_actividad) ?? null)
        : null;
      const tarea = tareaBase
        ? Object.assign(tareaBase, {
            condiciones: condiciones.filter(
              (c) => c.id_tarea === tareaBase.id_tarea,
            ),
          })
        : null;
      const enlace = referenciaDe.get(id);
      const referencia = enlace ? (docPorId.get(enlace.id) ?? null) : null;
      const responsable = responsableDe.get(id) ?? null;
      const riesgo = riesgoDe.get(id) ?? null;
      const control = controlDe.get(id) ?? null;
      const requisitosFila = requisitosDe.get(id) ?? [];
      const salidasFila = salidasDe.get(id) ?? [];
      const solicitante = solicitanteDe.get(id) ?? null;

      return {
        id_operaciones: id,
        orden: op.orden,
        salidas: salidasFila,
        plazo: op.plazo,
        actividad,
        tarea,
        responsable,
        riesgo,
        control,
        requisitos: requisitosFila,
        solicitante,
        referencia,
        ids: {
          operacion: id,
          actividad: actividad?.id_actividad ?? null,
          tarea: tarea?.id_tarea ?? null,
          responsable: responsable?.id ?? null,
          riesgo: riesgo?.id_riesgo ?? null,
          control: control?.id_control ?? null,
          requisitos: requisitosFila.map((r) => r.id_requisitos),
          solicitante: solicitante?.id_requisitos ?? null,
          referencia: referencia?.id_documento_referencia ?? null,
          salidas: salidasFila.map((s) => s.id_documento_salida),
        },
      };
    });
  }

  // --- Escritura ---

  async guardarFila(
    idProcedimiento: number,
    dto: GuardarFilaMatrizDto,
    idUsuario?: number,
  ): Promise<IdsFilaMatriz> {
    // Validaciones contra catálogos (fuera de la transacción: solo leen).
    if (dto.id_accion != null) {
      await this.flujoService.assertAccionExiste(dto.id_accion);
    }
    if (dto.id_cargo_responsable != null) {
      await this.flujoService.assertCargoExiste(dto.id_cargo_responsable);
      await this.flujoService.validarCargoEnUnidad(
        dto.id_cargo_responsable,
        dto.id_unidad_responsable,
      );
    }

    return this.dataSource.transaction(async (m) => {
      await this.assertProcedimiento(m, idProcedimiento);
      await this.acceso.assertPuedeEditarContenido(idUsuario, idProcedimiento, {
        m,
      });
      const ids = dto.ids ?? {};

      // 1. Operación
      let operacion: Operacion | null = null;
      if (ids.operacion) {
        operacion = await m.findOne(Operacion, {
          where: { id_operaciones: ids.operacion },
        });
        if (!operacion) {
          throw new NotFoundException(
            `Operación con ID ${ids.operacion} no encontrada`,
          );
        }
        if (Number(operacion.id_procedimiento) !== idProcedimiento) {
          throw new BadRequestException(
            `La operación ${ids.operacion} no pertenece al procedimiento ${idProcedimiento}`,
          );
        }
      }
      const datosOperacion: Partial<Operacion> = {
        id_procedimiento: idProcedimiento,
        orden: dto.orden,
      };
      if (dto.plazo !== undefined) datosOperacion.plazo = dto.plazo;
      operacion = await this.upsert(
        m,
        Operacion,
        'Operacion',
        'id_operaciones',
        operacion,
        datosOperacion,
        idUsuario,
      );
      const opId = operacion.id_operaciones;

      // 2. Actividad
      const actividadPrevia = await this.cargarDeFila(
        m,
        Actividad,
        'id_actividad',
        ids.actividad,
        'id_operaciones',
        opId,
        'La actividad',
      );
      const descripcionActividad =
        dto.actividad !== undefined
          ? dto.actividad || 'Sin descripción'
          : (actividadPrevia?.descripcion ?? 'Sin descripción');
      const actividad = await this.upsert(
        m,
        Actividad,
        'Actividad',
        'id_actividad',
        actividadPrevia,
        { id_operaciones: opId, descripcion: descripcionActividad, orden: 1 },
        idUsuario,
      );

      // 3. Tarea (sin acción no hay tarea)
      const tareaPrevia = await this.cargarDeFila(
        m,
        Tarea,
        'id_tarea',
        ids.tarea,
        'id_actividad',
        actividad.id_actividad,
        'La tarea',
      );
      let tareaId = tareaPrevia?.id_tarea ?? null;
      if (dto.id_accion != null) {
        const descripcion = (dto.tarea || 'Nueva Tarea').trim();
        const tarea = await this.upsert(
          m,
          Tarea,
          'Tarea',
          'id_tarea',
          tareaPrevia,
          {
            id_actividad: actividad.id_actividad,
            id_accion: dto.id_accion,
            descripcion,
            texto_figura: (
              dto.texto_figura ||
              dto.tarea ||
              'Nueva Tarea'
            ).trim(),
            orden: 1,
          },
          idUsuario,
        );
        tareaId = tarea.id_tarea;
      } else if (dto.id_accion === null && tareaPrevia) {
        await borrarTareas(this.ctx(m, idUsuario), [tareaPrevia.id_tarea]);
        tareaId = null;
      }

      // 4. Responsable
      const responsablePrevio = await this.cargarDeFila(
        m,
        OperacionCargo,
        'id',
        ids.responsable,
        'id_operacion',
        opId,
        'El responsable',
      );
      let responsableId = responsablePrevio?.id ?? null;
      if (dto.id_cargo_responsable != null) {
        const responsable = await this.upsert(
          m,
          OperacionCargo,
          'OperacionCargo',
          'id',
          responsablePrevio,
          {
            id_operacion: opId,
            id_cargo: dto.id_cargo_responsable,
            id_unidad: dto.id_unidad_responsable ?? null,
            tipo_participacion: TIPO_RESPONSABLE,
          },
          idUsuario,
        );
        responsableId = responsable.id;
      } else if (dto.id_cargo_responsable === null && responsablePrevio) {
        await this.borrar(
          m,
          OperacionCargo,
          'OperacionCargo',
          'id',
          responsablePrevio,
          idUsuario,
        );
        responsableId = null;
      }

      // 5. Recursos de texto
      const riesgo = await this.textoRecurso(
        m,
        Riesgo,
        'Riesgo',
        'id_riesgo',
        ids.riesgo,
        opId,
        dto.riesgo,
        {},
        idUsuario,
      );
      const control = await this.textoRecurso(
        m,
        Control,
        'Control',
        'id_control',
        ids.control,
        opId,
        dto.control,
        {},
        idUsuario,
      );
      const requisitos = await this.sincronizarLista(
        m,
        LISTA_REQUISITOS,
        opId,
        dto.requisitos,
        idUsuario,
      );
      const salidas = await this.sincronizarLista(
        m,
        LISTA_SALIDAS,
        opId,
        dto.salidas,
        idUsuario,
      );
      const solicitante = await this.textoRecurso(
        m,
        Requisitos,
        'Requisitos',
        'id_requisitos',
        ids.solicitante,
        opId,
        dto.solicitante,
        { tipo_entrada: TIPO_SOLICITANTE },
        idUsuario,
      );
      const referencia = await this.guardarReferencia(
        m,
        ids.referencia,
        opId,
        dto.referencia,
        idUsuario,
      );

      return {
        operacion: opId,
        actividad: actividad.id_actividad,
        tarea: tareaId,
        responsable: responsableId,
        riesgo,
        control,
        requisitos,
        solicitante,
        referencia,
        salidas,
      };
    });
  }

  async eliminarFila(
    idProcedimiento: number,
    idOperacion: number,
    idUsuario?: number,
  ): Promise<void> {
    await this.dataSource.transaction(async (m) => {
      const operacion = await m.findOne(Operacion, {
        where: { id_operaciones: idOperacion },
      });
      if (
        !operacion ||
        Number(operacion.id_procedimiento) !== idProcedimiento
      ) {
        throw new NotFoundException(
          `Operación con ID ${idOperacion} no encontrada en el procedimiento ${idProcedimiento}`,
        );
      }
      await this.acceso.assertPuedeEditarContenido(idUsuario, idProcedimiento, {
        m,
      });
      await borrarOperaciones(this.ctx(m, idUsuario), [idOperacion]);
    });
  }

  // --- Auxiliares ---

  private ctx(m: EntityManager, idUsuario?: number): ContextoCascada {
    return { manager: m, auditoria: this.auditoriaService, idUsuario };
  }

  private async assertProcedimiento(
    m: EntityManager,
    idProcedimiento: number,
  ): Promise<void> {
    const existe = await m.exists(Procedimiento, {
      where: { id_procedimiento: idProcedimiento },
    });
    if (!existe) {
      throw new NotFoundException(
        `Procedimiento con ID ${idProcedimiento} no encontrado`,
      );
    }
  }

  /**
   * Carga un registro de la fila por su id y comprueba que cuelga de su padre.
   * Si ya no existe (p. ej. lo borró otra persona) devuelve null y se recrea.
   */
  private async cargarDeFila<T extends ObjectLiteral>(
    m: EntityManager,
    entidad: EntityTarget<T>,
    pk: keyof T & string,
    id: number | null | undefined,
    columnaPadre: keyof T & string,
    idPadre: number,
    etiqueta: string,
  ): Promise<T | null> {
    if (!id) return null;
    const registro = await m.findOne(entidad, { where: { [pk]: id } as never });
    if (!registro) return null;
    if (Number(registro[columnaPadre]) !== Number(idPadre)) {
      throw new BadRequestException(
        `${etiqueta} ${id} no pertenece a esta fila`,
      );
    }
    return registro;
  }

  /** Crea o actualiza; solo guarda (y audita) si algún campo cambia. */
  private async upsert<T extends ObjectLiteral>(
    m: EntityManager,
    entidad: EntityTarget<T>,
    tabla: string,
    pk: keyof T & string,
    existente: T | null,
    datos: Partial<T>,
    idUsuario?: number,
  ): Promise<T> {
    const repo = m.getRepository(entidad);
    if (!existente) {
      const creado = await repo.save(repo.create(datos as DeepPartial<T>));
      await this.auditoriaService.registrarCambio(
        tabla,
        creado[pk] as number,
        'CREATE',
        {},
        creado,
        idUsuario,
        undefined,
        m,
      );
      return creado;
    }
    const cambia = Object.entries(datos).some(
      ([k, v]) => !mismoValor(existente[k], v),
    );
    if (!cambia) return existente;
    const antes = { ...existente };
    Object.assign(existente, datos);
    const guardado = await repo.save(existente);
    await this.auditoriaService.registrarCambio(
      tabla,
      guardado[pk] as number,
      'UPDATE',
      antes,
      guardado,
      idUsuario,
      undefined,
      m,
    );
    return guardado;
  }

  private async borrar<T extends ObjectLiteral>(
    m: EntityManager,
    entidad: EntityTarget<T>,
    tabla: string,
    pk: keyof T & string,
    registro: T,
    idUsuario?: number,
  ): Promise<void> {
    await m.softDelete(entidad, registro[pk]);
    await this.auditoriaService.registrarCambio(
      tabla,
      registro[pk] as number,
      'DELETE',
      registro,
      null,
      idUsuario,
      undefined,
      m,
    );
  }

  /**
   * Riesgo, control o solicitante: texto con contenido → crear o
   * actualizar; texto vacío → borrar; campo ausente → no tocar.
   */
  private async textoRecurso<
    T extends ObjectLiteral & { id_operacion: number; descripcion: string },
  >(
    m: EntityManager,
    entidad: EntityTarget<T>,
    tabla: string,
    pk: keyof T & string,
    id: number | null | undefined,
    opId: number,
    texto: string | undefined,
    extra: Partial<T>,
    idUsuario?: number,
  ): Promise<number | null> {
    const previo = await this.cargarDeFila(
      m,
      entidad,
      pk,
      id,
      'id_operacion',
      opId,
      tabla,
    );
    if (texto === undefined) return previo ? (previo[pk] as number) : null;
    if (texto.trim()) {
      const guardado = await this.upsert(
        m,
        entidad,
        tabla,
        pk,
        previo,
        { ...extra, id_operacion: opId, descripcion: texto } as Partial<T>,
        idUsuario,
      );
      return guardado[pk] as number;
    }
    if (previo) await this.borrar(m, entidad, tabla, pk, previo, idUsuario);
    return null;
  }

  /**
   * Lista ordenada de la fila (requisitos, documentos de salida): la lista
   * recibida es la completa. Se actualizan los que traen id, se crean los
   * nuevos y se borran los que ya no están. Ítems vacíos se ignoran; lista
   * ausente → no tocar. Devuelve los ids en el orden recibido.
   */
  private async sincronizarLista<
    T extends ObjectLiteral & {
      id_operacion: number;
      descripcion: string;
      orden: number;
    },
  >(
    m: EntityManager,
    cfg: ListaFila<T>,
    opId: number,
    lista: ItemListaFilaDto[] | undefined,
    idUsuario?: number,
  ): Promise<number[]> {
    const { entidad, tabla, pk, filtro = () => true, extra, etiqueta } = cfg;
    const actuales = (
      await m.find(entidad, {
        where: { id_operacion: opId } as never,
        order: { ...ORDEN_LISTA, [pk]: 'ASC' } as never,
      })
    ).filter(filtro);
    const idDe = (x: T) => Number(x[pk]);
    if (lista === undefined) return actuales.map(idDe);

    const porId = new Map(actuales.map((x) => [idDe(x), x]));
    const conservados = new Set<number>();
    const ids: number[] = [];
    const items = lista.filter((x) => x.descripcion?.trim());

    for (const [orden, item] of items.entries()) {
      let previo: T | null = null;
      if (item.id) {
        previo = porId.get(Number(item.id)) ?? null;
        if (!previo) {
          // Puede haberlo borrado otra persona (se recrea), pero no puede
          // ser de otra fila ni de otra lista.
          const ajeno = await m.findOne(entidad, {
            where: { [pk]: item.id } as never,
          });
          if (ajeno) {
            throw new BadRequestException(
              `${etiqueta} ${item.id} no pertenece a esta fila`,
            );
          }
        } else if (conservados.has(Number(item.id))) {
          throw new BadRequestException(
            `${etiqueta} ${item.id} aparece repetido en la fila`,
          );
        }
      }
      const guardado = await this.upsert(
        m,
        entidad,
        tabla,
        pk,
        previo,
        {
          ...extra,
          id_operacion: opId,
          descripcion: item.descripcion,
          orden,
        } as Partial<T>,
        idUsuario,
      );
      conservados.add(idDe(guardado));
      ids.push(idDe(guardado));
    }

    for (const x of actuales) {
      if (!conservados.has(idDe(x))) {
        await this.borrar(m, entidad, tabla, pk, x, idUsuario);
      }
    }
    return ids;
  }

  /** Documento de referencia de la fila (relación N:M con operaciones). */
  private async guardarReferencia(
    m: EntityManager,
    id: number | null | undefined,
    opId: number,
    nombre: string | undefined,
    idUsuario?: number,
  ): Promise<number | null> {
    let previo: DocumentoReferencia | null = null;
    if (id) {
      const enlazado: unknown[] = await m.query(
        `SELECT 1 FROM operacion_documento_referencia
          WHERE id_documento_referencia = $1 AND id_operacion = $2`,
        [id, opId],
      );
      previo = enlazado.length
        ? await m.findOne(DocumentoReferencia, {
            where: { id_documento_referencia: id },
          })
        : null;
      if (
        !enlazado.length &&
        (await m.exists(DocumentoReferencia, {
          where: { id_documento_referencia: id },
        }))
      ) {
        throw new BadRequestException(
          `El documento de referencia ${id} no pertenece a esta fila`,
        );
      }
    }
    if (nombre === undefined) return previo?.id_documento_referencia ?? null;

    if (nombre.trim()) {
      if (previo) {
        const doc = await this.upsert(
          m,
          DocumentoReferencia,
          'DocumentoReferencia',
          'id_documento_referencia',
          previo,
          { nombre },
          idUsuario,
        );
        return doc.id_documento_referencia;
      }
      const doc = await this.upsert(
        m,
        DocumentoReferencia,
        'DocumentoReferencia',
        'id_documento_referencia',
        null,
        { nombre, operaciones: [{ id_operaciones: opId } as Operacion] },
        idUsuario,
      );
      return doc.id_documento_referencia;
    }

    if (previo) {
      const otras: unknown[] = await m.query(
        `SELECT 1 FROM operacion_documento_referencia odr
           JOIN "Operacion" o ON o.id_operaciones = odr.id_operacion
          WHERE odr.id_documento_referencia = $1
            AND odr.id_operacion <> $2 AND o.deleted_at IS NULL
          LIMIT 1`,
        [previo.id_documento_referencia, opId],
      );
      if (otras.length) {
        // Lo usan otras operaciones: solo se desvincula de esta.
        await m
          .createQueryBuilder()
          .relation(DocumentoReferencia, 'operaciones')
          .of(previo.id_documento_referencia)
          .remove(opId);
      } else {
        await this.borrar(
          m,
          DocumentoReferencia,
          'DocumentoReferencia',
          'id_documento_referencia',
          previo,
          idUsuario,
        );
      }
    }
    return null;
  }
}
