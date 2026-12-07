import { FORMATOS_ENTREGA, FORMATOS_LOGOTIPO, FORMATOS_POSTULACION, validarContenido } from './validacion.js';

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

describe('logotipo institucional: PNG, JPG y SVG por firma de bytes (D-364, D-377)', () => {
  const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
  const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
  const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>');

  it('acepta PNG, JPG, JPEG y SVG con su firma y MIME canónico', () => {
    expect(validarContenido('logo.png', 'image/png', PNG, FORMATOS_LOGOTIPO)).toEqual({ ok: true, formato: 'png', tipoMime: 'image/png' });
    expect(validarContenido('logo.jpg', 'image/jpeg', JPEG, FORMATOS_LOGOTIPO)).toMatchObject({ ok: true, formato: 'jpg' });
    expect(validarContenido('logo.jpeg', '', JPEG, FORMATOS_LOGOTIPO)).toMatchObject({ ok: true, formato: 'jpeg' });
    expect(validarContenido('logo.svg', 'image/svg+xml', SVG, FORMATOS_LOGOTIPO)).toEqual({ ok: true, formato: 'svg', tipoMime: 'image/svg+xml' });
  });

  it('el SVG admite BOM, declaración XML y comentarios antes de <svg, pero no HTML ni binarios', () => {
    const con = Buffer.from('\uFEFF<?xml version="1.0"?>\n<!-- x -->\n<svg xmlns="http://www.w3.org/2000/svg"/>');
    expect(validarContenido('logo.svg', 'image/svg+xml', con, FORMATOS_LOGOTIPO).ok).toBe(true);
    expect(validarContenido('logo.svg', 'image/svg+xml', Buffer.from('<html><svg/></html>'), FORMATOS_LOGOTIPO)).toMatchObject({ ok: false, error: 'firma-incoherente' });
    expect(validarContenido('logo.svg', 'image/svg+xml', PNG, FORMATOS_LOGOTIPO)).toMatchObject({ ok: false, error: 'firma-incoherente' });
    expect(validarContenido('logo.svg', 'image/svg+xml', Buffer.concat([SVG, Buffer.from([0])]).subarray(0, 0), FORMATOS_LOGOTIPO).ok).toBe(false);
  });

  it('el SVG solo admite la declaración XML estricta y su detección es lineal', () => {
    const cuerpo = '<svg xmlns="http://www.w3.org/2000/svg"/>';
    const es = (t: string) => validarContenido('logo.svg', 'image/svg+xml', Buffer.from(t), FORMATOS_LOGOTIPO).ok;
    expect(es(`<?xml version="1.0" encoding="UTF-8"?>${cuerpo}`)).toBe(true);
    for (const mala of ['<?xml-stylesheet href="x"?>', '<?xml-model href="x"?>', '<?xml version="1.0" encoding="UTF-7"?>', '<?xml version="1.0" encoding="ISO-2022-JP"?>']) {
      expect([mala, es(mala + cuerpo)]).toEqual([mala, false]);
    }
    const t0 = Date.now();
    expect(es('<!---->'.repeat(50) + 'x' + cuerpo)).toBe(false);
    expect(es('<!--'.repeat(1000))).toBe(false);
    expect(Date.now() - t0).toBeLessThan(200);
  });

  it('no acepta TIFF, GIF ni WebP por extensión, y un PNG renombrado a .svg o un SVG llamado .png no pasan', () => {
    for (const nombre of ['logo.tiff', 'logo.tif', 'logo.gif', 'logo.webp', 'logo.pdf']) {
      expect(validarContenido(nombre, 'image/gif', PNG, FORMATOS_LOGOTIPO)).toMatchObject({ ok: false, error: 'formato-no-permitido', mensaje: 'Formato no permitido. Usa PNG, JPG o SVG.' });
    }
    expect(validarContenido('logo.svg', 'image/svg+xml', PNG, FORMATOS_LOGOTIPO).ok).toBe(false);
    expect(validarContenido('logo.png', 'image/png', SVG, FORMATOS_LOGOTIPO).ok).toBe(false);
    expect(validarContenido('logo.svg', 'image/png', SVG, FORMATOS_LOGOTIPO)).toMatchObject({ ok: false, error: 'tipo-incoherente' });
  });

  it('svg no entra en postulaciones ni en entregas', () => {
    expect(FORMATOS_POSTULACION).not.toContain('svg');
    expect(FORMATOS_ENTREGA).not.toContain('svg');
    expect(validarContenido('logo.svg', 'image/svg+xml', SVG, FORMATOS_POSTULACION).ok).toBe(false);
    expect(validarContenido('logo.svg', 'image/svg+xml', SVG, FORMATOS_ENTREGA).ok).toBe(false);
    expect(validarContenido('logo.svg', 'image/svg+xml', SVG).ok).toBe(false);
  });
});
