import { Module } from '@nestjs/common';
import { AuditoriaModule } from '../auditoria/auditoria.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { CorreoModule } from '../correo/correo.module.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { MiCuentaController } from './mi-cuenta/mi-cuenta.controller.js';
import { MiCuentaService } from './mi-cuenta/mi-cuenta.service.js';
import { UsuariosController } from './usuarios.controller.js';
import { UsuariosService } from './usuarios.service.js';

@Module({
  imports: [AuthModule, AuditoriaModule, CorreoModule],
  controllers: [UsuariosController, MiCuentaController],
  providers: [UsuariosService, MiCuentaService, RolesGuard],
})
export class UsuariosModule {}
