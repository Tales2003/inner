import type { Metadata } from 'next';
import Script from 'next/script';
import { Anton, Inter } from 'next/font/google';

// Página de anúncio da Inner (innersocial.com.br/viralize).
// Texto neutro de propósito: sem citar seguidores, curtidas ou engajamento (regra para anúncios na Meta).
const anton = Anton({ weight: '400', subsets: ['latin'], display: 'swap' });
const inter = Inter({ subsets: ['latin'], weight: ['400', '600', '700', '800'], display: 'swap' });

const PIXEL_META = '1142632715225434';
const LOJA = 'https://loja.innersocial.com.br/';

export const metadata: Metadata = {
  title: { absolute: 'Inner | Faça seu conteúdo chegar mais longe' },
  description: 'A Inner ajuda o seu conteúdo a chegar em muito mais pessoas, com pagamento por Pix e acompanhamento do pedido em tempo real.',
  icons: { icon: [{ url: '/inner-icone.png', type: 'image/png' }], apple: '/inner-icone.png' },
  openGraph: {
    title: 'Inner | Faça seu conteúdo chegar mais longe',
    description: 'Pagamento por Pix e acompanhamento do pedido em tempo real.',
    siteName: 'Inner Soluções Digitais',
    url: 'https://innersocial.com.br/viralize',
    locale: 'pt_BR',
    type: 'website',
  },
};

const LARANJA = '#F05209';
const MARROM = '#4A1406';
const CREME = '#F6E4CC';

// Números reais do painel (07/12/2026), arredondados para baixo
const NUMEROS = [
  { n: '+900', t: 'Pedidos entregues' },
  { n: '+670', t: 'Clientes atendidos' },
  { n: '+2.200', t: 'Pessoas atendidas no WhatsApp' },
];

const PASSOS = [
  { n: '1', t: 'Escolha o seu plano', d: 'Veja as opções na loja e escolha a que faz sentido para o seu momento.' },
  { n: '2', t: 'Mande o link do conteúdo', d: 'Informe a publicação ou o perfil que vai receber. Nunca pedimos senha.' },
  { n: '3', t: 'Pague por Pix', d: 'O pagamento é confirmado na hora e o pedido começa automaticamente.' },
  { n: '4', t: 'Acompanhe em tempo real', d: 'Você recebe um link para acompanhar cada etapa do seu pedido.' },
];

const PORQUE = [
  { t: 'Sem senha', d: 'Trabalhamos só com o link público. Sua conta continua 100% com você.' },
  { t: 'Início rápido', d: 'Assim que o Pix cai, o pedido entra em processamento.' },
  { t: 'Atendimento no WhatsApp', d: 'Ficou com dúvida? Nossa equipe responde por lá.' },
  { t: 'Pedido acompanhado', d: 'Você vê o andamento do seu pedido em tempo real.' },
];

function Botao({ href, children, claro = false }: { href: string; children: React.ReactNode; claro?: boolean }) {
  return (
    <a
      href={href}
      style={{
        display: 'block', width: '100%', maxWidth: 440, margin: '0 auto', boxSizing: 'border-box', textAlign: 'center',
        padding: '20px 16px', borderRadius: 999, fontWeight: 800, fontSize: 'clamp(15px, 4.4vw, 18px)', whiteSpace: 'nowrap', letterSpacing: 0.3, textDecoration: 'none',
        background: claro ? 'transparent' : CREME, color: claro ? CREME : MARROM,
        border: claro ? `2px solid ${CREME}` : 'none', boxShadow: claro ? 'none' : '0 10px 30px rgba(0,0,0,.18)',
      }}
    >
      {children}
    </a>
  );
}

