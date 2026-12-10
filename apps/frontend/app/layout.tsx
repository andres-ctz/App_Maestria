import type { Metadata, Viewport } from 'next'
import { connection } from 'next/server'
import { Geist_Mono, Onest, Unbounded } from 'next/font/google'
import { ThemeProvider } from '@/components/providers/theme-provider'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Toaster } from '@/components/ui/sonner'
import { institucion } from '@/lib/config/institucion'
import { EstiloTema } from '@/components/institucion/estilo-tema'
import { obtenerConfiguracionPublica } from '@/lib/institucion/publica'
import './globals.css'

const onest = Onest({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--font-onest', display: 'swap' })
const unbounded = Unbounded({ subsets: ['latin'], weight: ['500', '600'], variable: '--font-unbounded', display: 'swap' })
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono' })

/** El título usa el nombre de la institución configurado (§3.1); sin backend, el predeterminado. */
export async function generateMetadata(): Promise<Metadata> {
  await connection()
  const { nombre } = await obtenerConfiguracionPublica()
  return {
    title: {
      default: `${nombre} · ${institucion.titulo}`,
      template: `%s · ${nombre}`,
    },
    description: institucion.descripcion,
    icons: {
      icon: [
        {
          url: '/icon-light-32x32.png',
          media: '(prefers-color-scheme: light)',
        },
        {
          url: '/icon-dark-32x32.png',
          media: '(prefers-color-scheme: dark)',
        },
        {
          url: '/icon.svg',
          type: 'image/svg+xml',
        },
      ],
      apple: '/apple-icon.png',
    },
  }
}

export const viewport: Viewport = {
  colorScheme: 'light dark',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#eef2f8' },
    { media: '(prefers-color-scheme: dark)', color: '#0a1224' },
  ],
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="es" suppressHydrationWarning className={`${onest.variable} ${unbounded.variable} ${geistMono.variable}`}>
      <body className="font-sans antialiased">
        <EstiloTema />
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          <TooltipProvider>
            {children}
            <Toaster richColors position="top-right" />
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}
