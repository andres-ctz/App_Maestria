import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria/auditoria.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { InstitucionalModule } from '../institucional/institucional.module.js';
import { BancoService } from './banco.service.js';
import { GestionEvaluacionesController, MisEvaluacionesController, TutorEvaluacionesController } from './evaluaciones.controller.js';
import { EvaluacionesService } from './evaluaciones.service.js';
import { RendicionService } from './rendicion.service.js';

/** Evaluaciones en línea (§11), fase A: banco de preguntas, evaluaciones y rendición con preguntas cerradas y nota automática. */
@Module({
  imports: [AuthModule, AuditoriaModule, InstitucionalModule],
  controllers: [TutorEvaluacionesController, MisEvaluacionesController, GestionEvaluacionesController],
  providers: [BancoService, EvaluacionesService, RendicionService, RolesGuard],
})
export class EvaluacionesModule {}
