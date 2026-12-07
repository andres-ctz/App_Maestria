import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { InstitucionalModule } from '../institucional/institucional.module.js';
import { ReportesController, TutorReportesController } from './reportes.controller.js';
import { ReportesService } from './reportes.service.js';

/** Reportes y exportaciones (§17). Solo lectura sobre los datos de los demás módulos. */
@Module({
  imports: [AuthModule, InstitucionalModule],
  controllers: [ReportesController, TutorReportesController],
  providers: [ReportesService, RolesGuard],
})
export class ReportesModule {}
