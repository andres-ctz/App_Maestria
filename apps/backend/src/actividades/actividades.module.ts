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
import { GuardiaEnvioIntento, GuardiaSubidaAdjunto, GuardiaSubidaRetroalimentacion, LimpiarTemporales, MensajeTamano, opcionesMulter } from './subida.js';

/** Actividades y entregas (§10): fase A (actividades y entregas) y fase B (calificación); las extensiones llegan en la fase C. */
@Module({
  imports: [
    AuthModule,
    AuditoriaModule,
    InstitucionalModule,
    ArchivosModule,
    MulterModule.registerAsync({ inject: [ConfigService], useFactory: (config: ConfigService) => opcionesMulter(config) }),
  ],
  controllers: [TutorActividadesController, MisActividadesController, GestionActividadesController],
  providers: [ActividadesService, EntregasService, CalificacionesService, RolesGuard, GuardiaEnvioIntento, GuardiaSubidaAdjunto, GuardiaSubidaRetroalimentacion, MensajeTamano, LimpiarTemporales],
})
export class ActividadesModule {}
