import type { Metadata } from 'next';
import Script from 'next/script';
import { Inter } from 'next/font/google';
import Video from './Video';

// Página de anúncio da Inner (innersocial.com.br/viralize), no mesmo formato de página de vídeo (VSL):
// título, vídeo vertical, botão para a loja, números e chamada para os comentários no Instagram.
// Texto neutro de propósito: sem citar seguidores, curtidas ou engajamento (regra para anúncios na Meta).
const inter = Inter({ subsets: ['latin'], weight: ['400', '500', '600', '700', '900'], display: 'swap' });

const PIXEL_META = '1142632715225434';
const LOJA = 'https://loja.innersocial.com.br/';
const INSTAGRAM = 'https://www.instagram.com/inner_solucoes/';
const COR = '#F05209'; // laranja da Inner
const LARG = 'min(20.9375rem, calc(100vw - 40px))';

export const metadata: Metadata = {
  title: { absolute: 'Inner | Faça seu post chegar em milhares de pessoas' },
  description: 'A Inner impulsiona suas publicações para que elas cheguem em muito mais pessoas. Pagamento por Pix e acompanhamento do pedido em tempo real.',
  icons: { icon: [{ url: '/inner-icone.png', type: 'image/png' }], apple: '/inner-icone.png' },
  openGraph: {
    title: 'Inner | Faça seu post chegar em milhares de pessoas',
    description: 'Pagamento por Pix e acompanhamento do pedido em tempo real.',
    siteName: 'Inner Soluções Digitais', url: 'https://innersocial.com.br/viralize', locale: 'pt_BR', type: 'website',
  },
};

const NUMEROS = [
  { n: '+900', t: 'PEDIDOS ENTREGUES' },
  { n: '+670', t: 'CLIENTES ATENDIDOS' },
  { n: '+2.200', t: 'PESSOAS ATENDIDAS NO WHATSAPP' },
];

const brilho = (h: number | string) => ({
  pointerEvents: 'none' as const, position: 'absolute' as const, left: '50%', transform: 'translateX(-50%)', zIndex: 0,
  height: h, background: 'radial-gradient(50% 50% at 50% 50%, rgba(200,200,200,.5) 0%, rgba(150,150,150,.25) 40%, transparent 70%)',
  filter: 'blur(80px)', borderRadius: '40% 60% 55% 45% / 50% 40% 60% 50%',
});

