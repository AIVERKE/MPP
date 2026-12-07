import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  ParseIntPipe,
  UseGuards,
  Req,
  Query,
} from '@nestjs/common';
import { MAX_LIMIT_PROCEDIMIENTOS, ProcesosService } from './procesos.service';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
  ApiBearerAuth,
  ApiQuery,
} from '@nestjs/swagger';
import { DenySoloConsultorGuard } from '../auth/guards/deny-solo-consultor.guard';
import { CreateProcesoDto, UpdateProcesoDto } from './dto/proceso.dto';
import {
  CambiarEstadoProcedimientoDto,
  CreateProcedimientoDto,
  UpdateProcedimientoDto,
} from './dto/procedimiento.dto';
import {
  CreateCargoProcesoDto,
  UpdateCargoProcesoDto,
} from './dto/cargo-proceso.dto';
import {
  type RequestConUsuario,
  usuarioIdDe,
} from '../auth/interfaces/request-con-usuario';

@ApiTags('Procesos')
@Controller('procesos')
export class ProcesosController {
  constructor(private readonly service: ProcesosService) {}

  // --- Procesos ---

  @ApiBearerAuth()
  @UseGuards(DenySoloConsultorGuard)
  @Post('procesos')
  @ApiOperation({ summary: 'Crear un nuevo proceso' })
  @ApiResponse({ status: 201, description: 'Proceso creado exitosamente.' })
  @ApiResponse({ status: 400, description: 'Datos inválidos.' })
  createProceso(
    @Body() createDto: CreateProcesoDto,
    @Req() req: RequestConUsuario,
  ) {
    return this.service.createProceso(createDto, usuarioIdDe(req));
  }

  @Get('procesos')
  @ApiOperation({ summary: 'Listar todos los procesos' })
  @ApiResponse({
    status: 200,
    description: 'Lista de procesos obtenida exitosamente.',
  })
  findAllProcesos() {
    return this.service.findAllProcesos();
  }

  @Get('procesos/:id')
  @ApiOperation({ summary: 'Obtener un proceso por ID' })
  @ApiParam({ name: 'id', description: 'ID del proceso' })
  @ApiResponse({ status: 200, description: 'Proceso encontrado.' })
  @ApiResponse({ status: 404, description: 'Proceso no encontrado.' })
  findOneProceso(@Param('id', ParseIntPipe) id: number) {
    return this.service.findOneProceso(id);
  }

  @ApiBearerAuth()
  @UseGuards(DenySoloConsultorGuard)
  @Patch('procesos/:id')
  @ApiOperation({ summary: 'Actualizar un proceso por ID' })
  @ApiParam({ name: 'id', description: 'ID del proceso' })
  @ApiResponse({
    status: 200,
    description: 'Proceso actualizado exitosamente.',
  })
  @ApiResponse({ status: 404, description: 'Proceso no encontrado.' })
  updateProceso(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateDto: UpdateProcesoDto,
    @Req() req: RequestConUsuario,
  ) {
    return this.service.updateProceso(id, updateDto, usuarioIdDe(req));
  }

  @ApiBearerAuth()
  @UseGuards(DenySoloConsultorGuard)
  @Delete('procesos/:id')
  @ApiOperation({ summary: 'Eliminar un proceso (Borrado lógico)' })
  @ApiParam({ name: 'id', description: 'ID del proceso' })
  @ApiResponse({ status: 200, description: 'Proceso eliminado exitosamente.' })
  @ApiResponse({ status: 404, description: 'Proceso no encontrado.' })
  removeProceso(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: RequestConUsuario,
  ) {
    return this.service.removeProceso(id, usuarioIdDe(req));
  }

  // --- Procedimientos ---

  @ApiBearerAuth()
  @UseGuards(DenySoloConsultorGuard)
  @Post('procedimientos')
  @ApiOperation({ summary: 'Crear un nuevo procedimiento' })
  @ApiResponse({
    status: 201,
    description: 'Procedimiento creado exitosamente.',
  })
  @ApiResponse({ status: 400, description: 'Datos inválidos.' })
  createProcedimiento(
    @Body() createDto: CreateProcedimientoDto,
    @Req() req: RequestConUsuario,
  ) {
    return this.service.createProcedimiento(createDto, usuarioIdDe(req));
  }

