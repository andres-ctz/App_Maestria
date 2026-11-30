import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuditoriaModule } from '../auditoria/auditoria.module.js';
import { CorreoModule } from '../correo/correo.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { ContrasenaController } from './contrasena/contrasena.controller.js';
import { ContrasenaService } from './contrasena/contrasena.service.js';
import { RegistroController } from './registro/registro.controller.js';
import { RegistroService } from './registro/registro.service.js';
import { SesionGuard } from './sesion.guard.js';
import { TokensCuentaService } from './tokens-cuenta.service.js';

@Module({
  imports: [
    PrismaModule,
    AuditoriaModule,
    CorreoModule,
    ThrottlerModule.forRoot({
      throttlers: [{ name: 'default', ttl: 60_000, limit: 10 }],
      errorMessage: 'Demasiados intentos. Espera un minuto y vuelve a intentarlo.',
    }),
  ],
  controllers: [AuthController, RegistroController, ContrasenaController],
  providers: [AuthService, RegistroService, ContrasenaService, TokensCuentaService, SesionGuard],
  exports: [AuthService, SesionGuard, TokensCuentaService],
})
export class AuthModule {}
