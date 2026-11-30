import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria/auditoria.module.js';
import { ArchivosService } from './archivos.service.js';

/** Entidad central de archivos (§15): validación, antivirus (D-050) y almacenamiento local. */
@Module({
  imports: [AuditoriaModule],
  providers: [ArchivosService],
  exports: [ArchivosService],
})
export class ArchivosModule {}
