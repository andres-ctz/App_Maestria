import { Module } from '@nestjs/common';
import { ArchivosModule } from '../archivos/archivos.module.js';
import { AuditoriaModule } from '../auditoria/auditoria.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { InstitucionalModule } from '../institucional/institucional.module.js';
import { NotificacionesModule } from '../notificaciones/notificaciones.module.js';
import { MisPostulacionesController, PostulacionesController } from './postulaciones.controller.js';
import { PostulacionesService } from './postulaciones.service.js';

/** Postulaciones y documentos (§6): envío del postulante y revisión del coordinador o el administrador. */
@Module({
  imports: [AuthModule, AuditoriaModule, ArchivosModule, InstitucionalModule, NotificacionesModule],
  controllers: [MisPostulacionesController, PostulacionesController],
  providers: [PostulacionesService, RolesGuard],
})
export class PostulacionesModule {}
