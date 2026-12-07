import type { Logger } from '@nestjs/common';
import type { ArchivosService } from '../archivos/archivos.service.js';
import { nombreArchivoEliminado } from './reglas.js';
import type { ArchivoCandidato, Cliente } from './candidatos.service.js';

/**
 * Marca como eliminados (D-404) los archivos dados: la fila se conserva con estado `eliminado`, su fecha y un nombre neutro. Va en la
 * transacción del llamador; el contenido se borra después de confirmarla (`borrarContenidos`). Devuelve cuántas filas cambió.
 */
export async function marcarArchivosEliminados(tx: Cliente, archivos: ArchivoCandidato[], ahora: Date): Promise<number> {
  const porFormato = new Map<string, string[]>();
  for (const a of archivos) porFormato.set(a.formato, [...(porFormato.get(a.formato) ?? []), a.id]);
  let total = 0;
  for (const [formato, ids] of porFormato) {
    const { count } = await tx.archivo.updateMany({
      where: { id: { in: ids }, estado: { not: 'eliminado' } },
      data: { estado: 'eliminado', eliminadoEn: ahora, nombreOriginal: nombreArchivoEliminado(formato) },
    });
    total += count;
  }
  return total;
}

/**
 * Borra el contenido de los archivos ya marcados, con reintentos. Si alguno no se puede borrar devuelve su clave: la fila ya está
 * `eliminado` (la descarga es 404) y la tarea lo reintenta en las ejecuciones siguientes.
 */
export async function borrarContenidos(archivos: ArchivosService, claves: string[], logger: Logger, intentos = 3): Promise<string[]> {
  const fallidas: string[] = [];
  for (const clave of claves) {
    let hecho = false;
    for (let i = 0; i < intentos && !hecho; i += 1) {
      try {
        await archivos.eliminarContenido(clave);
        hecho = true;
      } catch (e) {
        if (i === intentos - 1) logger.warn(`No se pudo borrar el contenido ${clave}: ${String(e)}`);
      }
    }
    if (!hecho) fallidas.push(clave);
  }
  return fallidas;
}
