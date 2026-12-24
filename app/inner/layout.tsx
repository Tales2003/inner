import type { Metadata, Viewport } from 'next';
import Script from 'next/script';

const PIXEL_META = '1142632715225434';
const GTM_ID = 'GTM-52FT5NM3';

// Nome e ícone da aba para a loja da Inner (innersocial.com.br e statuscontingencia.com/inner).
// Substitui o "Status Contingência" que vem do layout principal do site.
export const metadata: Metadata = {
  title: { absolute: 'Inner | Engajamento para Instagram' },
  description: 'Curtidas, seguidores e visualizações brasileiras para Instagram, TikTok e mais. Pagamento por Pix e acompanhamento do pedido em tempo real.',
  icons: {
    icon: [{ url: '/inner-icone.png', type: 'image/png' }, { url: '/inner-icone.svg', type: 'image/svg+xml' }],
    shortcut: '/inner-icone.png',
    apple: '/loja-180.png',
  },
  // App da loja: instalável no celular (Android pelo Chrome, iPhone pelo Safari em Adicionar à Tela de Início)
  manifest: '/loja.webmanifest',
  appleWebApp: { capable: true, title: 'Inner', statusBarStyle: 'black' },
  openGraph: {
    title: 'Inner | Engajamento para Instagram',
    description: 'Curtidas, seguidores e visualizações brasileiras. Pagamento por Pix.',
    siteName: 'Inner Soluções Digitais',
    url: 'https://innersocial.com.br',
    locale: 'pt_BR',
    type: 'website',
  },
};

export const viewport: Viewport = { themeColor: '#0f0f11' };

// Pixel da Meta da loja: PageView aqui; ViewContent, InitiateCheckout, AddPaymentInfo e Purchase em page.tsx
export default function LayoutInner({ children }: { children: React.ReactNode }) {
  return (
    <>
      {/* Google Tag Manager da loja (tags do Google Ads ficam configuradas dentro do GTM) */}
      <Script id="gtm" strategy="afterInteractive">{`
(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
})(window,document,'script','dataLayer','${GTM_ID}');
window.gtag=window.gtag||function(){window.dataLayer.push(arguments);};window.gtag('js',new Date());`}</Script>
      <noscript>
        <iframe src={`https://www.googletagmanager.com/ns.html?id=${GTM_ID}`} height="0" width="0" style={{ display: 'none', visibility: 'hidden' }} />
      </noscript>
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
