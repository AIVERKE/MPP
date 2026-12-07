import {
  Controller,
  Get,
  Query,
  Param,
  ParseIntPipe,
  UseGuards,
  Req,
  ForbiddenException,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiQuery,
  ApiParam,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { AuditoriaService } from './auditoria.service';
import { AuditoriaCambiosResponseDto } from './dto/auditoria-cambios-response.dto';
import { PaginatedAuditoriaResponseDto } from './dto/paginated-auditoria.dto';
import { SeguridadService } from '../seguridad/seguridad.service';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { ROLES_MPP } from '../seguridad/roles.constants';
import {
  type RequestConUsuario,
  usuarioIdDe,
} from '../auth/interfaces/request-con-usuario';

@ApiTags('Auditoría de Cambios')
// La auditoría interna es solo para Super admin (el historial de versiones
// de un procedimiento se consulta vía GET /procesos/procedimientos/:id/versiones).
@UseGuards(RolesGuard)
@Roles(ROLES_MPP.SUPER_ADMIN)
@Controller('versiones')
export class VersionesController {
  constructor(
    private readonly auditoriaService: AuditoriaService,
    private readonly seguridadService: SeguridadService,
  ) {}

  @Get()
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Listar registros de auditoría',
    description:
      'Consultor solo puede ver accion=VERSION de procedimientos publicados (vía endpoint de procedimiento). El listado general se deniega.',
  })
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 20 })
  @ApiQuery({
    name: 'tabla_afectada',
    required: false,
    type: String,
    example: 'Procedimiento',
  })
  @ApiQuery({
    name: 'accion',
    required: false,
    enum: ['CREATE', 'UPDATE', 'DELETE', 'VERSION'],
  })
  @ApiQuery({
    name: 'fecha_desde',
    required: false,
    type: String,
    example: '2024-01-01',
  })
  @ApiQuery({
    name: 'fecha_hasta',
    required: false,
    type: String,
    example: '2024-12-31',
  })
  @ApiQuery({ name: 'id_usuario', required: false, type: Number })
  @ApiQuery({
    name: 'id_registro_original',
    required: false,
    type: Number,
    example: 10,
  })
  @ApiResponse({
    status: 200,
    description: 'Lista paginada de registros.',
    type: PaginatedAuditoriaResponseDto,
  })
  @ApiResponse({
    status: 400,
    description: 'Parámetros de consulta inválidos.',
  })
  async findAll(
    @Req() req: RequestConUsuario,
    @Query('page', new ParseIntPipe({ optional: true })) page?: number,
    @Query('limit', new ParseIntPipe({ optional: true })) limit?: number,
    @Query('tabla_afectada') tablaAfectada?: string,
    @Query('accion') accion?: string,
    @Query('fecha_desde') fechaDesde?: string,
    @Query('fecha_hasta') fechaHasta?: string,
    @Query('id_usuario', new ParseIntPipe({ optional: true }))
    idUsuario?: number,
    @Query('id_registro_original', new ParseIntPipe({ optional: true }))
    idRegistroOriginal?: number,
  ) {
    const userId = usuarioIdDe(req);
    if (await this.seguridadService.esUsuarioSoloConsultor(userId)) {
      throw new ForbiddenException(
        'El rol Consultor no puede consultar la auditoría interna; use el historial de versiones del procedimiento',
      );
    }

    return this.auditoriaService.findAll({
      page,
      limit,
      tablaAfectada,
      accion,
      fechaDesde,
      fechaHasta,
      idUsuario,
      idRegistroOriginal,
    });
  }

  @Get(':id')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Obtener un registro de auditoría por ID' })
  @ApiParam({
    name: 'id',
    type: Number,
    description: 'ID del registro de auditoría',
  })
  @ApiResponse({
    status: 200,
    description: 'Registro encontrado.',
    type: AuditoriaCambiosResponseDto,
  })
  @ApiResponse({
    status: 404,
    description: 'Registro de auditoría con ID {id} no encontrado.',
  })
  async findOne(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: RequestConUsuario,
  ) {
    const userId = usuarioIdDe(req);
    if (await this.seguridadService.esUsuarioSoloConsultor(userId)) {
      throw new ForbiddenException(
        'El rol Consultor no puede consultar la auditoría interna',
      );
    }
    return this.auditoriaService.findOne(id);
  }
}
