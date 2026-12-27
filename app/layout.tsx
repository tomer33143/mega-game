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
    icon: '/icon-192.svg',
    apple: '/icon-192.svg',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="he" dir="rtl" className={`${heebo.variable} ${rubik.variable}`}>
      <body>{children}</body>
    </html>
  );
}
