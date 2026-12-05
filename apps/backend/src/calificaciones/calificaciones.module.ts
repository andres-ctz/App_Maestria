import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria/auditoria.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { AdminPlanCalificacionController, TutorPlanCalificacionController } from './planes.controller.js';
import { PlanesCalificacionService } from './planes.service.js';
import { PlantillasCalificacionController } from './plantillas.controller.js';
import { PlantillasCalificacionService } from './plantillas.service.js';

/** Calificaciones y ponderaciones (§12). Fase A: plantillas institucionales; fase B: plan y ponderaciones. */
@Module({
  imports: [AuthModule, AuditoriaModule],
  controllers: [PlantillasCalificacionController, TutorPlanCalificacionController, AdminPlanCalificacionController],
  providers: [PlantillasCalificacionService, PlanesCalificacionService, RolesGuard],
  exports: [PlantillasCalificacionService, PlanesCalificacionService],
})
export class CalificacionesModule {}