function Seta() {
  return <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden><path d="M6 1v9M2 6.5 6 10.5 10 6.5" stroke="rgba(255,255,255,.52)" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

function BotaoBrilho({ href, children, alto = false }: { href: string; children: React.ReactNode; alto?: boolean }) {
  return (
    <div className="vlz-glow" style={{ position: 'relative', marginTop: 15, width: '100%', boxSizing: 'border-box', padding: 1, borderRadius: 999, background: 'linear-gradient(to bottom, #fff, #464646)' }}>
      <a href={href} style={{
        display: 'block', width: '100%', boxSizing: 'border-box', padding: alto ? '20px 16px' : '16px 16px', lineHeight: 1, fontSize: 18,
        borderRadius: 999, fontWeight: 900, textAlign: 'center', color: '#fff', textDecoration: 'none',
        background: 'linear-gradient(to right, #46464620, #ffffff20, #46464620), #141414',
      }}>{children}</a>
    </div>
  );
}

export default function Viralize() {
  return (
    <div className={inter.className} style={{ background: '#000', color: '#fff', minHeight: '100vh', overflowX: 'hidden', position: 'relative' }}>
      <style>{`
        @keyframes vlzGlow { 0%,100% { box-shadow: 0 0 0 rgba(255,255,255,0); } 50% { box-shadow: 0 0 22px rgba(255,255,255,.35); } }
        .vlz-glow { animation: vlzGlow 2.4s ease-in-out infinite; }
        html { scroll-behavior: smooth; }
      `}</style>
      <Script id="pixel-meta" strategy="afterInteractive">{`
!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}
(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
fbq('init','${PIXEL_META}');fbq('track','PageView');`}</Script>

      <main style={{ position: 'relative', paddingTop: 46 }}>
        <section style={{ position: 'relative', display: 'grid', justifyItems: 'center', width: LARG, margin: '0 auto', textAlign: 'center' }}>
          <div aria-hidden style={{ ...brilho(570), top: '10%', width: 340 }} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/viralize/logo.png" alt="Inner Soluções Digitais" width={150} height={33} style={{ position: 'relative', width: 150, height: 'auto', marginBottom: 33 }} />

          <h1 style={{ position: 'relative', maxWidth: '16ch', letterSpacing: '0.025em', fontSize: '2rem', fontWeight: 900, lineHeight: 1.2, margin: 0 }}>
            COMO FAZER PARA SEU POST <span style={{ display: 'block', color: COR }}>SER ENTREGUE</span> PARA MILHARES DE<span style={{ display: 'block', color: COR }}> PESSOAS?</span>
          </h1>
          <p style={{ position: 'relative', margin: '20px 0 31px', fontSize: 14, fontWeight: 500, color: '#767676', lineHeight: 1.1 }}>
            Impulsionamos as suas publicações para que elas cheguem em muito mais pessoas, com pagamento por Pix e acompanhamento em tempo real
          </p>
          <p style={{ position: 'relative', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 10, width: '100%', boxSizing: 'border-box', padding: '11px 16px', margin: 0, background: '#141414', borderRadius: 999, color: 'rgba(255,255,255,.52)', fontWeight: 500, fontSize: 14, border: '1px solid rgba(255,255,255,.15)' }}>
            <Seta />ASSISTA O VÍDEO ABAIXO<Seta />
          </p>

          <div style={{ position: 'relative', margin: '60px 0 22px', width: 'min(20rem, 100%)' }}>
            <Video src="/viralize/vsl.mp4" poster="/viralize/vsl-poster.jpg" cor={COR} />
          </div>
          <p style={{ position: 'relative', color: 'rgba(255,255,255,.22)', fontSize: 14, margin: 0 }}>ASSISTA AO VÍDEO PARA CONTINUAR</p>
          <BotaoBrilho href={LOJA}>QUERO VIRALIZAR</BotaoBrilho>
          <a href="#comentarios" style={{ position: 'relative', display: 'block', marginTop: 18, width: '100%', boxSizing: 'border-box', padding: '12px 16px', lineHeight: 1, background: 'rgba(255,255,255,.03)', borderRadius: 999, color: 'rgba(255,255,255,.3)', fontSize: 14, border: '1px solid rgba(255,255,255,.1)', textDecoration: 'none' }}>
            SERÁ QUE FUNCIONA MESMO?
          </a>
        </section>

        <div style={{ position: 'relative' }}>
          <div aria-hidden style={{ ...brilho(1400), top: 0, width: 400, borderRadius: '45% 55% 50% 50% / 55% 45% 55% 45%' }} />
          <section style={{ position: 'relative', padding: '120px 0', width: LARG, margin: '0 auto' }}>
            <ul style={{ display: 'grid', gap: 50, textAlign: 'center', listStyle: 'none', margin: 0, padding: 0 }}>
              {NUMEROS.map((x) => (
                <li key={x.t}>
                  <span style={{ fontWeight: 700, fontSize: 36, display: 'block' }}>{x.n}</span>
                  <span style={{ fontSize: 12, color: 'rgba(255,255,255,.8)' }}>{x.t}</span>
                </li>
              ))}
            </ul>
          </section>

          <section id="comentarios" style={{ position: 'relative', paddingBottom: 62 }}>
            <h2 style={{ textAlign: 'center', fontWeight: 900, fontSize: 24, margin: 0 }}>
              NÃO SOMOS NÓS FALANDO…<span style={{ color: COR }}><br />SÃO NOSSOS CLIENTES</span>
            </h2>
            <p style={{ margin: '20px auto 0', textAlign: 'center', color: 'rgba(118,118,118,.8)', fontSize: 14, maxWidth: '40ch', padding: '0 20px' }}>
              Não acredite só em palavras. Veja o que os nossos clientes dizem no Instagram.
            </p>
            <div style={{ width: LARG, margin: '40px auto 0' }}>
              <a href={INSTAGRAM} target="_blank" rel="noopener noreferrer" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, width: '100%', boxSizing: 'border-box', padding: '13px 16px', lineHeight: 1, background: 'rgba(70,70,70,.2)', borderRadius: 999, color: 'rgba(255,255,255,.3)', fontSize: 14, border: '1px solid rgba(255,255,255,.18)', textDecoration: 'none' }}>
                VER COMENTÁRIOS NO INSTAGRAM
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,.45)" strokeWidth="2" aria-hidden><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r="1" fill="rgba(255,255,255,.45)" /></svg>
              </a>
              <BotaoBrilho href={LOJA} alto>QUERO VIRALIZAR AGORA</BotaoBrilho>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
