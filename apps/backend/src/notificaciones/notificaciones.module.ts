import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria/auditoria.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { CorreoModule } from '../correo/correo.module.js';
import { NotificacionesController } from './notificaciones.controller.js';
import { EnviosCorreoService } from './envios.service.js';
import { NotificacionesService } from './notificaciones.service.js';
import { PreferenciasNotificacionService } from './preferencias.service.js';

/** Notificaciones (§14). Canal interno (fase A) y correo con historial (fase C). */
@Module({
  imports: [AuthModule, AuditoriaModule, CorreoModule],
  controllers: [NotificacionesController],
  providers: [NotificacionesService, EnviosCorreoService, PreferenciasNotificacionService, RolesGuard],
  exports: [NotificacionesService],
})
export class NotificacionesModule {}
