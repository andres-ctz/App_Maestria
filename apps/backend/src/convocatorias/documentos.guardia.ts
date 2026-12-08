import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import type { SolicitudAutenticada } from '../auth/auth.types.js';
import { ProgramasService } from '../institucional/programas.service.js';
import { DocumentosConvocatoriaService } from './documentos.service.js';

/** Guardia ANTES de multer: alcance del coordinador y estado de la convocatoria y, al reemplazar, que el documento exista y no esté archivado. Sin ella se recibiría un archivo que se va a rechazar. */
@Injectable()
export class GuardiaSubidaDocumento implements CanActivate {
  constructor(
    private readonly documentos: DocumentosConvocatoriaService,
    private readonly programas: ProgramasService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<SolicitudAutenticada>();
    const alcance = req.usuario.roles.includes('administrador') ? undefined : await this.programas.programasDeCoordinador(req.usuario.id);
    await this.documentos.comprobarGestionPrevia(String(req.params.id), alcance, req.params.docId === undefined ? undefined : String(req.params.docId));
    return true;
  }
}
