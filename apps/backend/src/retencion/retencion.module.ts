import { Module } from '@nestjs/common';
import { ArchivosModule } from '../archivos/archivos.module.js';
import { AuditoriaModule } from '../auditoria/auditoria.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { AnonimizacionService } from './anonimizacion.service.js';
import { CandidatosRetencion } from './candidatos.service.js';
import { AnonimizacionController, RetencionController } from './retencion.controller.js';
import { RetencionService } from './retencion.service.js';
import { RetencionTareaService } from './retencion-tarea.service.js';

/** Retención de datos (§15.6, §23; D-394, D-400…D-414): configuración, tarea diaria, anonimización y vista previa. Nace apagada. */
@Module({
  imports: [AuthModule, AuditoriaModule, ArchivosModule],
  controllers: [RetencionController, AnonimizacionController],
  providers: [RetencionService, RetencionTareaService, AnonimizacionService, CandidatosRetencion, RolesGuard],
  exports: [RetencionService],
})
export class RetencionModule {}
