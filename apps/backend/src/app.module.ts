import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import Joi from 'joi';
import { ActividadesModule } from './actividades/actividades.module.js';
import { AdmisionesModule } from './admisiones/admisiones.module.js';
import { middlewareContextoPeticion } from './comun/contexto-peticion.js';
import { ESQUEMA_ETIQUETA_ZONA, ESQUEMA_ZONA_HORARIA } from './comun/zona-horaria.js';
import { AuditoriaConsultaModule } from './auditoria/consulta.module.js';
import { AuthModule } from './auth/auth.module.js';
import { CalificacionesModule } from './calificaciones/calificaciones.module.js';
import { ConvocatoriasModule } from './convocatorias/convocatorias.module.js';
import { CursosModule } from './cursos/cursos.module.js';
import { EvaluacionesModule } from './evaluaciones/evaluaciones.module.js';
import { GruposModule } from './grupos/grupos.module.js';
import { HealthModule } from './health/health.module.js';
import { InstitucionModule } from './institucion/institucion.module.js';
import { InstitucionalModule } from './institucional/institucional.module.js';
import { MatriculasModule } from './matriculas/matriculas.module.js';
import { NotificacionesModule } from './notificaciones/notificaciones.module.js';
import { PostulacionesModule } from './postulaciones/postulaciones.module.js';
import { ReportesModule } from './reportes/reportes.module.js';
import { RetencionModule } from './retencion/retencion.module.js';
import { SeguimientoModule } from './seguimiento/seguimiento.module.js';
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
        // Zona y etiqueta de la institución (D-379): una zona que `Intl` no reconoce se rechaza al arrancar.
        TIME_ZONE: ESQUEMA_ZONA_HORARIA,
        ETIQUETA_ZONA_HORARIA: ESQUEMA_ETIQUETA_ZONA,
        // Valor de «trust proxy» de Express: 'loopback', una lista de IP/subredes o 'false'.
        TRUST_PROXY: Joi.string().default('loopback'),
        // Correo (Mailpit en desarrollo, D-013) y dirección del frontend para los enlaces de los correos.
        SMTP_HOST: Joi.string().default('127.0.0.1'),
        SMTP_PORT: Joi.number().port().default(1025),
        CORREO_REMITENTE: Joi.string().default('App Maestría <no-responder@posgrado.example>'),
        URL_FRONTEND: Joi.string().uri({ scheme: ['http', 'https'] }).default('http://localhost:3000'),
        // Archivos (§15): carpeta local fuera de PostgreSQL (D-007), tamaño máximo (D-049) y ClamAV (D-050).
        ALMACENAMIENTO_TIPO: Joi.string().valid('local').default('local').messages({ 'any.only': 'ALMACENAMIENTO_TIPO solo admite «local».' }),
        ALMACENAMIENTO_DIR: Joi.string().default('storage'),
        ARCHIVO_TAMANO_MAXIMO_MB: Joi.number().integer().min(1).max(100).default(20),
        CLAMAV_HOST: Joi.string().default('127.0.0.1'),
        CLAMAV_PORT: Joi.number().port().default(3310),
      }),
    }),
    HealthModule,
    AuthModule,
    UsuariosModule,
    InstitucionalModule,
    InstitucionModule,
    ConvocatoriasModule,
    PostulacionesModule,
    AdmisionesModule,
    MatriculasModule,
    CursosModule,
    GruposModule,
    ActividadesModule,
    EvaluacionesModule,
    CalificacionesModule,
    SeguimientoModule,
    NotificacionesModule,
    AuditoriaConsultaModule,
    ReportesModule,
    RetencionModule,
  ],
})
export class AppModule implements NestModule {
  /**
   * El contexto de la petición (IP y agente de usuario) se abre después de los analizadores del cuerpo,
   * para que no se pierda al leer el cuerpo (D-329). Express 5: el comodín lleva nombre.
   */
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(middlewareContextoPeticion).forRoutes('{*ruta}');
  }
}
