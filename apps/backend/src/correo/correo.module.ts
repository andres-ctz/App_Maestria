import { Module } from '@nestjs/common';
import { CorreoService } from './correo.service.js';
import { MarcaCorreoService } from './marca-correo.service.js';

@Module({
  providers: [CorreoService, MarcaCorreoService],
  exports: [CorreoService, MarcaCorreoService],
})
export class CorreoModule {}
