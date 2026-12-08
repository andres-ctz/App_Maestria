import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MulterModule } from '@nestjs/platform-express';
import { LimpiarTemporales, MensajeTamano, opcionesMulter } from '../actividades/subida.js';
import { ArchivosModule } from '../archivos/archivos.module.js';
import { AuditoriaModule } from '../auditoria/auditoria.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { InstitucionalModule } from '../institucional/institucional.module.js';
import { NotificacionesModule } from '../notificaciones/notificaciones.module.js';
import { MatriculasModule } from '../matriculas/matriculas.module.js';
import { CatalogoDocumentosService } from './catalogo-documentos.service.js';
import { CatalogoService } from './catalogo.service.js';
import { CatalogoController, ConvocatoriasController, DocumentosConvocatoriaController, TiposDocumentoController } from './convocatorias.controller.js';
import { ConvocatoriasService } from './convocatorias.service.js';
import { GuardiaSubidaDocumento } from './documentos.guardia.js';
import { DocumentosConvocatoriaService } from './documentos.service.js';
import { TiposDocumentoService } from './tipos-documento.service.js';

/** Convocatorias (§5), sus requisitos (§6.2), los tipos de documento (D-023) y el catálogo público (§5.4) y sus documentos (§5.3). */
@Module({
  imports: [
    AuthModule,
    AuditoriaModule,
    ArchivosModule,
    InstitucionalModule,
    MatriculasModule,
    NotificacionesModule,
    MulterModule.registerAsync({ inject: [ConfigService], useFactory: (config: ConfigService) => opcionesMulter(config) }),
  ],
  controllers: [TiposDocumentoController, ConvocatoriasController, DocumentosConvocatoriaController, CatalogoController],
  providers: [TiposDocumentoService, ConvocatoriasService, CatalogoService, CatalogoDocumentosService, DocumentosConvocatoriaService, RolesGuard, GuardiaSubidaDocumento, MensajeTamano, LimpiarTemporales],
})
export class ConvocatoriasModule {}
