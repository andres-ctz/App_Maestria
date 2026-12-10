/** Cáusticas de la portada: manchas amplias e intensas que derivan muy despacio (transform), detrás de todo el contenido. */
export function CausticasPortada() {
  const mancha = (posicion: string, color: string, retraso: string) => (
    <div
      className={`portada-caustica absolute rounded-full ${posicion}`}
      style={{ background: `radial-gradient(closest-side, var(${color}), transparent 72%)`, animationDelay: retraso }}
    />
  )
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      {mancha("-top-[18%] -left-[10%] h-[78vmax] w-[78vmax]", "--caustica-1", "0s")}
      {mancha("top-[8%] -right-[22%] h-[64vmax] w-[64vmax]", "--caustica-2", "-16s")}
      {mancha("-bottom-[26%] left-[6%] h-[66vmax] w-[66vmax]", "--caustica-3", "-30s")}
      {mancha("-bottom-[30%] -right-[8%] h-[48vmax] w-[48vmax]", "--caustica-1", "-8s")}
    </div>
  )
}
