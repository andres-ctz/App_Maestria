import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria/auditoria.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { InstitucionalModule } from '../institucional/institucional.module.js';
import { NotificacionesModule } from '../notificaciones/notificaciones.module.js';
import { MatriculasModule } from '../matriculas/matriculas.module.js';
import { CatalogoService } from './catalogo.service.js';
import { CatalogoController, ConvocatoriasController, TiposDocumentoController } from './convocatorias.controller.js';
import { ConvocatoriasService } from './convocatorias.service.js';
import { TiposDocumentoService } from './tipos-documento.service.js';

/** Convocatorias (§5), sus requisitos (§6.2), los tipos de documento (D-023) y el catálogo público (§5.4). */
@Module({
  imports: [AuthModule, AuditoriaModule, InstitucionalModule, MatriculasModule, NotificacionesModule],
  controllers: [TiposDocumentoController, ConvocatoriasController, CatalogoController],
  providers: [TiposDocumentoService, ConvocatoriasService, CatalogoService, RolesGuard],
})
export class ConvocatoriasModule {}
