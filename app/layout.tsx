import type { Metadata } from 'next';
import { Heebo, Rubik } from 'next/font/google';
import '@/styles/tokens.css';
import '@/styles/globals.css';

const heebo = Heebo({
  subsets: ['hebrew', 'latin'],
  weight: ['400', '500', '700', '800'],
  variable: '--font-heebo',
  display: 'swap',
});

const rubik = Rubik({
  subsets: ['hebrew', 'latin'],
  weight: ['600', '700', '800', '900'],
  variable: '--font-rubik',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'מגה גיים | Mega Game',
  description: 'קונסולת משחקי מסיבה בעברית — הטלוויזיה היא הבמה, הטלפון הוא השלט',
  manifest: '/manifest.json',
  themeColor: '#060711',
  // Already dark: keeps a phone browser's own dark mode from changing our colours.
  colorScheme: 'dark',
  // Content may use the full screen on notched phones; safe-area padding keeps it clear.
  viewport: { width: 'device-width', initialScale: 1, viewportFit: 'cover' },
  icons: {
    icon: [
      { url: '/icon.svg', type: 'image/svg+xml' },
      { url: '/brand/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: '/brand/apple-touch-icon.png',
  },
  // A browser that translates the page moves React's text around, and the screen breaks.
  other: { google: 'notranslate' },
  // The picture shown next to a link that someone sends.
  metadataBase: new URL('https://mega-game-black.vercel.app'),
  openGraph: {
    title: 'מגה גיים',
    description: 'משחקי מסיבה לטלוויזיה, והטלפונים של כולם הם השלטים',
    locale: 'he_IL',
    type: 'website',
    images: [{ url: '/brand/share.jpg', width: 1200, height: 630, alt: 'מגה גיים' }],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="he" dir="rtl" translate="no" className={`${heebo.variable} ${rubik.variable}`}>
      <body>{children}</body>
    </html>
  );
}
