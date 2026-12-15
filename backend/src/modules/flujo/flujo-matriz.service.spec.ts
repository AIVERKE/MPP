import { BadRequestException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import {
  FlujoMatrizService,
  LISTA_REQUISITOS,
  LISTA_SALIDAS,
  ListaFila,
} from './flujo-matriz.service';
import { AuditoriaService } from '../versiones/auditoria.service';
import { FlujoService } from './flujo.service';
import { ProcedimientoAccesoService } from '../procesos/acceso/procedimiento-acceso.service';
import { Requisitos } from '../recursos/entities/requisitos.entity';
import { DocumentoSalida } from './entities/documento-salida.entity';
import { ItemListaFilaDto } from './dto/fila-matriz.dto';

type Sincronizar = (
  m: EntityManager,
  opId: number,
  lista: ItemListaFilaDto[] | undefined,
  idUsuario?: number,
) => Promise<number[]>;

type SincronizarLista = (
  m: EntityManager,
  cfg: ListaFila<Requisitos> | ListaFila<DocumentoSalida>,
  opId: number,
  lista: ItemListaFilaDto[] | undefined,
  idUsuario?: number,
) => Promise<number[]>;

const sal = (id: number, descripcion: string, orden: number) =>
  ({
    id_documento_salida: id,
    id_operacion: 7,
    descripcion,
    orden,
  }) as DocumentoSalida;

const req = (
  id: number,
  descripcion: string,
  orden: number,
  extra: Partial<Requisitos> = {},
) =>
  ({
    id_requisitos: id,
    id_operacion: 7,
    descripcion,
    tipo_entrada: 'entrada',
    orden,
    ...extra,
  }) as Requisitos;

describe('FlujoMatrizService · requisitos de la fila', () => {
  let auditoria: { registrarCambio: jest.Mock };
  let repo: { create: jest.Mock; save: jest.Mock };
  let manager: {
    find: jest.Mock;
    findOne: jest.Mock;
    softDelete: jest.Mock;
    getRepository: jest.Mock;
  };
  let sincronizar: Sincronizar;
  let sincronizarSalidas: Sincronizar;
  let siguienteId: number;

  beforeEach(() => {
    siguienteId = 100;
    auditoria = { registrarCambio: jest.fn() };
    repo = {
      create: jest.fn((d: object) => ({ ...d })),
      // Requisitos llevan tipo_entrada; documentos de salida no.
      save: jest.fn((r: Partial<Requisitos> & Partial<DocumentoSalida>) =>
        Promise.resolve(
          'tipo_entrada' in r
            ? { ...r, id_requisitos: r.id_requisitos ?? siguienteId++ }
            : {
                ...r,
                id_documento_salida: r.id_documento_salida ?? siguienteId++,
              },
        ),
      ),
    };
    manager = {
      find: jest.fn(),
      findOne: jest.fn().mockResolvedValue(null),
      softDelete: jest.fn(),
      getRepository: jest.fn(() => repo),
    };
    const service = new FlujoMatrizService(
      {} as DataSource,
      auditoria as unknown as AuditoriaService,
      {} as FlujoService,
      {} as ProcedimientoAccesoService,
    );
    const sincronizarLista = (
      service as unknown as { sincronizarLista: SincronizarLista }
    ).sincronizarLista.bind(service);
    sincronizar = (mm, op, lista, u) =>
      sincronizarLista(mm, LISTA_REQUISITOS, op, lista, u);
    sincronizarSalidas = (mm, op, lista, u) =>
      sincronizarLista(mm, LISTA_SALIDAS, op, lista, u);
  });

  const m = () => manager as unknown as EntityManager;

  it('lista ausente: no toca nada y devuelve los ids actuales de entrada', async () => {
    manager.find.mockResolvedValue([
      req(1, 'A', 0),
      req(2, 'Juan', 0, { tipo_entrada: 'solicitante' }),
      req(3, 'B', 1),
    ]);
    await expect(sincronizar(m(), 7, undefined)).resolves.toEqual([1, 3]);
    expect(repo.save).not.toHaveBeenCalled();
    expect(manager.softDelete).not.toHaveBeenCalled();
  });

  it('crea, actualiza orden y borra los que ya no están', async () => {
    manager.find.mockResolvedValue([
      req(1, 'A', 0),
      req(2, 'B', 1),
      req(3, 'C', 2),
    ]);
    const ids = await sincronizar(m(), 7, [
      { id: 3, descripcion: 'C' },
      { descripcion: 'Nuevo' },
      { descripcion: '   ' },
      { id: 1, descripcion: 'A' },
    ]);

    expect(ids).toEqual([3, 100, 1]);
    const guardados = repo.save.mock.calls.map(([r]: [Requisitos]) => [
      r.id_requisitos,
      r.descripcion,
      r.orden,
    ]);
    expect(guardados).toEqual([
      [3, 'C', 0],
      [undefined, 'Nuevo', 1],
      [1, 'A', 2],
    ]);
    expect(manager.softDelete).toHaveBeenCalledTimes(1);
    expect(manager.softDelete).toHaveBeenCalledWith(Requisitos, 2);
  });

  it('sin cambios no guarda ni audita', async () => {
    manager.find.mockResolvedValue([req(1, 'A', 0), req(2, 'B', 1)]);
    await sincronizar(m(), 7, [
      { id: 1, descripcion: 'A' },
      { id: 2, descripcion: 'B' },
    ]);
    expect(repo.save).not.toHaveBeenCalled();
    expect(auditoria.registrarCambio).not.toHaveBeenCalled();
  });

  it('lista vacía borra todos los requisitos de entrada (no el solicitante)', async () => {
    manager.find.mockResolvedValue([
      req(1, 'A', 0),
      req(2, 'Juan', 0, { tipo_entrada: 'solicitante' }),
    ]);
    await expect(sincronizar(m(), 7, [])).resolves.toEqual([]);
    expect(manager.softDelete).toHaveBeenCalledTimes(1);
    expect(manager.softDelete).toHaveBeenCalledWith(Requisitos, 1);
  });

  it('un id que no existe (borrado por otro) se recrea', async () => {
    manager.find.mockResolvedValue([]);
    await expect(
      sincronizar(m(), 7, [{ id: 55, descripcion: 'X' }]),
    ).resolves.toEqual([100]);
  });

  it('rechaza un requisito de otra fila', async () => {
    manager.find.mockResolvedValue([]);
    manager.findOne.mockResolvedValue(req(9, 'Ajeno', 0, { id_operacion: 8 }));
    await expect(
      sincronizar(m(), 7, [{ id: 9, descripcion: 'X' }]),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rechaza ids repetidos', async () => {
    manager.find.mockResolvedValue([req(1, 'A', 0)]);
    await expect(
      sincronizar(m(), 7, [
        { id: 1, descripcion: 'A' },
        { id: 1, descripcion: 'B' },
      ]),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  describe('documentos de salida', () => {
    it('lista ausente: devuelve los ids actuales sin tocar nada', async () => {
      manager.find.mockResolvedValue([sal(1, 'Acta', 0), sal(2, 'Informe', 1)]);
      await expect(sincronizarSalidas(m(), 7, undefined)).resolves.toEqual([
        1, 2,
      ]);
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('crea, reordena y borra los que ya no están', async () => {
      manager.find.mockResolvedValue([
        sal(1, 'Acta', 0),
        sal(2, 'Informe', 1),
        sal(3, 'Nota', 2),
      ]);
      const ids = await sincronizarSalidas(m(), 7, [
        { id: 2, descripcion: 'Informe' },
        { descripcion: 'Resolución' },
        { id: 1, descripcion: 'Acta' },
      ]);
      expect(ids).toEqual([2, 100, 1]);
      const guardados = repo.save.mock.calls.map(
        ([d]: [DocumentoSalida & { tipo_entrada?: string }]) => [
          d.id_documento_salida,
          d.descripcion,
          d.orden,
          d.tipo_entrada,
        ],
      );
      expect(guardados).toEqual([
        [2, 'Informe', 0, undefined],
        [undefined, 'Resolución', 1, undefined],
        [1, 'Acta', 2, undefined],
      ]);
      expect(manager.softDelete).toHaveBeenCalledWith(DocumentoSalida, 3);
      expect(auditoria.registrarCambio).toHaveBeenCalledWith(
        'DocumentoSalida',
        100,
        'CREATE',
        {},
        expect.anything(),
        undefined,
        undefined,
        expect.anything(),
      );
    });

    it('rechaza un documento de otra fila', async () => {
      manager.find.mockResolvedValue([]);
      manager.findOne.mockResolvedValue({
        ...sal(9, 'Ajeno', 0),
        id_operacion: 8,
      });
      await expect(
        sincronizarSalidas(m(), 7, [{ id: 9, descripcion: 'X' }]),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});
