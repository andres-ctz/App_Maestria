import { validarSvg } from './svg.js';

const svg = (interior: string, atributosRaiz = '') => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" ${atributosRaiz}>${interior}</svg>`);
const rechazado = (b: Buffer) => {
  const r = validarSvg(b);
  return r.ok ? null : r.motivo;
};

describe('lista blanca del SVG del logotipo (D-364, D-377)', () => {
  it('acepta un SVG simple con formas, degradados y recortes internos', () => {
    expect(validarSvg(svg('<rect width="10" height="10" fill="#0a3d62"/><circle cx="5" cy="5" r="3" fill="url(#g)" style="stroke:#fff;stroke-width:1"/>'))).toEqual({ ok: true });
    expect(
      validarSvg(
        Buffer.from(
          '<?xml version="1.0" encoding="UTF-8"?>\n<!-- logotipo -->\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="100" height="40">\n<defs><linearGradient id="g"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient><clipPath id="c"><rect width="5" height="5"/></clipPath></defs>\n<g clip-path="url(#c)"><path d="M0 0L10 10" fill="url(#g)"/></g>\n</svg>',
        ),
      ),
    ).toEqual({ ok: true });
  });

  it.each([
    ['script', '<script>alert(1)</script>'],
    ['script con CDATA', '<script><![CDATA[alert(1)]]></script>'],
    ['foreignObject', '<foreignObject width="5" height="5"/>'],
    ['image con enlace externo', '<image href="http://malo.example/a.png" width="5" height="5"/>'],
    ['image con xlink', '<image xlink:href="https://malo.example/a.png"/>'],
    ['texto', '<text x="0" y="5">Hola</text>'],
    ['elemento style', '<style>rect{fill:red}</style>'],
    ['enlace a', '<a href="https://malo.example"><rect width="1" height="1"/></a>'],
    ['animación', '<rect width="1" height="1"><animate attributeName="x" to="5"/></rect>'],
    ['set', '<rect width="1" height="1"><set attributeName="x" to="5"/></rect>'],
    ['iframe', '<iframe src="x"/>'],
    ['use', '<defs><rect id="a" width="1" height="1"/></defs><use href="#a"/>'],
    ['onload en un elemento', '<rect width="1" height="1" onload="alert(1)"/>'],
    ['onclick en un elemento', '<rect width="1" height="1" onclick="alert(1)"/>'],
    ['href externo en gradiente', '<linearGradient id="g" href="http://malo.example/x.svg#a"/>'],
    ['fill con url externa', '<rect width="1" height="1" fill="url(http://malo.example/x.svg#a)"/>'],
    ['style con url externa', '<rect width="1" height="1" style="fill:url(https://malo.example/a)"/>'],
    ['style con @import', '<rect width="1" height="1" style="@import url(#a)"/>'],
    ['javascript:', '<rect width="1" height="1" fill="javascript:alert(1)"/>'],
    ['entidad en un atributo', '<rect width="1" height="1" fill="&#x23;000"/>'],
    ['atributo desconocido', '<rect width="1" height="1" data-x="1"/>'],
    ['texto suelto', 'hola<rect width="1" height="1"/>'],
    ['elemento con prefijo', '<svg:rect width="1" height="1"/>'],
    ['xi:include', '<xi:include href="file:///etc/passwd"/>'],
    ['raíz doble', '</svg><svg xmlns="http://www.w3.org/2000/svg"/>'],
  ])('rechaza %s', (_n, interior) => {
    expect(rechazado(svg(interior))).not.toBeNull();
  });

  it('rechaza DOCTYPE, ENTITY y CDATA aunque estén al inicio', () => {
    expect(rechazado(Buffer.from('<?xml version="1.0"?><!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd"><svg xmlns="http://www.w3.org/2000/svg"/>'))).toMatch(/DOCTYPE/);
    expect(rechazado(Buffer.from('<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg xmlns="http://www.w3.org/2000/svg"/>'))).toMatch(/DOCTYPE|entidades/);
    expect(rechazado(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><![CDATA[x]]></svg>'))).not.toBeNull();
  });

  it('rechaza un xmlns distinto del estándar, etiquetas sin cerrar y contenido que no es SVG', () => {
    expect(rechazado(Buffer.from('<svg xmlns="http://malo.example/ns"><rect width="1" height="1"/></svg>'))).not.toBeNull();
    expect(rechazado(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><g></svg>'))).not.toBeNull();
    expect(rechazado(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><rect'))).not.toBeNull();
    expect(rechazado(Buffer.from('<html></html>'))).not.toBeNull();
  });

  it('rechaza un atributo repetido y demasiados niveles de anidación', () => {
    expect(rechazado(svg('<rect width="1" width="2" height="1"/>'))).toMatch(/repite/);
    expect(rechazado(svg('<g>'.repeat(40) + '</g>'.repeat(40)))).toMatch(/niveles/);
  });

  it('solo admite la declaración <?xml version encoding=UTF-8 standalone?>: otras instrucciones de procesamiento se rechazan', () => {
    const cuerpo = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>';
    for (const ok of ['<?xml version="1.0"?>', '<?xml version="1.1" encoding="utf-8" standalone="yes"?>', "<?xml version='1.0' encoding='UTF-8'?>"]) {
      expect([ok, rechazado(Buffer.from(ok + cuerpo))]).toEqual([ok, null]);
    }
    for (const mala of [
      '<?xml-stylesheet href="x.css"?>',
      '<?xml-model href="x.rng"?>',
      '<?xml version="1.0" encoding="UTF-7"?>',
      '<?xml version="1.0" encoding="ISO-2022-JP"?>',
      '<?xml version="2.0"?>',
      '<?php echo 1 ?>',
    ]) {
      expect([mala, rechazado(Buffer.from(mala + cuerpo))]).toEqual([mala, expect.any(String)]);
    }
    expect(rechazado(Buffer.from(`<?xml version="1.0"?><?xml-stylesheet href="x"?>${cuerpo}`))).not.toBeNull();
    expect(rechazado(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg"><?pi x?></svg>`))).not.toBeNull();
  });

  it('es lineal: 2 MB de «<!--» sin cerrar o comentarios vacíos seguidos terminan en menos de 200 ms', () => {
    const t0 = Date.now();
    expect(rechazado(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg">' + '<!--'.repeat(512 * 1024)))).not.toBeNull();
    expect(rechazado(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg">' + '<!---->'.repeat(280_000) + '</svg>'))).toBeNull();
    expect(rechazado(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg">' + ' '.repeat(2 * 1024 * 1024)))).not.toBeNull();
    expect(Date.now() - t0).toBeLessThan(200);
  });
});
