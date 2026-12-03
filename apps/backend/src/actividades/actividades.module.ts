import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MulterModule } from '@nestjs/platform-express';
import { ArchivosModule } from '../archivos/archivos.module.js';
import { AuditoriaModule } from '../auditoria/auditoria.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { InstitucionalModule } from '../institucional/institucional.module.js';
import { ActividadesService } from './actividades.service.js';
import { GestionActividadesController, MisActividadesController, TutorActividadesController } from './actividades.controller.js';
import { CalificacionesService } from './calificaciones.service.js';
import { EntregasService } from './entregas.service.js';
import { GestionPlazosController, TutorPlazosController } from './plazos.controller.js';
import { PlazosService } from './plazos.service.js';
import { GuardiaEnvioIntento, GuardiaSubidaAdjunto, GuardiaSubidaRetroalimentacion, LimpiarTemporales, MensajeTamano, opcionesMulter } from './subida.js';

/** Actividades y entregas (§10): fase A (actividades y entregas), fase B (calificación) y fase C (extensiones y reaperturas). */
@Module({
  imports: [
    AuthModule,
    AuditoriaModule,
    InstitucionalModule,
    ArchivosModule,
    MulterModule.registerAsync({ inject: [ConfigService], useFactory: (config: ConfigService) => opcionesMulter(config) }),
  ],
  controllers: [TutorActividadesController, MisActividadesController, GestionActividadesController, TutorPlazosController, GestionPlazosController],
  providers: [ActividadesService, EntregasService, CalificacionesService, PlazosService, RolesGuard, GuardiaEnvioIntento, GuardiaSubidaAdjunto, GuardiaSubidaRetroalimentacion, MensajeTamano, LimpiarTemporales],
  // La bandeja «Por revisar» de las evaluaciones (§11, D-216) une las entregas por revisar.
  exports: [CalificacionesService],
})
export class ActividadesModule {}
