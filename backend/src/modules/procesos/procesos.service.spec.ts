import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { ProcesosService } from './procesos.service';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Proceso } from './entities/proceso.entity';
import { Procedimiento } from './entities/procedimiento.entity';
import { CargoProceso } from './entities/cargo-proceso.entity';
import { Unidad } from '../estructura-organizacional/entities/unidad.entity';
import { Cargo } from '../estructura-organizacional/entities/cargo.entity';
import { AuditoriaService } from '../versiones/auditoria.service';
import { VersionesService } from '../versiones/versiones.service';
import { SeguridadService } from '../seguridad/seguridad.service';
import { ProcedimientoAccesoService } from './acceso/procedimiento-acceso.service';

const mockRepository = () => ({
  find: jest.fn(),
  findOne: jest.fn(),
  findBy: jest.fn(),
  exists: jest.fn().mockResolvedValue(true),
  create: jest.fn((dto: object) => ({ ...dto })),
  save: jest.fn(),
  softRemove: jest.fn(),
});

describe('ProcesosService', () => {
  let service: ProcesosService;
  let procedimientoRepository: ReturnType<typeof mockRepository>;
  let auditoria: { registrarCambio: jest.Mock; findAll: jest.Mock };
  let acceso: Record<string, jest.Mock>;

  const procedimientoBase = {
    id_procedimiento: 1,
    id_proceso: 1,
    codigo: 'P-001',
    nombre: 'Test',
    objetivos: 'Obj',
    estado: 'Borrador',
    estado_version: 'Borrador' as const,
    version: null,
    id_elaborador: 1,
    instalaciones: [{ id_unidad: 10 }],
  } as unknown as Procedimiento;

  const managerRepo = { findOne: jest.fn(), save: jest.fn() };
  const manager = {
    save: jest.fn(),
    findOne: jest.fn(),
    update: jest.fn(),
    exists: jest.fn(),
    getRepository: jest.fn().mockReturnValue(managerRepo),
  };
  const dataSource = {
    transaction: jest.fn((cb: (m: typeof manager) => unknown) => cb(manager)),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    procedimientoRepository = mockRepository();
    auditoria = {
      registrarCambio: jest.fn().mockResolvedValue({}),
      findAll: jest.fn(),
    };
    acceso = {
      roles: jest.fn().mockResolvedValue(['Elaborador']),
      unidadesDeProceso: jest.fn().mockResolvedValue([10]),
      cargar: jest.fn(),
      assertPuedeCrearProcedimiento: jest.fn().mockResolvedValue(undefined),
      assertPuedeEditarContenido: jest.fn().mockResolvedValue(undefined),
      assertPuedeTransicionar: jest.fn().mockResolvedValue(undefined),
      assertPuedeCrearVersion: jest.fn().mockResolvedValue(undefined),
    };
    manager.save.mockImplementation((e: object) => Promise.resolve(e));
    manager.findOne.mockResolvedValue({ ...procedimientoBase });
    managerRepo.findOne.mockResolvedValue({ ...procedimientoBase });
    managerRepo.save.mockImplementation((e: object) => Promise.resolve(e));

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ProcesosService,
        VersionesService,
        { provide: getRepositoryToken(Proceso), useValue: mockRepository() },
        {
          provide: getRepositoryToken(Procedimiento),
          useValue: procedimientoRepository,
        },
        {
          provide: getRepositoryToken(CargoProceso),
          useValue: mockRepository(),
        },
        { provide: getRepositoryToken(Unidad), useValue: mockRepository() },
        { provide: getRepositoryToken(Cargo), useValue: mockRepository() },
        { provide: AuditoriaService, useValue: auditoria },
        { provide: SeguridadService, useValue: {} },
        { provide: ProcedimientoAccesoService, useValue: acceso },
        { provide: DataSource, useValue: dataSource },
      ],
    }).compile();

    service = module.get<ProcesosService>(ProcesosService);
    jest
      .spyOn(service, 'findOneProcedimiento')
      .mockResolvedValue({ ...procedimientoBase });
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('createProcedimiento', () => {
    it('crea siempre en Borrador aunque se pida otro estado', async () => {
      procedimientoRepository.findOne.mockResolvedValue(null);
      await service.createProcedimiento(
        {
          id_proceso: 1,
          nombre: 'Nuevo',
          estado_version: 'Aprobado',
        } as never,
        5,
      );
      const [guardado] = manager.save.mock.calls[0] as [Procedimiento];
      expect(guardado.estado_version).toBe('Borrador');
      expect(guardado.version).toBeUndefined();
      expect(guardado.id_elaborador).toBe(5);
      expect(acceso.assertPuedeCrearProcedimiento).toHaveBeenCalledWith(
        5,
        [10],
      );
    });
  });

  describe('updateProcedimiento', () => {
    it('rechaza cambiar estado y contenido en la misma petición', async () => {
      await expect(
        service.updateProcedimiento(
          1,
          { estado_version: 'En revisión', nombre: 'Otro' },
          5,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(manager.save).not.toHaveBeenCalled();
    });

    it('un estado distinto sin cambios de contenido es un cambio de estado', async () => {
      const spy = jest
        .spyOn(service, 'cambiarEstado')
        .mockResolvedValue({ ...procedimientoBase });
      await service.updateProcedimiento(
        1,
        // Lo que envía la cabecera: todo el formulario, con valores iguales.
        { estado_version: 'En revisión', nombre: 'Test', objetivos: 'Obj' },
        5,
      );
      expect(spy).toHaveBeenCalledWith(
        1,
        { estado_version: 'En revisión', motivo_cambio: undefined },
        5,
      );
    });

    it('sin cambios reales no escribe ni audita', async () => {
      await service.updateProcedimiento(
        1,
        { nombre: 'Test', estado_version: 'Borrador', estado: 'X' },
        5,
      );
      expect(dataSource.transaction).not.toHaveBeenCalled();
      expect(auditoria.registrarCambio).not.toHaveBeenCalled();
    });

    it('editar contenido comprueba permisos dentro de la transacción', async () => {
      await service.updateProcedimiento(1, { nombre: 'Nuevo nombre' }, 5);
      expect(acceso.assertPuedeEditarContenido).toHaveBeenCalledWith(5, 1, {
        m: manager,
        unidadesNuevas: undefined,
      });
      expect(manager.save).toHaveBeenCalledWith(
        expect.objectContaining({ nombre: 'Nuevo nombre' }),
      );
    });

    it('cambiar las instalaciones exige alcance sobre las nuevas', async () => {
      const unidadRepo = service['unidadRepository'] as unknown as ReturnType<
        typeof mockRepository
      >;
      unidadRepo.findBy.mockResolvedValue([{ id_unidad: 20 }]);
      await service.updateProcedimiento(1, { id_instalaciones: [20] }, 5);
      expect(acceso.assertPuedeEditarContenido).toHaveBeenCalledWith(5, 1, {
        m: manager,
        unidadesNuevas: [20],
      });
    });

    it('no guarda si el procedimiento no es editable', async () => {
      acceso.assertPuedeEditarContenido.mockRejectedValue(
        new ConflictException('Aprobado'),
      );
      await expect(
        service.updateProcedimiento(1, { nombre: 'X' }, 5),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(manager.save).not.toHaveBeenCalled();
    });
  });

  describe('cambiarEstado', () => {
    beforeEach(() => {
      acceso.cargar.mockResolvedValue([
        {
          id_procedimiento: 1,
          estado_version: 'En revisión',
          id_elaborador: 1,
          unidades: [10],
        },
      ]);
      manager.findOne.mockResolvedValue({
        ...procedimientoBase,
        estado_version: 'En revisión',
      });
    });

    it('bloquea la fila y valida la transición', async () => {
      await service.cambiarEstado(1, { estado_version: 'Aprobado' }, 9);
      expect(acceso.cargar).toHaveBeenCalledWith([1], manager, 'FOR UPDATE');
      expect(acceso.assertPuedeTransicionar).toHaveBeenCalledWith(
        9,
        expect.objectContaining({ estado_version: 'En revisión' }),
        'Aprobado',
      );
    });

    it('al aprobar asigna la versión y registra CAMBIO_ESTADO y VERSION', async () => {
      await service.cambiarEstado(
        1,
        { estado_version: 'Aprobado', motivo_cambio: 'OK' },
        9,
      );
      expect(manager.update).toHaveBeenCalledWith(
        Procedimiento,
        { id_procedimiento: 1 },
        { estado: 'Aprobado', version: '1.0' },
      );
      const acciones = auditoria.registrarCambio.mock.calls.map(
        (c: unknown[]) => c[2],
      );
      expect(acciones).toEqual(
        expect.arrayContaining(['CAMBIO_ESTADO', 'VERSION']),
      );
    });

    it('devolver a Borrador no cambia la versión', async () => {
      await service.cambiarEstado(1, { estado_version: 'Borrador' }, 9);
      expect(manager.update).toHaveBeenCalledWith(
        Procedimiento,
        { id_procedimiento: 1 },
        { estado: 'Borrador' },
      );
      const acciones = auditoria.registrarCambio.mock.calls.map(
        (c: unknown[]) => c[2],
      );
      expect(acciones).not.toContain('VERSION');
    });

    it('si ya está en ese estado no hace nada', async () => {
      await service.cambiarEstado(1, { estado_version: 'En revisión' }, 9);
      expect(acceso.assertPuedeTransicionar).not.toHaveBeenCalled();
      expect(auditoria.registrarCambio).not.toHaveBeenCalled();
    });

    it('si la transición no se permite no escribe nada', async () => {
      acceso.assertPuedeTransicionar.mockRejectedValue(
        new ConflictException('no'),
      );
      await expect(
        service.cambiarEstado(1, { estado_version: 'Aprobado' }, 9),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(manager.update).not.toHaveBeenCalled();
      expect(auditoria.registrarCambio).not.toHaveBeenCalled();
    });
  });

  describe('crearNuevaVersion', () => {
    it('409 si ya existe la versión en curso', async () => {
      acceso.cargar.mockResolvedValue([
        {
          id_procedimiento: 1,
          estado_version: 'Aprobado',
          id_elaborador: 1,
          unidades: [10],
        },
      ]);
      manager.findOne.mockResolvedValue({
        ...procedimientoBase,
        estado_version: 'Aprobado',
        version: '1.0',
      });
      manager.exists.mockResolvedValue(true);

      await expect(service.crearNuevaVersion(1, 5)).rejects.toThrow(
        /P-001-v1\.1/,
      );
      expect(acceso.assertPuedeCrearVersion).toHaveBeenCalled();
    });
  });

  describe('removeProcedimiento', () => {
    it('no borra si el procedimiento no es editable', async () => {
      acceso.assertPuedeEditarContenido.mockRejectedValue(
        new ConflictException('Aprobado'),
      );
      await expect(service.removeProcedimiento(1, 5)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(auditoria.registrarCambio).not.toHaveBeenCalled();
    });
  });
  describe('findAllProcedimientos', () => {
    let qb: Record<string, jest.Mock>;

    beforeEach(() => {
      qb = {};
      for (const m of [
        'leftJoinAndSelect',
        'orderBy',
        'andWhere',
        'skip',
        'take',
      ]) {
        qb[m] = jest.fn().mockReturnValue(qb);
      }
      qb.getMany = jest.fn().mockResolvedValue([procedimientoBase]);
      qb.getManyAndCount = jest
        .fn()
        .mockResolvedValue([[procedimientoBase], 31]);
      (
        procedimientoRepository as unknown as { createQueryBuilder: jest.Mock }
      ).createQueryBuilder = jest.fn().mockReturnValue(qb);
    });

    it('sin page ni limit devuelve el array completo', async () => {
      const result = await service.findAllProcedimientos(undefined, {});
      expect(result).toEqual([procedimientoBase]);
      expect(qb.take).not.toHaveBeenCalled();
    });

    it('con page y limit devuelve una página', async () => {
      const result = await service.findAllProcedimientos(undefined, {
        page: 2,
        limit: 10,
      });
      expect(result).toEqual({
        data: [procedimientoBase],
        total: 31,
        page: 2,
        limit: 10,
      });
      expect(qb.skip).toHaveBeenCalledWith(10);
      expect(qb.take).toHaveBeenCalledWith(10);
    });

    it('limita el tamaño de página a 100', async () => {
      await service.findAllProcedimientos(undefined, { limit: 5000 });
      expect(qb.take).toHaveBeenCalledWith(100);
    });

    it('filtra en SQL y escapa los comodines de la búsqueda', async () => {
      await service.findAllProcedimientos(undefined, {
        q: '50%_a',
        tipo_proceso: 'Apoyo',
      });
      expect(qb.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('ILIKE :q'),
        { q: '%50\\%\\_a%' },
      );
      expect(qb.andWhere).toHaveBeenCalledWith('proceso.tipo_proceso = :tipo', {
        tipo: 'Apoyo',
      });
    });
  });
});
