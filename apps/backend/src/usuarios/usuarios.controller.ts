import { Body, Controller, Get, HttpCode, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import type { SolicitudAutenticada } from '../auth/auth.types.js';
import { RequiereRoles, RolesGuard } from '../auth/roles.guard.js';
import { SesionGuard } from '../auth/sesion.guard.js';
import { ActualizarRolesDto, CambioEstadoDto, CrearUsuarioDto, ListarUsuariosDto } from './dto/usuarios.dto.js';
import { UsuariosService, type Actor } from './usuarios.service.js';

function actor(solicitud: SolicitudAutenticada): Actor {
  return { id: solicitud.usuario.id, direccionIp: solicitud.ip };
}

/** Gestión de cuentas. Solo para cuentas con el rol de administrador (§2.3, D-037). */
@Controller('usuarios')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador')
export class UsuariosController {
  constructor(private readonly usuarios: UsuariosService) {}

  @Get()
  listar(@Query() filtros: ListarUsuariosDto) {
    return this.usuarios.listar(filtros);
  }

  @Post()
  async crear(@Req() solicitud: SolicitudAutenticada, @Body() dto: CrearUsuarioDto) {
    return { usuario: await this.usuarios.crear(actor(solicitud), dto) };
  }

  @Post(':id/reenviar-activacion')
  @HttpCode(200)
  async reenviarActivacion(@Req() solicitud: SolicitudAutenticada, @Param('id') id: string) {
    return { usuario: await this.usuarios.reenviarActivacion(actor(solicitud), id) };
  }

  @Put(':id/roles')
  async actualizarRoles(@Req() solicitud: SolicitudAutenticada, @Param('id') id: string, @Body() dto: ActualizarRolesDto) {
    return { usuario: await this.usuarios.actualizarRoles(actor(solicitud), id, dto.roles) };
  }

  /** D-092: aviso previo a desactivar. Cuenta las asignaciones de tutor activas y suspendidas. */
  @Get(':id/asignaciones-tutor-vigentes')
  async asignacionesTutorVigentes(@Param('id') id: string) {
    return { total: await this.usuarios.asignacionesTutorVigentes(id) };
  }

  @Post(':id/desactivar')
  @HttpCode(200)
  async desactivar(@Req() solicitud: SolicitudAutenticada, @Param('id') id: string, @Body() dto: CambioEstadoDto) {
    const usuario = await this.usuarios.desactivar(actor(solicitud), id, dto.motivo);
    // D-092: se avisa cuántas asignaciones de tutor vigentes conserva (mientras esté inactivo no aparece en «Mi curso»).
    return { usuario, asignacionesTutorVigentes: await this.usuarios.asignacionesTutorVigentes(id) };
  }

  @Post(':id/reactivar')
  @HttpCode(200)
  async reactivar(@Req() solicitud: SolicitudAutenticada, @Param('id') id: string, @Body() dto: CambioEstadoDto) {
    return { usuario: await this.usuarios.reactivar(actor(solicitud), id, dto.motivo) };
  }
}
