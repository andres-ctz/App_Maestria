import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria/auditoria.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { AsignacionesController, FacultadesController, PeriodosController, ProgramasController } from './institucional.controller.js';
import { FacultadesService } from './facultades.service.js';
import { PeriodosService } from './periodos.service.js';
import { ProgramasService } from './programas.service.js';

/** Estructura institucional: facultades, programas, períodos y coordinadores de programa (§4, §2.4). */
@Module({
  imports: [AuthModule, AuditoriaModule],
  controllers: [FacultadesController, ProgramasController, AsignacionesController, PeriodosController],
  providers: [FacultadesService, ProgramasService, PeriodosService, RolesGuard],
  exports: [ProgramasService],
})
export class InstitucionalModule {}
