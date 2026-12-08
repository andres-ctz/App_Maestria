import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria/auditoria.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { InstitucionalModule } from '../institucional/institucional.module.js';
import { NotificacionesModule } from '../notificaciones/notificaciones.module.js';
import { CursoGruposController, MisGruposController, TutorGruposController } from './grupos.controller.js';
import { GruposService } from './grupos.service.js';

/** Grupos de estudiantes (§9.4). Las funciones que usa Matrículas están en `pertenencias.ts` (sin dependencia de módulos). */
@Module({
  imports: [AuthModule, AuditoriaModule, InstitucionalModule, NotificacionesModule],
  controllers: [TutorGruposController, MisGruposController, CursoGruposController],
  providers: [GruposService, RolesGuard],
})
export class GruposModule {}
