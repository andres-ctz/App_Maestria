import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MulterModule } from '@nestjs/platform-express';
import { ActividadesModule } from '../actividades/actividades.module.js';
import { LimpiarTemporales, MensajeTamano, opcionesMulter } from '../actividades/subida.js';
import { ArchivosModule } from '../archivos/archivos.module.js';
import { AuditoriaModule } from '../auditoria/auditoria.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { InstitucionalModule } from '../institucional/institucional.module.js';
import { NotificacionesModule } from '../notificaciones/notificaciones.module.js';
import { BancoService } from './banco.service.js';
import { CalificacionesEvaluacionService } from './calificaciones.service.js';
import { GestionEvaluacionesController, MisEvaluacionesController, TutorEvaluacionesController } from './evaluaciones.controller.js';
import { GestionPlazosEvaluacionController, TutorPlazosEvaluacionController } from './plazos-evaluacion.controller.js';
import { EstadisticasEvaluacionService } from './estadisticas.service.js';
import { EvaluacionesService } from './evaluaciones.service.js';
import { RendicionService } from './rendicion.service.js';
import { GuardiaSubidaRespuesta, GuardiaSubidaRetroalimentacionEvaluacion } from './subida.js';

/**
 * Evaluaciones en línea (§11): banco de preguntas, evaluaciones y rendición (fase A); preguntas abiertas con adjuntos, revisión
 * manual, calificación, «No rendida», publicación y bandeja «Por revisar» (fase B); preguntas al azar y estadísticas (fase C); plazos
 * (fase D: sus rutas; el servicio vive con `PlazosService`, que comparte aprobar, rechazar y cancelar).
 */
@Module({
  imports: [
    AuthModule,
    AuditoriaModule,
    InstitucionalModule,
    NotificacionesModule,
    ArchivosModule,
    // La bandeja «Por revisar» une las entregas de actividades (D-216).
    ActividadesModule,
    MulterModule.registerAsync({ inject: [ConfigService], useFactory: (config: ConfigService) => opcionesMulter(config) }),
  ],
  controllers: [TutorEvaluacionesController, MisEvaluacionesController, GestionEvaluacionesController, TutorPlazosEvaluacionController, GestionPlazosEvaluacionController],
  providers: [BancoService, EvaluacionesService, RendicionService, CalificacionesEvaluacionService, EstadisticasEvaluacionService, RolesGuard, GuardiaSubidaRespuesta, GuardiaSubidaRetroalimentacionEvaluacion, MensajeTamano, LimpiarTemporales],
  // Los reportes (§17) reutilizan las estadísticas de evaluaciones (D-239).
  exports: [EstadisticasEvaluacionService],
})
export class EvaluacionesModule {}