  @ApiBearerAuth()
  @Get('procedimientos')
  @ApiOperation({
    summary: 'Listar procedimientos (Consultor: solo publicados)',
  })
  @ApiQuery({ name: 'q', required: false, type: String })
  @ApiQuery({ name: 'id_unidad', required: false, type: Number })
  @ApiQuery({ name: 'tipo_proceso', required: false, type: String })
  @ApiQuery({
    name: 'page',
    required: false,
    type: Number,
    description:
      'Con page o limit la respuesta es { data, total, page, limit }',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    description: `Máximo ${MAX_LIMIT_PROCEDIMIENTOS}. Sin page ni limit se devuelve el array completo`,
  })
  @ApiResponse({
    status: 200,
    description: 'Lista de procedimientos obtenida exitosamente.',
  })
  findAllProcedimientos(
    @Req() req: RequestConUsuario,
    @Query('q') q?: string,
    @Query('id_unidad', new ParseIntPipe({ optional: true }))
    id_unidad?: number,
    @Query('tipo_proceso') tipo_proceso?: string,
    @Query('page', new ParseIntPipe({ optional: true })) page?: number,
    @Query('limit', new ParseIntPipe({ optional: true })) limit?: number,
  ) {
    return this.service.findAllProcedimientos(usuarioIdDe(req), {
      q,
      id_unidad,
      tipo_proceso,
      page,
      limit,
    });
  }

  @ApiBearerAuth()
  @Get('procedimientos/:id/versiones')
  @ApiOperation({
    summary: 'Obtener historial de versiones de un procedimiento',
  })
  @ApiParam({ name: 'id', description: 'ID del procedimiento' })
  @ApiResponse({
    status: 200,
    description: 'Historial de versiones del procedimiento.',
  })
  @ApiResponse({ status: 404, description: 'Procedimiento no encontrado.' })
  findHistorialVersionesProcedimiento(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: RequestConUsuario,
    @Query('page', new ParseIntPipe({ optional: true })) page?: number,
    @Query('limit', new ParseIntPipe({ optional: true })) limit?: number,
  ) {
    return this.service.findHistorialVersionesProcedimiento(
      id,
      { page, limit },
      usuarioIdDe(req),
    );
  }

  @ApiBearerAuth()
  @Get('procedimientos/:id')
  @ApiOperation({ summary: 'Obtener un procedimiento por ID' })
  @ApiParam({ name: 'id', description: 'ID del procedimiento' })
  @ApiResponse({ status: 200, description: 'Procedimiento encontrado.' })
  @ApiResponse({ status: 404, description: 'Procedimiento no encontrado.' })
  findOneProcedimiento(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: RequestConUsuario,
  ) {
    return this.service.findOneProcedimiento(id, usuarioIdDe(req));
  }

  @ApiBearerAuth()
  @UseGuards(DenySoloConsultorGuard)
  @Patch('procedimientos/:id')
  @ApiOperation({ summary: 'Actualizar un procedimiento por ID' })
  @ApiParam({ name: 'id', description: 'ID del procedimiento' })
  @ApiResponse({
    status: 200,
    description: 'Procedimiento actualizado exitosamente.',
  })
  @ApiResponse({ status: 404, description: 'Procedimiento no encontrado.' })
  updateProcedimiento(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateDto: UpdateProcedimientoDto,
    @Req() req: RequestConUsuario,
  ) {
    return this.service.updateProcedimiento(id, updateDto, usuarioIdDe(req));
  }

  @ApiBearerAuth()
  @UseGuards(DenySoloConsultorGuard)
  @Patch('procedimientos/:id/estado')
  @ApiOperation({
    summary: 'Cambiar el estado de versión de un procedimiento',
    description:
      'Borrador→En revisión: Elaborador con alcance. En revisión→Borrador: ' +
      'Validador de Planificación, o Técnico con alcance. En revisión→Aprobado: ' +
      'Validador Técnico con alcance, distinto del elaborador. Super admin: ' +
      'cualquier transición salvo aprobar lo que elaboró.',
  })
  @ApiParam({ name: 'id', description: 'ID del procedimiento' })
  @ApiResponse({ status: 200, description: 'Estado actualizado.' })
  @ApiResponse({
    status: 403,
    description: 'Sin rol o alcance para esa transición.',
  })
  @ApiResponse({
    status: 409,
    description: 'Transición no permitida desde el estado actual.',
  })
  cambiarEstadoProcedimiento(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CambiarEstadoProcedimientoDto,
    @Req() req: RequestConUsuario,
  ) {
    return this.service.cambiarEstado(id, dto, usuarioIdDe(req));
  }

