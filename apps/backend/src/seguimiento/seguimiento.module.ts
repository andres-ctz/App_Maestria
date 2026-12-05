import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria/auditoria.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { InstitucionalModule } from '../institucional/institucional.module.js';
import { GestionSeguimientoController, MiSeguimientoController, TutorSeguimientoController } from './seguimiento.controller.js';
import { SeguimientoService } from './seguimiento.service.js';

/** Seguimiento académico (§13.1): registros de tutoría y compromisos. Fase A del módulo 13. */
@Module({
  imports: [AuthModule, AuditoriaModule, InstitucionalModule],
  controllers: [TutorSeguimientoController, GestionSeguimientoController, MiSeguimientoController],
  providers: [SeguimientoService, RolesGuard],
})
export class SeguimientoModule {}
