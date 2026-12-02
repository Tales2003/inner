import type { Metadata, Viewport } from 'next';

export const metadata: Metadata = {
  title: 'Inner',
  description: 'Curtidas, seguidores e visualizações brasileiras para Instagram, TikTok e mais.',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#7b2ff7' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body style={{ margin: 0 }}>{children}</body>
    </html>
  );
}
