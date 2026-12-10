/** Cáusticas amplias e intensas de las pantallas públicas: el mismo fondo del producto, con más color (Persuade). */
export function CausticasIntensas() {
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 -z-10"
      style={{
        background: [
          "radial-gradient(ellipse 900px 640px at 20% -6%, var(--caustica-1), transparent 70%)",
          "radial-gradient(ellipse 760px 640px at 96% 30%, var(--caustica-2), transparent 70%)",
          "radial-gradient(ellipse 820px 600px at 8% 98%, var(--caustica-3), transparent 70%)",
          "radial-gradient(ellipse 520px 420px at 72% 104%, var(--caustica-1), transparent 70%)",
        ].join(","),
      }}
    />
  )
}
