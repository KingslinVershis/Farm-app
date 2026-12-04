import { Suspense } from 'react';
import type { Metadata, Viewport } from 'next';
import dynamic from 'next/dynamic';
import '@flaticon/flaticon-uicons/css/regular/rounded.css';
import './globals.css';
import { AppShell } from '@/components/layout/AppShell';
import { TopProgressBar } from '@/components/layout/TopProgressBar';
import { CurtainsIris } from '@/components/reactbits/CurtainsIris';
import { LanguageProvider } from '@/components/providers/LanguageProvider';
import { ThemeProvider } from '@/components/providers/ThemeProvider';

const DevAgentation =
  process.env.NODE_ENV === 'development'
    ? dynamic(() => import('agentation').then((mod) => mod.Agentation))
    : null;

import { AntdRegistry } from '@ant-design/nextjs-registry';
import { App as AntdApp } from 'antd';
import { AntdStaticBridge } from '@/components/providers/AntdStaticBridge';

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  title: 'Precision Farm Management OS',
  description: 'Production-ready Next.js App Router farm dashboard with telemetry, IoT sensors, and smart irrigation.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" data-theme="dark" className="dark" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              try {
                var savedTheme = localStorage.getItem('farmhub_theme') || localStorage.getItem('agripulse_theme');
                if (savedTheme === 'light' || savedTheme === 'dark') {
                  document.documentElement.setAttribute('data-theme', savedTheme);
                  document.documentElement.classList.remove('dark', 'light');
                  document.documentElement.classList.add(savedTheme);
                }
              } catch(e) {}
            `,
          }}
        />
      </head>
      <body className="bg-app text-text-main antialiased selection:bg-emerald-500 selection:text-slate-950">
        <Suspense fallback={null}>
          <TopProgressBar />
        </Suspense>
        <AntdRegistry>
          <ThemeProvider>
            <AntdApp>
              <AntdStaticBridge />
              <Suspense fallback={null}>
                <CurtainsIris />
              </Suspense>
              <LanguageProvider>
                {DevAgentation && <DevAgentation />}
                <AppShell>{children}</AppShell>
              </LanguageProvider>
            </AntdApp>
          </ThemeProvider>
        </AntdRegistry>
      </body>
    </html>
  );
}