export default function Viralize() {
  return (
    <div className={inter.className} style={{ background: LARANJA, color: CREME, minHeight: '100vh', overflow: 'hidden', position: 'relative' }}>
      <Script id="pixel-meta" strategy="afterInteractive">{`
!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}
(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
fbq('init','${PIXEL_META}');fbq('track','PageView');`}</Script>

      {/* Círculos do fundo, iguais aos dos criativos */}
      <div aria-hidden style={{ position: 'absolute', width: 900, height: 900, borderRadius: '50%', background: '#F4661C', right: -520, top: -460 }} />
      <div aria-hidden style={{ position: 'absolute', width: 700, height: 700, borderRadius: '50%', background: '#DE4905', left: -480, top: 900 }} />

      <main style={{ position: 'relative', maxWidth: 720, margin: '0 auto', padding: '28px 20px 64px' }}>
        <header style={{ display: 'flex', justifyContent: 'center', marginBottom: 36 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/viralize/logo.png" alt="Inner Soluções Digitais" width={220} height={48} style={{ width: 220, height: 'auto' }} />
        </header>

        <section style={{ textAlign: 'center' }}>
          <h1 className={anton.className} style={{ color: MARROM, fontWeight: 400, textTransform: 'uppercase', fontSize: 'clamp(40px, 10vw, 72px)', lineHeight: 1, margin: '0 0 18px' }}>
            Como fazer o seu conteúdo chegar em <span style={{ color: CREME }}>muito mais pessoas?</span>
          </h1>
          <p style={{ fontSize: 19, lineHeight: 1.5, maxWidth: 560, margin: '0 auto 32px', fontWeight: 600 }}>
            A Inner dá o empurrão que o seu post precisa para ganhar movimento e ser visto, com pagamento por Pix e acompanhamento do pedido em tempo real.
          </p>
          <div style={{ display: 'grid', gap: 14 }}>
            <Botao href={LOJA}>QUERO VIRALIZAR →</Botao>
            <Botao href="#como-funciona" claro>SERÁ QUE FUNCIONA MESMO?</Botao>
          </div>
        </section>

        <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, margin: '48px 0' }}>
          {NUMEROS.map((x) => (
            <div key={x.t} style={{ background: MARROM, borderRadius: 22, padding: '22px 18px', textAlign: 'center' }}>
              <div className={anton.className} style={{ fontSize: 48, lineHeight: 1, color: CREME }}>{x.n}</div>
              <div style={{ marginTop: 8, fontSize: 14, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.6, opacity: 0.9 }}>{x.t}</div>
            </div>
          ))}
        </section>

        <section id="como-funciona" style={{ scrollMarginTop: 20 }}>
          <h2 className={anton.className} style={{ color: MARROM, fontWeight: 400, fontSize: 'clamp(32px, 8vw, 52px)', textTransform: 'uppercase', textAlign: 'center', lineHeight: 1.05, margin: '0 0 8px' }}>
            Simples assim
          </h2>
          <p style={{ textAlign: 'center', margin: '0 0 24px', fontWeight: 600 }}>Do pedido ao resultado, sem complicação.</p>
          <div style={{ display: 'grid', gap: 12 }}>
            {PASSOS.map((p) => (
              <div key={p.n} style={{ display: 'flex', gap: 16, alignItems: 'flex-start', background: CREME, color: MARROM, borderRadius: 22, padding: '18px 20px' }}>
                <div className={anton.className} style={{ flex: '0 0 auto', width: 48, height: 48, borderRadius: '50%', background: LARANJA, color: CREME, display: 'grid', placeItems: 'center', fontSize: 26 }}>{p.n}</div>
                <div>
                  <div style={{ fontWeight: 800, fontSize: 18 }}>{p.t}</div>
                  <div style={{ fontSize: 15, lineHeight: 1.45, marginTop: 4 }}>{p.d}</div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section style={{ margin: '48px 0' }}>
          <h2 className={anton.className} style={{ color: MARROM, fontWeight: 400, fontSize: 'clamp(32px, 8vw, 52px)', textTransform: 'uppercase', textAlign: 'center', lineHeight: 1.05, margin: '0 0 24px' }}>
            Por que a Inner?
          </h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
            {PORQUE.map((p) => (
              <div key={p.t} style={{ border: `2px solid ${CREME}`, borderRadius: 22, padding: '18px 20px' }}>
                <div style={{ fontWeight: 800, fontSize: 18 }}>{p.t}</div>
                <div style={{ fontSize: 15, lineHeight: 1.45, marginTop: 4, opacity: 0.95 }}>{p.d}</div>
              </div>
            ))}
          </div>
        </section>

        <section style={{ textAlign: 'center', background: MARROM, borderRadius: 28, padding: '32px 20px' }}>
          <h2 className={anton.className} style={{ fontWeight: 400, fontSize: 'clamp(30px, 8vw, 48px)', textTransform: 'uppercase', lineHeight: 1.05, margin: '0 0 10px' }}>
            Pronto para chegar mais longe?
          </h2>
          <p style={{ margin: '0 0 22px', fontWeight: 600 }}>Acesse a loja, escolha o seu plano e comece hoje.</p>
          <Botao href={LOJA}>QUERO VIRALIZAR AGORA →</Botao>
          <p style={{ margin: '16px 0 0', fontSize: 14, opacity: 0.85 }}>innersocial.com.br</p>
        </section>

        <footer style={{ textAlign: 'center', fontSize: 12, opacity: 0.8, marginTop: 32, lineHeight: 1.6 }}>
          Inner Soluções Digitais · Pagamento por Pix<br />
          Não temos ligação com o Instagram ou a Meta.
        </footer>
      </main>
    </div>
  );
}