  @ApiBearerAuth()
  @Get('procedimientos/:id/transiciones')
  @ApiOperation({
    summary:
      'Estados a los que el usuario actual puede llevar el procedimiento',
  })
  @ApiParam({ name: 'id', description: 'ID del procedimiento' })
  transicionesProcedimiento(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: RequestConUsuario,
  ) {
    return this.service.transicionesDisponibles(id, usuarioIdDe(req));
  }

  @ApiBearerAuth()
  @UseGuards(DenySoloConsultorGuard)
  @Post('procedimientos/:id/nueva-version')
  @ApiOperation({
    summary: 'Crear una nueva versión (Borrador) de un procedimiento publicado',
    description:
      'Copia cabecera, flujo y recursos del procedimiento Aprobado/Renovado. ' +
      'Elaborador con alcance o Super admin.',
  })
  @ApiParam({ name: 'id', description: 'ID del procedimiento publicado' })
  @ApiResponse({ status: 201, description: 'Nueva versión creada.' })
  @ApiResponse({
    status: 409,
    description: 'No está publicado o ya hay una versión en curso.',
  })
  crearNuevaVersion(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: RequestConUsuario,
  ) {
    return this.service.crearNuevaVersion(id, usuarioIdDe(req));
  }

  @ApiBearerAuth()
  @UseGuards(DenySoloConsultorGuard)
  @Delete('procedimientos/:id')
  @ApiOperation({ summary: 'Eliminar un procedimiento (Borrado lógico)' })
  @ApiParam({ name: 'id', description: 'ID del procedimiento' })
  @ApiResponse({
    status: 200,
    description: 'Procedimiento eliminado exitosamente.',
  })
  @ApiResponse({ status: 404, description: 'Procedimiento no encontrado.' })
  removeProcedimiento(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: RequestConUsuario,
  ) {
    return this.service.removeProcedimiento(id, usuarioIdDe(req));
  }

  // --- CargoProcesos (Relaciones) ---

  @ApiBearerAuth()
  @UseGuards(DenySoloConsultorGuard)
  @Post('cargo-procesos')
  @ApiOperation({ summary: 'Crear una nueva relación Cargo-Proceso' })
  @ApiResponse({ status: 201, description: 'Relación creada exitosamente.' })
  createCargoProceso(
    @Body() createDto: CreateCargoProcesoDto,
    @Req() req: RequestConUsuario,
  ) {
    return this.service.createCargoProceso(createDto, usuarioIdDe(req));
  }

  @Get('cargo-procesos')
  @ApiOperation({ summary: 'Listar todas las relaciones Cargo-Proceso' })
  findAllCargoProcesos() {
    return this.service.findAllCargoProcesos();
  }

  @Get('cargo-procesos/:id')
  @ApiOperation({ summary: 'Obtener una relación Cargo-Proceso por ID' })
  @ApiParam({ name: 'id', description: 'ID de la relación' })
  findOneCargoProceso(@Param('id', ParseIntPipe) id: number) {
    return this.service.findOneCargoProceso(id);
  }

  @ApiBearerAuth()
  @UseGuards(DenySoloConsultorGuard)
  @Patch('cargo-procesos/:id')
  @ApiOperation({ summary: 'Actualizar una relación Cargo-Proceso por ID' })
  @ApiParam({ name: 'id', description: 'ID de la relación' })
  updateCargoProceso(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateDto: UpdateCargoProcesoDto,
    @Req() req: RequestConUsuario,
  ) {
    return this.service.updateCargoProceso(id, updateDto, usuarioIdDe(req));
  }

  @ApiBearerAuth()
  @UseGuards(DenySoloConsultorGuard)
  @Delete('cargo-procesos/:id')
  @ApiOperation({
    summary: 'Eliminar una relación Cargo-Proceso (Borrado lógico)',
  })
  @ApiParam({ name: 'id', description: 'ID de la relación' })
  removeCargoProceso(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: RequestConUsuario,
  ) {
    return this.service.removeCargoProceso(id, usuarioIdDe(req));
  }
}
