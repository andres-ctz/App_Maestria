import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import Joi from 'joi';
import { AuthModule } from './auth/auth.module.js';
import { ConvocatoriasModule } from './convocatorias/convocatorias.module.js';
import { HealthModule } from './health/health.module.js';
import { InstitucionalModule } from './institucional/institucional.module.js';
import { UsuariosModule } from './usuarios/usuarios.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['../../.env', '.env'],
      validationSchema: Joi.object({
        NODE_ENV: Joi.string()
          .valid('development', 'test', 'production')
          .default('development'),
        PORT: Joi.number().port().default(3001),
        DATABASE_URL: Joi.string()
          .uri({ scheme: ['postgresql', 'postgres'] })
          .required(),
        CORS_ORIGINS: Joi.string().default('http://localhost:3000'),
        TIME_ZONE: Joi.string().default('America/Guayaquil'),
        // Valor de «trust proxy» de Express: 'loopback', una lista de IP/subredes o 'false'.
        TRUST_PROXY: Joi.string().default('loopback'),
        // Correo (Mailpit en desarrollo, D-013) y dirección del frontend para los enlaces de los correos.
        SMTP_HOST: Joi.string().default('127.0.0.1'),
        SMTP_PORT: Joi.number().port().default(1025),
        CORREO_REMITENTE: Joi.string().default('App Maestría <no-responder@posgrado.example>'),
        URL_FRONTEND: Joi.string().uri({ scheme: ['http', 'https'] }).default('http://localhost:3000'),
      }),
    }),
    HealthModule,
    AuthModule,
    UsuariosModule,
    InstitucionalModule,
    ConvocatoriasModule,
  ],
})
export class AppModule {}
