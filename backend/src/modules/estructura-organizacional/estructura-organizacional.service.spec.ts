import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { EstructuraOrganizacionalService } from './estructura-organizacional.service';
import { Unidad } from './entities/unidad.entity';
import { Cargo } from './entities/cargo.entity';
import { Instalacion } from './entities/instalacion.entity';
import { AuditoriaService } from '../versiones/auditoria.service';

describe('EstructuraOrganizacionalService', () => {
  let service: EstructuraOrganizacionalService;
  let unidadRepo: { findOne: jest.Mock; target: typeof Unidad };
  let auditoria: { registrarCambio: jest.Mock };
  let manager: { getRepository: jest.Mock };
  let unidadGuardada: Unidad;

  beforeEach(async () => {
    unidadGuardada = {
      id_unidad: 4,
      nombre: 'Unidad nueva',
      cargos: [],
    } as unknown as Unidad;
    unidadRepo = {
      findOne: jest.fn(() =>
        Promise.resolve({ id_unidad: 4, nombre: 'Unidad vieja', cargos: [] }),
      ),
      target: Unidad,
    };
    auditoria = { registrarCambio: jest.fn() };
    manager = {
      getRepository: jest.fn(() => ({
        save: (u: Unidad) => Promise.resolve(u),
        softRemove: jest.fn(),
        findOne: () => Promise.resolve(unidadGuardada),
      })),
    };
    const dataSource = {
      transaction: jest.fn((cb: (m: EntityManager) => Promise<unknown>) =>
        cb(manager as unknown as EntityManager),
      ),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        EstructuraOrganizacionalService,
        { provide: getRepositoryToken(Unidad), useValue: unidadRepo },
        { provide: getRepositoryToken(Cargo), useValue: {} },
        { provide: getRepositoryToken(Instalacion), useValue: {} },
        { provide: DataSource, useValue: dataSource },
        { provide: AuditoriaService, useValue: auditoria },
      ],
    }).compile();

    service = module.get<EstructuraOrganizacionalService>(
      EstructuraOrganizacionalService,
    );
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('audita la modificación de una unidad con el estado anterior y el usuario', async () => {
    await service.updateUnidad(4, { nombre: 'Unidad nueva' }, 9);

    expect(auditoria.registrarCambio).toHaveBeenCalledWith(
      'Unidad',
      4,
      'UPDATE',
      expect.objectContaining({ nombre: 'Unidad vieja' }),
      unidadGuardada,
      9,
      undefined,
      manager,
    );
  });

  it('audita el borrado lógico de una unidad', async () => {
    await service.removeUnidad(4, 9);

    expect(auditoria.registrarCambio).toHaveBeenCalledWith(
      'Unidad',
      4,
      'DELETE',
      expect.objectContaining({ nombre: 'Unidad vieja' }),
      null,
      9,
      undefined,
      manager,
    );
  });
});
