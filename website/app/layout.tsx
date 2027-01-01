import type { Metadata } from 'next';
import { Inter, JetBrains_Mono } from 'next/font/google';
import { DocsLayout } from 'fumadocs-ui/layouts/notebook';
import { Logo } from '@/components/logo';
import { Provider } from '@/components/provider';
import { source } from '@/lib/source';
import { homepage } from '@/package.json';
import './global.css';

const sans = Inter({ subsets: ['latin'], variable: '--font-inter' });
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-jetbrains-mono' });

export const metadata: Metadata = {
  metadataBase: new URL(homepage),
  title: { default: 'A2B Protocol', template: '%s - A2B Protocol' },
  openGraph: { siteName: 'A2B Protocol', type: 'website' },
};

export default function Layout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <body className="flex min-h-screen flex-col font-sans">
        <Provider>
          <DocsLayout
            tree={source.getPageTree()}
            tabMode="navbar"
            nav={{ mode: 'top', title: <Logo /> }}
            githubUrl="https://github.com/CodeWithInferno/a2bprotocol"
            sidebar={{ collapsible: false }}
          >
            {children}
          </DocsLayout>
        </Provider>
      </body>
    </html>
  );
}
