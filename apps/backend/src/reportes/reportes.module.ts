import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { CalificacionesModule } from '../calificaciones/calificaciones.module.js';
import { EvaluacionesModule } from '../evaluaciones/evaluaciones.module.js';
import { InstitucionalModule } from '../institucional/institucional.module.js';
import { SeguimientoModule } from '../seguimiento/seguimiento.module.js';
import { ReportesController, TutorReportesController } from './reportes.controller.js';
import { ReportesService } from './reportes.service.js';

/** Reportes y exportaciones (§17). Solo lectura sobre los datos de los demás módulos. */
@Module({
  imports: [AuthModule, InstitucionalModule, CalificacionesModule, SeguimientoModule, EvaluacionesModule],
  controllers: [ReportesController, TutorReportesController],
  providers: [ReportesService, RolesGuard],
})
export class ReportesModule {}
