import type { Metadata } from 'next';
import Script from 'next/script';

const PIXEL_META = '2235548147392291';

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

// Pixel da Meta da loja: PageView aqui; ViewContent, InitiateCheckout, AddPaymentInfo e Purchase em page.tsx
export default function LayoutInner({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Script id="pixel-meta" strategy="afterInteractive">{`
!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}
(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
fbq('init','${PIXEL_META}');fbq('track','PageView');`}</Script>
      <noscript>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img height="1" width="1" style={{ display: 'none' }} alt="" src={`https://www.facebook.com/tr?id=${PIXEL_META}&ev=PageView&noscript=1`} />
      </noscript>
      {children}
    </>
  );
}
