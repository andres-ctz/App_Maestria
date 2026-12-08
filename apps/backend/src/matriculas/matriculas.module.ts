import { Module } from '@nestjs/common';
import { ArchivosModule } from '../archivos/archivos.module.js';
import { AuditoriaModule } from '../auditoria/auditoria.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { InstitucionModule } from '../institucion/institucion.module.js';
import { InstitucionalModule } from '../institucional/institucional.module.js';
import { NotificacionesModule } from '../notificaciones/notificaciones.module.js';
import { MatriculasController, MiMatriculaController, VerificacionController } from './matriculas.controller.js';
import { MatriculasService } from './matriculas.service.js';

/** Matrículas, comprobante en PDF y verificación pública (§8). */
@Module({
  imports: [AuthModule, AuditoriaModule, ArchivosModule, InstitucionalModule, InstitucionModule, NotificacionesModule],
  controllers: [MatriculasController, MiMatriculaController, VerificacionController],
  providers: [MatriculasService, RolesGuard],
  exports: [MatriculasService],
})
export class MatriculasModule {}
