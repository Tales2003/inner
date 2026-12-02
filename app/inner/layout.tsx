import type { Metadata } from 'next';

// Nome e ícone da aba para a loja da Inner (loja.innersocial.com.br e statuscontingencia.com/inner).
// Substitui o "Status Contingência" que vem do layout principal do site.
export const metadata: Metadata = {
  title: { absolute: 'Inner | Engajamento para Instagram' },
  description: 'Curtidas, seguidores e visualizações brasileiras para Instagram, TikTok e mais. Pagamento por Pix e acompanhamento do pedido em tempo real.',
  icons: {
    icon: [{ url: '/inner-icone.png', type: 'image/png' }, { url: '/inner-icone.svg', type: 'image/svg+xml' }],
    shortcut: '/inner-icone.png',
    apple: '/inner-icone.png',
  },
  openGraph: {
    title: 'Inner | Engajamento para Instagram',
    description: 'Curtidas, seguidores e visualizações brasileiras. Pagamento por Pix.',
    siteName: 'Inner Soluções Digitais',
    url: 'https://loja.innersocial.com.br',
    locale: 'pt_BR',
    type: 'website',
  },
};

export default function LayoutInner({ children }: { children: React.ReactNode }) {
  return children;
}
