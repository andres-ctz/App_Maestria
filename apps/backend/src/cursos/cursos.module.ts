import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria/auditoria.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { InstitucionalModule } from '../institucional/institucional.module.js';
import { NotificacionesModule } from '../notificaciones/notificaciones.module.js';
import { AsignaturasController, CursosController, MiCursoController, ModulosController } from './cursos.controller.js';
import { CursosService } from './cursos.service.js';
import { AsignacionesTutorController, CursoTutoresController, TutorCursosController } from './tutores.controller.js';
import { TutoresService } from './tutores.service.js';

/** Cursos, módulos y asignaturas (§9.1–9.2). No depende de Convocatorias: la creación del curso con la convocatoria usa funciones de `estructura.ts`. */
@Module({
  imports: [AuthModule, AuditoriaModule, InstitucionalModule, NotificacionesModule],
  controllers: [CursosController, ModulosController, AsignaturasController, MiCursoController, CursoTutoresController, AsignacionesTutorController, TutorCursosController],
  providers: [CursosService, TutoresService, RolesGuard],
})
export class CursosModule {}
