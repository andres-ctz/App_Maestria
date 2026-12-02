/** Milisegundos que la zona va por delante (o por detrás) de UTC en ese instante. */
export function desfase(instante: number, zona: string): number {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: zona,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(instante));
  const v = (tipo: string) => Number(partes.find((p) => p.type === tipo)!.value);
  const local = Date.UTC(v('year'), v('month') - 1, v('day'), v('hour'), v('minute'), v('second'));
  return local - Math.floor(instante / 1000) * 1000;
}

/**
 * Instante en que termina el día AAAA-MM-DD en la zona institucional (D-059, D-047): la
 * medianoche del día siguiente. La oferta vence en ese instante.
 */
export function finDelDiaEnZona(fecha: string, zona: string): Date {
  const siguiente = new Date(`${fecha}T00:00:00Z`);
  siguiente.setUTCDate(siguiente.getUTCDate() + 1);
  const objetivo = siguiente.getTime();
  let instante = objetivo;
  // Dos pasadas bastan, incluso si el desfase cambia justo ese día.
  for (let i = 0; i < 2; i += 1) instante = objetivo - desfase(instante, zona);
  return new Date(instante);
}

/** Día AAAA-MM-DD (zona institucional) al que pertenece la fecha límite de una oferta. */
export function diaDelLimite(fechaLimite: Date, zona: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(fechaLimite.getTime() - 1),
  );
}

export function ddMmAaaa(iso: string): string {
  const [a, m, d] = iso.split('-');
  return `${d}/${m}/${a}`;
}
