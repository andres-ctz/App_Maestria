/**
 * Datos ficticios para el desarrollo local (D-008). Coinciden con las cuentas de
 * demostración del frontend (`apps/frontend/lib/mock-data.ts`).
 *
 * - Cédulas 99########, teléfonos +593 y correos con dominio .example.
 * - Contraseña: si existe SEED_CONTRASENA_DEMO en el .env local (no versionado), todas las cuentas
 *   ficticias la reciben con hash Argon2id. Si no existe, quedan sin contraseña y no pueden iniciar sesión.
 *   Nunca se escribe una contraseña en el repositorio.
 * - Idempotente: se puede ejecutar varias veces sin duplicar registros.
 *
 * Uso: `pnpm prisma:seed` (desde apps/backend, con la base levantada y migrada).
 */
import dotenv from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, type Rol, type EstadoUsuario } from '../src/generated/prisma/client.js';
import { cumplePoliticaContrasena, hashContrasena } from '../src/auth/credenciales.js';

dotenv.config({ path: '../../.env' });
dotenv.config({ path: '.env', override: true });

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('Falta DATABASE_URL. Copia .env.example a .env en la raíz del repositorio.');
}
if (process.env.NODE_ENV === 'production') {
  throw new Error('El seed de datos ficticios no se ejecuta en producción.');
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

interface UsuarioFicticio {
  cedula: string;
  nombres: string;
  apellidos: string;
  correo: string;
  telefono: string;
  roles: Rol[];
  estado?: EstadoUsuario;
  protegida?: boolean;
}

const usuarios: UsuarioFicticio[] = [
  { cedula: '9900000001', nombres: 'Ricardo', apellidos: 'Salazar', correo: 'rsalazar@posgrado.example', telefono: '+593990000001', roles: ['administrador'], protegida: true },
  { cedula: '9900000002', nombres: 'Verónica', apellidos: 'Andrade', correo: 'vandrade@posgrado.example', telefono: '+593990000002', roles: ['administrador'], protegida: true },
  { cedula: '9900000003', nombres: 'Marisol', apellidos: 'Herrera', correo: 'mherrera@posgrado.example', telefono: '+593990000003', roles: ['coordinador'] },
  { cedula: '9900000004', nombres: 'Fernando', apellidos: 'Rojas', correo: 'frojas@posgrado.example', telefono: '+593990000004', roles: ['coordinador'] },
  { cedula: '9900000005', nombres: 'Jorge', apellidos: 'Paredes', correo: 'jparedes@posgrado.example', telefono: '+593990000005', roles: ['tutor', 'coordinador'] },
  { cedula: '9900000006', nombres: 'Lucía', apellidos: 'Quishpe', correo: 'lquishpe@posgrado.example', telefono: '+593990000006', roles: ['tutor'] },
  { cedula: '9900000007', nombres: 'Andrés', apellidos: 'Villacís', correo: 'avillacis@posgrado.example', telefono: '+593990000007', roles: ['tutor'] },
  { cedula: '9900000008', nombres: 'Carla', apellidos: 'Benítez', correo: 'cbenitez@posgrado.example', telefono: '+593990000008', roles: ['tutor'], estado: 'inactivo' },
  { cedula: '9900000009', nombres: 'Valeria', apellidos: 'Gutiérrez Ramos', correo: 'valeria.gutierrez@correo.example', telefono: '+593990000009', roles: ['postulante'] },
  { cedula: '9900000010', nombres: 'Isabella', apellidos: 'Chávez Rojas', correo: 'isabella.chavez@correo.example', telefono: '+593990000010', roles: ['postulante'] },
];

async function main(): Promise<void> {
  const contrasenaDemo = process.env.SEED_CONTRASENA_DEMO?.trim();
  if (contrasenaDemo && !cumplePoliticaContrasena(contrasenaDemo)) {
    throw new Error('SEED_CONTRASENA_DEMO no cumple la política: 8 caracteres, mayúsculas, minúsculas y números.');
  }
  const contrasenaHash = contrasenaDemo ? await hashContrasena(contrasenaDemo) : null;

  for (const u of usuarios) {
    const datos = {
      tipoIdentificacion: 'cedula' as const,
      numeroIdentificacion: u.cedula,
      nombres: u.nombres,
      apellidos: u.apellidos,
      telefono: u.telefono,
      estado: u.estado ?? 'activo',
      protegida: u.protegida ?? false,
      // Las cuentas del seed se consideran verificadas para poder probar el inicio de sesión.
      correoVerificadoEn: new Date(),
      contrasenaHash,
    };

    const usuario = await prisma.usuario.upsert({
      where: { correo: u.correo },
      create: { ...datos, correo: u.correo },
      update: datos,
    });

    await prisma.usuarioRol.createMany({
      data: u.roles.map((rol) => ({ usuarioId: usuario.id, rol })),
      skipDuplicates: true,
    });
  }

  const total = await prisma.usuario.count();
  console.log(
    `Seed completado: ${total} usuarios ficticios ${contrasenaHash ? 'con' : 'sin'} contraseña de demostración.`,
  );
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
