import type { Metadata, Viewport } from 'next';
import { Atkinson_Hyperlegible, Big_Shoulders } from 'next/font/google';
import './globals.css';
import { DAYLIGHT_SCRIPT } from '@/lib/daylight';

const body = Atkinson_Hyperlegible({ variable: '--nf-body', subsets: ['latin'], weight: ['400', '700'] });
const sign = Big_Shoulders({ variable: '--nf-sign', subsets: ['latin'], weight: ['700', '800'] });

export const metadata: Metadata = {
  title: 'Climb',
  description: 'Tasks, schedule, study, money and food. One minute of study is one metre up.',
  appleWebApp: { capable: true, title: 'Climb', statusBarStyle: 'default' },
};

export const viewport: Viewport = { themeColor: '#F4F6F7', viewportFit: 'cover', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    // The inline script sets day or night before first paint; it changes <html>'s class, hence suppressHydrationWarning.
    <html lang="en" className={`${body.variable} ${sign.variable} antialiased`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: DAYLIGHT_SCRIPT }} /></head>
      <body className="min-h-dvh font-sans">{children}</body>
    </html>
  );
}
