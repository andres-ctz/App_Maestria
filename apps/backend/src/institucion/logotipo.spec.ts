import sharp from 'sharp';
import { configurarSharp, procesarLogotipo } from './logotipo.js';

const png = (ancho: number, alto: number) => sharp({ create: { width: ancho, height: alto, channels: 4, background: { r: 10, g: 60, b: 100, alpha: 1 } } }).png().toBuffer();
const jpg = (ancho: number, alto: number) => sharp({ create: { width: ancho, height: alto, channels: 3, background: '#0a3d62' } }).jpeg().toBuffer();
const error = async (p: Promise<unknown>): Promise<{ error: string; mensaje: string }> => {
  try {
    await p;
  } catch (e) {
    return (e as { getResponse: () => { error: string; mensaje: string } }).getResponse();
  }
  throw new Error('Se esperaba un error');
};

describe('procesamiento del logotipo (D-364, D-365, D-377)', () => {
  it('un PNG de 2000×500 sale de 512×128 (mantiene proporciones) y es PNG', async () => {
    const r = await procesarLogotipo(await png(2000, 500));
    expect([r.ancho, r.alto]).toEqual([512, 128]);
    expect((await sharp(r.png).metadata()).format).toBe('png');
  });

  it('un JPG apaisado y uno vertical caben en 512×512', async () => {
    const a = await procesarLogotipo(await jpg(1024, 256));
    expect([a.ancho, a.alto]).toEqual([512, 128]);
    const b = await procesarLogotipo(await jpg(300, 1200));
    expect([b.ancho, b.alto]).toEqual([128, 512]);
  });

  it('un PNG pequeño no se amplía', async () => {
    const r = await procesarLogotipo(await png(100, 100));
    expect([r.ancho, r.alto]).toEqual([100, 100]);
  });

  it('un SVG válido sale como PNG de 512 px en su lado mayor, sin perder proporciones', async () => {
    const r = await procesarLogotipo(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="10"><rect width="40" height="10" fill="#0a3d62"/></svg>'));
    expect([r.ancho, r.alto]).toEqual([512, 128]);
    expect((await sharp(r.png).metadata()).format).toBe('png');
  });

  it('un SVG sin width ni height pero con viewBox también se procesa', async () => {
    const r = await procesarLogotipo(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><circle cx="10" cy="10" r="8" fill="#c00"/></svg>'));
    expect(Math.max(r.ancho, r.alto)).toBe(512);
  });

  it('un SVG fuera de la lista blanca se rechaza con svg-no-permitido y el motivo', async () => {
    const e = await error(procesarLogotipo(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')));
    expect(e.error).toBe('svg-no-permitido');
    expect(e.mensaje).toMatch(/script/);
  });

  it('una imagen de más de 4096×4096 píxeles se rechaza (bomba de píxeles)', async () => {
    const e = await error(procesarLogotipo(await png(5000, 5000)));
    expect(e.error).toBe('imagen-demasiado-grande');
  });

  it('un SVG con dimensiones enormes (vectorial) se rasteriza a 512 px en vez de rechazarse', async () => {
    const r = await procesarLogotipo(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100000" height="100000"><rect width="1" height="1"/></svg>'));
    expect([r.ancho, r.alto]).toEqual([512, 512]);
  });

  it('TIFF y GIF no se cargan: solo PNG, JPEG y SVG están habilitados', async () => {
    configurarSharp();
    const tiff = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#f00' } }).tiff().toBuffer();
    const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
    expect((await error(procesarLogotipo(tiff))).error).toBe('imagen-no-valida');
    expect((await error(procesarLogotipo(gif))).error).toBe('imagen-no-valida');
    await expect(sharp(tiff).metadata()).rejects.toThrow();
    await expect(sharp(gif).metadata()).rejects.toThrow();
  });

  it('un archivo dañado se rechaza con imagen-no-valida', async () => {
    const buena = await png(50, 50);
    expect((await error(procesarLogotipo(buena.subarray(0, 40)))).error).toBe('imagen-no-valida');
    expect((await error(procesarLogotipo(Buffer.from('no es una imagen')))).error).toBe('imagen-no-valida');
  });
});

describe('SVG vectorial grande (D-364)', () => {
  it('un SVG con width/height de 5000 no se rechaza por el límite de 4096 px: sale de 512 px', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="5000" height="2500" viewBox="0 0 100 50"><rect width="100" height="50" fill="#0a3d62"/></svg>');
    const r = await procesarLogotipo(svg);
    expect([r.ancho, r.alto]).toEqual([512, 256]);
  });
});
