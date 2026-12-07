import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuditoriaModule } from '../auditoria/auditoria.module.js';
import { ALMACENAMIENTO, crearAlmacenamiento } from './almacenamiento.js';
import { ArchivosService } from './archivos.service.js';

/** Entidad central de archivos (§15): validación, antivirus (D-050) y almacenamiento sustituible (§15.7). */
@Module({
  imports: [AuditoriaModule],
  providers: [{ provide: ALMACENAMIENTO, inject: [ConfigService], useFactory: crearAlmacenamiento }, ArchivosService],
  exports: [ArchivosService],
})
export class ArchivosModule {}
