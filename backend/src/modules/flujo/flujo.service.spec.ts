import { Test, TestingModule } from '@nestjs/testing';
import {
  ForbiddenException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { FlujoService } from './flujo.service';
import { CreateFiguraDto } from './dto/figura.dto';
import { Operacion } from './entities/operacion.entity';
import { Actividad } from './entities/actividad.entity';
import { Accion } from './entities/accion.entity';
import { Figura } from './entities/figura.entity';
import { OperacionCargo } from './entities/operacion-cargo.entity';
import { Tarea } from './entities/tarea.entity';
import { CondicionTarea } from './entities/condicion-tarea.entity';
import { Procedimiento } from '../procesos/entities/procedimiento.entity';
import { Cargo } from '../estructura-organizacional/entities/cargo.entity';
import { AuditoriaService } from '../versiones/auditoria.service';
import { SeguridadService } from '../seguridad/seguridad.service';
import { ProcedimientoAccesoService } from '../procesos/acceso/procedimiento-acceso.service';

const mockRepository = (target: unknown) => ({
  target,
  find: jest.fn(),
  findOne: jest.fn(),
  count: jest.fn().mockResolvedValue(0),
  create: jest.fn((dto: object) => ({ ...dto })),
  save: jest.fn(),
  softRemove: jest.fn(),
  query: jest.fn(),
});

type RepoMock = ReturnType<typeof mockRepository>;

const mockAuditoriaService = () => ({
  registrarCambio: jest.fn(),
});

const mockSeguridadService = () => ({
  esSoloConsultor: jest.fn(),
});

describe('FlujoService', () => {
  let service: FlujoService;
  let figuraRepo: RepoMock;
  let accionRepo: RepoMock;
  let operacionRepo: RepoMock;
  let operacionCargoRepo: RepoMock;
  let tareaRepo: RepoMock;
  let condicionRepo: RepoMock;
  let cargoRepo: RepoMock;
  let auditoria: ReturnType<typeof mockAuditoriaService>;
  let acceso: {
    assertPuedeEditarFlujo: jest.Mock;
    assertPuedeEditarContenido: jest.Mock;
  };
  /** Manager de la transacción: devuelve el mismo mock de cada repositorio. */
  let manager: { getRepository: jest.Mock };

  beforeEach(async () => {
    const repos = [
      Operacion,
      Actividad,
      Accion,
      Figura,
      OperacionCargo,
      Tarea,
      CondicionTarea,
      Procedimiento,
      Cargo,
    ].map((entidad) => [entidad, mockRepository(entidad)] as const);
    const repoDe = new Map<unknown, RepoMock>(repos);
    figuraRepo = repoDe.get(Figura)!;
    accionRepo = repoDe.get(Accion)!;
    operacionRepo = repoDe.get(Operacion)!;
    operacionCargoRepo = repoDe.get(OperacionCargo)!;
    tareaRepo = repoDe.get(Tarea)!;
    condicionRepo = repoDe.get(CondicionTarea)!;
    cargoRepo = repoDe.get(Cargo)!;
    auditoria = mockAuditoriaService();
    acceso = {
      assertPuedeEditarFlujo: jest.fn().mockResolvedValue(undefined),
      assertPuedeEditarContenido: jest.fn().mockResolvedValue(undefined),
    };
    manager = { getRepository: jest.fn((target) => repoDe.get(target)) };
    const dataSource = {
      transaction: jest.fn((cb: (m: unknown) => unknown) => cb(manager)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FlujoService,
        ...repos.map(([entidad, repo]) => ({
          provide: getRepositoryToken(entidad),
          useValue: repo,
        })),
        { provide: AuditoriaService, useValue: auditoria },
        { provide: SeguridadService, useValue: mockSeguridadService() },
        { provide: DataSource, useValue: dataSource },
        { provide: ProcedimientoAccesoService, useValue: acceso },
      ],
    }).compile();

    service = module.get<FlujoService>(FlujoService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('figuras', () => {
    it('creates additional figura with es_oficial false', async () => {
      const created = {
        id_figura: 10,
        nombre: 'Mi círculo',
        codigo: 'circulo',
        es_oficial: false,
      };
      figuraRepo.create.mockReturnValue(created);
      figuraRepo.save.mockResolvedValue(created);
      figuraRepo.findOne.mockResolvedValue(created);

      const result = await service.createFigura({
        nombre: 'Mi círculo',
        codigo: 'circulo',
      });

      expect(figuraRepo.create).toHaveBeenCalledWith({
        nombre: 'Mi círculo',
        codigo: 'circulo',
        es_oficial: false,
      });
      expect(result.es_oficial).toBe(false);
    });

    it('rejects unsupported codigo on create', async () => {
      await expect(
        service.createFigura({
          nombre: 'Inventada',
          codigo: 'estrella' as CreateFiguraDto['codigo'],
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(figuraRepo.save).not.toHaveBeenCalled();
    });

    it('blocks delete of official figuras', async () => {
      figuraRepo.findOne.mockResolvedValue({
        id_figura: 1,
        nombre: 'Círculo',
        codigo: 'circulo',
        es_oficial: true,
      });

      await expect(service.removeFigura(1)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(figuraRepo.softRemove).not.toHaveBeenCalled();
    });

    it('allows delete of non-official figuras', async () => {
      const extra = {
        id_figura: 20,
        nombre: 'Extra',
        codigo: 'rombo',
        es_oficial: false,
      };
      figuraRepo.findOne.mockResolvedValue(extra);
      figuraRepo.softRemove.mockResolvedValue(extra);

      await service.removeFigura(20);

      expect(figuraRepo.softRemove).toHaveBeenCalledWith(extra);
    });

    it('blocks changing codigo of official figuras', async () => {
      figuraRepo.findOne.mockResolvedValue({
        id_figura: 1,
        nombre: 'Círculo',
        codigo: 'circulo',
        es_oficial: true,
      });

      await expect(
        service.updateFigura(1, { codigo: 'rombo' }),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('operacion-cargos con unidad', () => {
    const dto = {
      id_operacion: 5,
      id_cargo: 7,
      id_unidad: 3,
      tipo_participacion: 'Responsable',
    };

    beforeEach(() => {
      operacionRepo.findOne.mockResolvedValue({ id_operaciones: 5 });
      cargoRepo.findOne.mockResolvedValue({ id_cargo: 7 });
    });

    it('guarda id_unidad cuando el cargo pertenece a la unidad', async () => {
      cargoRepo.query.mockResolvedValue([{ '?column?': 1 }]);
      operacionCargoRepo.create.mockReturnValue({ ...dto });
      operacionCargoRepo.save.mockResolvedValue({ id: 1, ...dto });
      operacionCargoRepo.findOne.mockResolvedValue({ id: 1, ...dto });

      const result = await service.createOperacionCargo(dto);

      expect(cargoRepo.query).toHaveBeenCalledWith(expect.any(String), [3, 7]);
      expect(operacionCargoRepo.create).toHaveBeenCalledWith(dto);
      expect(result.id_unidad).toBe(3);
    });

    it('rechaza un cargo que no pertenece a la unidad', async () => {
      cargoRepo.query.mockResolvedValue([]);

      await expect(service.createOperacionCargo(dto)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(operacionCargoRepo.save).not.toHaveBeenCalled();
    });

    it('no valida unidad cuando no se envía id_unidad', async () => {
      const sinUnidad = { ...dto, id_unidad: undefined };
      operacionCargoRepo.create.mockReturnValue(sinUnidad);
      operacionCargoRepo.save.mockResolvedValue({ id: 2, ...sinUnidad });
      operacionCargoRepo.findOne.mockResolvedValue({ id: 2, ...sinUnidad });

      await service.createOperacionCargo(sinUnidad);

      expect(cargoRepo.query).not.toHaveBeenCalled();
    });
  });

  describe('updates con FK (la relación cargada no pisa el id nuevo)', () => {
    it('updateTarea persiste el cambio de acción', async () => {
      const tarea = {
        id_tarea: 1,
        id_actividad: 10,
        id_accion: 1,
        actividad: { id_actividad: 10 },
        accion: { id_accion: 1 },
      };
      tareaRepo.findOne.mockResolvedValue(tarea);
      accionRepo.findOne.mockResolvedValue({ id_accion: 2 });
      tareaRepo.save.mockImplementation((t: object) => Promise.resolve(t));

      await service.updateTarea(1, { id_accion: 2 });

      const [[guardada]] = tareaRepo.save.mock.calls as Array<
        [Record<string, unknown>]
      >;
      expect(guardada.id_accion).toBe(2);
      // Sin la relación vieja, TypeORM usa la columna id_accion.
      expect(guardada).not.toHaveProperty('accion');
      // La actividad no cambia, su relación se conserva.
      expect(guardada.actividad).toEqual({ id_actividad: 10 });
    });

    it('guarda y audita dentro de la misma transacción', async () => {
      tareaRepo.findOne.mockResolvedValue({ id_tarea: 1, id_accion: 1 });
      accionRepo.findOne.mockResolvedValue({ id_accion: 2 });

      await service.updateTarea(1, { id_accion: 2 });

      const args = auditoria.registrarCambio.mock.calls[0] as unknown[];
      expect(args[args.length - 1]).toBe(manager);
    });
  });

  describe('permisos sobre el procedimiento (Fase 3)', () => {
    it('comprueba la actividad actual y la nueva dentro de la transacción', async () => {
      tareaRepo.findOne.mockResolvedValue({ id_tarea: 1, id_actividad: 10 });
      operacionRepo.findOne.mockResolvedValue({ id_operaciones: 1 });
      const actividadRepo = manager.getRepository(Actividad) as RepoMock;
      actividadRepo.findOne.mockResolvedValue({ id_actividad: 11 });

      await service.updateTarea(1, { id_actividad: 11 }, 7);

      expect(acceso.assertPuedeEditarFlujo).toHaveBeenCalledWith(
        7,
        'actividad',
        [10, 11],
        manager,
      );
    });

    it('no guarda nada si el procedimiento no se puede editar', async () => {
      tareaRepo.findOne.mockResolvedValue({ id_tarea: 1, id_actividad: 10 });
      accionRepo.findOne.mockResolvedValue({ id_accion: 2 });
      acceso.assertPuedeEditarFlujo.mockRejectedValue(
        new ConflictException('El procedimiento está "Aprobado"'),
      );

      await expect(
        service.updateTarea(1, { id_accion: 2 }, 7),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(tareaRepo.save).not.toHaveBeenCalled();
      expect(auditoria.registrarCambio).not.toHaveBeenCalled();
    });

    it('crear una operación comprueba su procedimiento', async () => {
      const procRepo = manager.getRepository(Procedimiento) as RepoMock;
      procRepo.findOne.mockResolvedValue({ id_procedimiento: 3 });
      operacionRepo.save.mockResolvedValue({ id_operaciones: 50 });
      operacionRepo.findOne.mockResolvedValue({ id_operaciones: 50 });

      await service.createOperacion(
        { id_procedimiento: 3, orden: 1 } as never,
        7,
      );

      expect(acceso.assertPuedeEditarContenido).toHaveBeenCalledWith(7, 3, {
        m: manager,
      });
    });
  });

  describe('borrados de catálogo en uso', () => {
    it('rechaza borrar una figura que usan acciones', async () => {
      figuraRepo.findOne.mockResolvedValue({
        id_figura: 20,
        es_oficial: false,
      });
      accionRepo.count.mockResolvedValue(3);

      await expect(service.removeFigura(20)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(figuraRepo.softRemove).not.toHaveBeenCalled();
    });

    it('rechaza borrar una acción que usan tareas', async () => {
      accionRepo.findOne.mockResolvedValue({ id_accion: 5 });
      tareaRepo.count.mockResolvedValue(1);

      await expect(service.removeAccion(5)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(accionRepo.softRemove).not.toHaveBeenCalled();
    });
  });

  describe('destinos de una condición', () => {
    const dto = {
      id_tarea: 1,
      tipo_condicion: 'if' as const,
      expresion_condicion: '¿Aprobado?',
    };

    it('rechaza que la tarea siguiente sea la propia tarea', async () => {
      tareaRepo.query.mockResolvedValue([{ id: 7 }]);

      await expect(
        service.createCondicion({ ...dto, id_tarea_siguiente_if: 1 }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(condicionRepo.save).not.toHaveBeenCalled();
    });

    it('rechaza un destino de otro procedimiento', async () => {
      tareaRepo.query
        .mockResolvedValueOnce([{ id: 7 }]) // procedimiento de la tarea
        .mockResolvedValueOnce([{ id: 8 }]); // procedimiento del destino

      await expect(
        service.createCondicion({ ...dto, id_tarea_siguiente_else: 2 }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(condicionRepo.save).not.toHaveBeenCalled();
    });

    it('acepta un destino del mismo procedimiento', async () => {
      tareaRepo.query.mockResolvedValue([{ id: 7 }]);
      condicionRepo.save.mockResolvedValue({ id_condicion: 3 });
      condicionRepo.findOne.mockResolvedValue({ id_condicion: 3 });

      await service.createCondicion({ ...dto, id_tarea_siguiente_if: 2 });

      expect(condicionRepo.save).toHaveBeenCalled();
    });
  });
});
