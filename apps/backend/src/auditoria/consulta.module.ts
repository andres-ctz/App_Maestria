import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { InstitucionalModule } from '../institucional/institucional.module.js';
import { AuditoriaController } from './auditoria.controller.js';
import { AuditoriaConsultaService } from './consulta.service.js';

/** Consulta de la auditoría (§16.1). Va aparte de AuditoriaModule: InstitucionalModule ya importa a este y habría un ciclo. */
@Module({
  imports: [AuthModule, InstitucionalModule],
  controllers: [AuditoriaController],
  providers: [AuditoriaConsultaService, RolesGuard],
})
export class AuditoriaConsultaModule {}
