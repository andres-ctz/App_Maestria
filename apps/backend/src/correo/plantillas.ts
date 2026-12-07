import { MARCA_PREDETERMINADA, type MarcaCorreo } from '../comun/marca.js';
import type { Correo } from './correo.service.js';

/** Escapa texto para insertarlo en HTML: los nombres los escribe el propio usuario. */
function escapar(texto: string): string {
  return texto.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function html(titulo: string, parrafos: string[], marca: MarcaCorreo, boton?: { texto: string; enlace: string }): string {
  const cuerpo = parrafos.map((p) => `<p style="margin:0 0 16px">${p}</p>`).join('');
  const accion = boton
    ? `<p style="margin:24px 0"><a href="${escapar(boton.enlace)}" style="background:#1e3a8a;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none;display:inline-block">${escapar(boton.texto)}</a></p>
       <p style="margin:0 0 16px;font-size:13px;color:#555">Si el botón no funciona, copia este enlace en tu navegador:<br><span style="word-break:break-all">${escapar(boton.enlace)}</span></p>`
    : '';
  return `<!doctype html><html lang="es"><body style="font-family:system-ui,sans-serif;color:#111;line-height:1.5;max-width:560px;margin:0 auto;padding:24px">
<h1 style="font-size:20px;margin:0 0 16px">${escapar(titulo)}</h1>${cuerpo}${accion}
<p style="margin:24px 0 0;font-size:12px;color:#777">${escapar(marca.unidad ?? marca.nombre)} · Este es un mensaje automático, no lo respondas.</p></body></html>`;
}

export function correoVerificacion(nombres: string, para: string, enlace: string, horasVigencia: number, marca: MarcaCorreo = MARCA_PREDETERMINADA): Correo {
  const saludo = `Hola, ${nombres}:`;
  return {
    para,
    asunto: 'Confirma tu correo electrónico',
    texto: `${saludo}\n\nGracias por registrarte como postulante. Para activar tu cuenta, confirma tu correo en este enlace:\n\n${enlace}\n\nEl enlace vence en ${horasVigencia} horas. Si no creaste esta cuenta, ignora este mensaje.`,
    html: html(
      'Confirma tu correo electrónico',
      [
        escapar(saludo),
        'Gracias por registrarte como postulante. Para activar tu cuenta, confirma tu correo.',
        `El enlace vence en ${horasVigencia} horas. Si no creaste esta cuenta, ignora este mensaje.`,
      ],
      marca,
      { texto: 'Confirmar mi correo', enlace },
    ),
  };
}

/** Alguien intentó registrarse con un correo que ya tiene cuenta: se avisa al dueño en lugar de revelarlo en pantalla. */
export function correoCuentaExistente(nombres: string, para: string, enlaceLogin: string, marca: MarcaCorreo = MARCA_PREDETERMINADA): Correo {
  const saludo = `Hola, ${nombres}:`;
  return {
    para,
    asunto: 'Ya tienes una cuenta',
    texto: `${saludo}\n\nAlguien intentó crear una cuenta con este correo, pero ya tienes una. Puedes iniciar sesión aquí:\n\n${enlaceLogin}\n\nSi no fuiste tú, puedes ignorar este mensaje.`,
    html: html(
      'Ya tienes una cuenta',
      [escapar(saludo), 'Alguien intentó crear una cuenta con este correo, pero ya tienes una.', 'Si no fuiste tú, puedes ignorar este mensaje.'],
      marca,
      { texto: 'Iniciar sesión', enlace: enlaceLogin },
    ),
  };
}

/** Cuenta institucional creada por el administrador: la persona crea su propia contraseña (§2.6, §2.8). */
export function correoActivacion(nombres: string, para: string, enlace: string, horasVigencia: number, marca: MarcaCorreo = MARCA_PREDETERMINADA): Correo {
  const saludo = `Hola, ${nombres}:`;
  const quien = marca.unidad ? `La ${marca.unidad}` : marca.nombre;
  return {
    para,
    asunto: 'Activa tu cuenta institucional',
    texto: `${saludo}\n\n${quien} creó una cuenta para ti. Para activarla, crea tu contraseña en este enlace:\n\n${enlace}\n\nEl enlace vence en ${horasVigencia} horas. Si no esperabas este mensaje, ignóralo.`,
    html: html(
      'Activa tu cuenta institucional',
      [
        escapar(saludo),
        escapar(`${quien} creó una cuenta para ti. Para activarla, crea tu contraseña.`),
        `El enlace vence en ${horasVigencia} horas. Si no esperabas este mensaje, ignóralo.`,
      ],
      marca,
      { texto: 'Crear mi contraseña', enlace },
    ),
  };
}

export function correoRecuperacion(nombres: string, para: string, enlace: string, minutosVigencia: number, marca: MarcaCorreo = MARCA_PREDETERMINADA): Correo {
  const saludo = `Hola, ${nombres}:`;
  return {
    para,
    asunto: 'Restablece tu contraseña',
    texto: `${saludo}\n\nRecibimos una solicitud para restablecer tu contraseña. Puedes crear una nueva en este enlace:\n\n${enlace}\n\nEl enlace vence en ${minutosVigencia} minutos y cerrará las sesiones abiertas. Si no lo pediste, ignora este mensaje: tu contraseña no cambiará.`,
    html: html(
      'Restablece tu contraseña',
      [
        escapar(saludo),
        'Recibimos una solicitud para restablecer tu contraseña.',
        `El enlace vence en ${minutosVigencia} minutos y cerrará las sesiones abiertas. Si no lo pediste, ignora este mensaje: tu contraseña no cambiará.`,
      ],
      marca,
      { texto: 'Crear una contraseña nueva', enlace },
    ),
  };
}

/** Correo de una notificación (D-297): título genérico, sin notas, motivos ni datos personales; el detalle se ve en la aplicación. */
export function correoNotificacion(para: string, titulo: string, enlaceAbsoluto: string | null, marca: MarcaCorreo = MARCA_PREDETERMINADA): Correo {
  const texto = `Tienes una novedad en ${marca.nombre}.`;
  return {
    para,
    asunto: titulo,
    texto: [titulo, texto, enlaceAbsoluto ? `Ábrela aquí: ${enlaceAbsoluto}` : 'Ingresa a la aplicación para verla.'].join('\n\n'),
    html: html(titulo, [escapar(texto)], marca, enlaceAbsoluto ? { texto: `Abrir en ${marca.nombre}`, enlace: enlaceAbsoluto } : undefined),
  };
}
