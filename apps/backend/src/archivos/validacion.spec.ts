import { FORMATOS_ENTREGA, FORMATOS_POSTULACION, validarContenido } from './validacion.js';

const zip = (...partes: string[]) => Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from(['[Content_Types].xml', ...partes].join('\0'), 'latin1')]);
const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

describe('validación de archivos por uso (D-137)', () => {
  it('una presentación pptx válida entra en las entregas, con su tipo MIME canónico', () => {
    expect(validarContenido('exposicion.pptx', PPTX, zip('ppt/slides/slide1.xml'), FORMATOS_ENTREGA)).toEqual({ ok: true, formato: 'pptx', tipoMime: PPTX });
  });

  it('un ppt (Office 97-2003) válido entra; uno sin la firma OLE no', () => {
    const ole = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]);
    expect(validarContenido('viejo.ppt', 'application/vnd.ms-powerpoint', ole, FORMATOS_ENTREGA)).toMatchObject({ ok: true, formato: 'ppt' });
    expect(validarContenido('viejo.ppt', '', Buffer.from('texto'), FORMATOS_ENTREGA)).toMatchObject({ error: 'firma-incoherente' });
  });

  it('un pptx con contenido de Word se rechaza', () => {
    expect(validarContenido('falso.pptx', PPTX, zip('word/document.xml'), FORMATOS_ENTREGA)).toMatchObject({ ok: false, error: 'firma-incoherente' });
  });

  it('el ZIP se rechaza en las entregas y sigue permitido en las postulaciones', () => {
    expect(validarContenido('todo.zip', 'application/zip', zip(), FORMATOS_ENTREGA)).toMatchObject({ ok: false, error: 'formato-no-permitido' });
    expect(validarContenido('todo.zip', 'application/zip', zip(), FORMATOS_POSTULACION)).toMatchObject({ ok: true, formato: 'zip' });
    expect(validarContenido('todo.zip', 'application/zip', zip())).toMatchObject({ ok: true });
  });

  it('PowerPoint no entra en las postulaciones (lista original)', () => {
    expect(validarContenido('exposicion.pptx', PPTX, zip('ppt/'), FORMATOS_POSTULACION)).toMatchObject({ ok: false, error: 'formato-no-permitido' });
  });
});
