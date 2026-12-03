import { Test, TestingModule } from '@nestjs/testing';
import { EstructuraOrganizacionalController } from './estructura-organizacional.controller';
import { EstructuraOrganizacionalService } from './estructura-organizacional.service';
import { SeguridadService } from '../seguridad/seguridad.service';

describe('EstructuraOrganizacionalController', () => {
  let controller: EstructuraOrganizacionalController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [EstructuraOrganizacionalController],
      providers: [
        { provide: EstructuraOrganizacionalService, useValue: {} },
        // RolesGuard (mutaciones solo Super admin) depende de SeguridadService.
        { provide: SeguridadService, useValue: {} },
      ],
    }).compile();

    controller = module.get<EstructuraOrganizacionalController>(
      EstructuraOrganizacionalController,
    );
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
