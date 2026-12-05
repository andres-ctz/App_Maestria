import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria/auditoria.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { PlantillasCalificacionController } from './plantillas.controller.js';
import { PlantillasCalificacionService } from './plantillas.service.js';

/** Calificaciones y ponderaciones (§12). Fase A: plantillas institucionales. */
@Module({
  imports: [AuthModule, AuditoriaModule],
  controllers: [PlantillasCalificacionController],
  providers: [PlantillasCalificacionService, RolesGuard],
  exports: [PlantillasCalificacionService],
})
export class CalificacionesModule {}
