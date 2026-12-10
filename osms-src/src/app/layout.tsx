import type { Metadata, Viewport } from 'next';
import Script from 'next/script';
import { Shell } from '@/components/Shell';
import { AppProvider } from '@/lib/app';
import './globals.css';

export const metadata: Metadata = {
  title: 'OSMS — OGFIX Staff Management System',
  description: 'Sistem pengurusan pekerja OGFIX MANJUNG',
  manifest: '/osms/manifest.webmanifest',
  icons: { icon: '/osms/favicon.png', apple: '/osms/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'OSMS', statusBarStyle: 'default' },
};

export const viewport: Viewport = {
  themeColor: '#123E30',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

// Elak kelipan tema semasa halaman dibuka
const themeInit = `try{var t=localStorage.getItem('osms-theme')||'system';if(t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark')}catch(e){}`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ms" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInit }} />
        <Script src="/osms/config.js" strategy="beforeInteractive" />
      </head>
      <body className="font-sans text-neutral-900 dark:text-neutral-100">
        <AppProvider>
          <Shell>{children}</Shell>
        </AppProvider>
      </body>
    </html>
  );
}
