import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria/auditoria.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { InstitucionalModule } from '../institucional/institucional.module.js';
import { NotificacionesModule } from '../notificaciones/notificaciones.module.js';
import { AdmisionesController, MisOfertasController } from './admisiones.controller.js';
import { AdmisionesService } from './admisiones.service.js';

/** Admisiones, lista de espera y ofertas de vacante (§7). */
@Module({
  imports: [AuthModule, AuditoriaModule, InstitucionalModule, NotificacionesModule],
  controllers: [AdmisionesController, MisOfertasController],
  providers: [AdmisionesService, RolesGuard],
})
export class AdmisionesModule {}
