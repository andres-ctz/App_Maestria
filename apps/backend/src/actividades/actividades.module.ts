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
import { EntregasService } from './entregas.service.js';
import { GuardiaEnvioIntento, GuardiaSubidaAdjunto, LimpiarTemporales, MensajeTamano, opcionesMulter } from './subida.js';

/** Actividades y entregas (§10), fase A: sin calificación ni extensiones. */
@Module({
  imports: [
    AuthModule,
    AuditoriaModule,
    InstitucionalModule,
    ArchivosModule,
    MulterModule.registerAsync({ inject: [ConfigService], useFactory: (config: ConfigService) => opcionesMulter(config) }),
  ],
  controllers: [TutorActividadesController, MisActividadesController, GestionActividadesController],
  providers: [ActividadesService, EntregasService, RolesGuard, GuardiaEnvioIntento, GuardiaSubidaAdjunto, MensajeTamano, LimpiarTemporales],
})
export class ActividadesModule {}
