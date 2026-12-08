import { EstadoPostulacion } from '../generated/prisma/enums.js';

describe('Estados de postulación', () => {
  it('QA-27: el enum tiene exactamente los ocho estados confirmados, sin «en_nivelacion» ni «retirada»', () => {
    expect(Object.values(EstadoPostulacion).sort()).toEqual(
      ['admitida', 'borrador', 'en_revision', 'lista_espera', 'no_admitida', 'pendiente_correccion', 'recibida', 'validada'],
    );
    expect(Object.values(EstadoPostulacion)).not.toContain('en_nivelacion');
    expect(Object.values(EstadoPostulacion)).not.toContain('retirada');
  });
});
