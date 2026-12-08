import { Module } from '@nestjs/common';
import { ArchivosModule } from '../archivos/archivos.module.js';
import { AuditoriaModule } from '../auditoria/auditoria.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { ConfiguracionInicialController, InstitucionAdministracionController, InstitucionPublicaController, MensajeTamanoLogotipo } from './institucion.controller.js';
import { InstitucionService } from './institucion.service.js';

/** Configuración institucional (§3, §18, módulo 18): datos, logotipo e identidad en los documentos. */
@Module({
  imports: [AuthModule, AuditoriaModule, ArchivosModule],
  controllers: [InstitucionPublicaController, InstitucionAdministracionController, ConfiguracionInicialController],
  providers: [InstitucionService, RolesGuard, MensajeTamanoLogotipo],
  exports: [InstitucionService],
})
export class InstitucionModule {}
