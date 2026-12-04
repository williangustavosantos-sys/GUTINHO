import type { Metadata, Viewport } from 'next';
import { DM_Sans, JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['500', '600', '700', '800'],
  variable: '--font-plus-jakarta',
  display: 'swap',
});

const dmSans = DM_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-dm-sans',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'GUTO — Sistema Operacional Pessoal da Dupla',
  description:
    'Sistema operacional pessoal integrado da Dupla para conversa ativa, missão de treino, plano alimentar, arena, evolução do avatar e percurso.',
  openGraph: {
    title: 'GUTO — Sistema Operacional Pessoal da Dupla',
    description:
      'Sistema operacional pessoal integrado da Dupla para conversa ativa, missão de treino, plano alimentar, arena, evolução do avatar e percurso.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'GUTO — Sistema Operacional Pessoal da Dupla',
    description:
      'Sistema operacional pessoal integrado da Dupla para conversa ativa, missão de treino, plano alimentar, arena, evolução do avatar e percurso.',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#E6F0F8',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="pt-BR"
      className={`${plusJakarta.variable} ${dmSans.variable} ${jetbrainsMono.variable}`}
      suppressHydrationWarning
    >
      <body
        className="guto-backdrop text-[#0D2235] dark:text-slate-100 antialiased selection:bg-cyan-400/25 selection:text-[#082F49] dark:selection:bg-cyan-400/25 dark:selection:text-cyan-100"
        suppressHydrationWarning
      >
        {children}
      </body>
    </html>
  );
}
