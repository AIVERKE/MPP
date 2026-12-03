import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { EstructuraOrganizacionalService } from './estructura-organizacional.service';
import { Unidad } from './entities/unidad.entity';
import { Cargo } from './entities/cargo.entity';
import { Instalacion } from './entities/instalacion.entity';

describe('EstructuraOrganizacionalService', () => {
  let service: EstructuraOrganizacionalService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        EstructuraOrganizacionalService,
        { provide: getRepositoryToken(Unidad), useValue: {} },
        { provide: getRepositoryToken(Cargo), useValue: {} },
        { provide: getRepositoryToken(Instalacion), useValue: {} },
      ],
    }).compile();

    service = module.get<EstructuraOrganizacionalService>(
      EstructuraOrganizacionalService,
    );
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
