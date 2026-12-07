import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria/auditoria.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { CalificacionesModule } from '../calificaciones/calificaciones.module.js';
import { InstitucionalModule } from '../institucional/institucional.module.js';
import { NotificacionesModule } from '../notificaciones/notificaciones.module.js';
import { GestionSeguimientoController, MiSeguimientoController, TutorSeguimientoController } from './seguimiento.controller.js';
import { IndicadoresService } from './indicadores.service.js';
import { RiesgoService } from './riesgo.service.js';
import { SeguimientoService } from './seguimiento.service.js';

/** Seguimiento académico (§13.1): registros de tutoría y compromisos. Fase A del módulo 13; fase C: indicadores (§13.2). */
@Module({
  imports: [AuthModule, AuditoriaModule, InstitucionalModule, CalificacionesModule, NotificacionesModule],
  controllers: [TutorSeguimientoController, GestionSeguimientoController, MiSeguimientoController],
  providers: [SeguimientoService, IndicadoresService, RiesgoService, RolesGuard],
  // Los reportes (§17) reutilizan los indicadores factuales.
  exports: [IndicadoresService],
})
export class SeguimientoModule {}
