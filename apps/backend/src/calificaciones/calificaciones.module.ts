import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria/auditoria.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { AdminCierresCalificacionController, TutorCierresCalificacionController } from './cierres.controller.js';
import { CierresCalificacionService } from './cierres.service.js';
import { AdminCalculoCalificacionesController, TutorCalculoCalificacionesController } from './calculo.controller.js';
import { CalculoCalificacionesService } from './calculo.service.js';
import { AdminPlanCalificacionController, TutorPlanCalificacionController } from './planes.controller.js';
import { PlanesCalificacionService } from './planes.service.js';
import { PlantillasCalificacionController } from './plantillas.controller.js';
import { PlantillasCalificacionService } from './plantillas.service.js';

/** Calificaciones y ponderaciones (§12). Fase A: plantillas institucionales; fase B: plan y ponderaciones; fase C: cálculo provisional; fase D: cierre, reapertura y versiones. */
@Module({
  imports: [AuthModule, AuditoriaModule],
  controllers: [PlantillasCalificacionController, TutorPlanCalificacionController, AdminPlanCalificacionController, TutorCalculoCalificacionesController, AdminCalculoCalificacionesController, AdminCierresCalificacionController, TutorCierresCalificacionController],
  providers: [PlantillasCalificacionService, PlanesCalificacionService, CalculoCalificacionesService, CierresCalificacionService, RolesGuard],
  exports: [PlantillasCalificacionService, PlanesCalificacionService],
})
export class CalificacionesModule {}
