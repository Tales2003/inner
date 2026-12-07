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
  { n: '+59 MIL', t: 'PEDIDOS ENTREGUES' },
  { n: '+11 MIL', t: 'CLIENTES DIFERENTES' },
  { n: '+157', t: 'FEEDBACKS PÚBLICOS REAIS' },
];

// Comentários reais do Instagram da Inner: nome, @ e o texto exatamente como o cliente escreveu
// (copiados dos prints do Instagram @inner_solucoes enviados pelo Tales em 07/12)
type Comentario = { nome?: string; arroba: string; texto: string; verificado?: boolean };
const COMENTARIOS: Comentario[] = [
  { arroba: '_ariamakeup', texto: 'Atendimento super rápido, valor super em conta. Recomendo muito! 👏' },
  { arroba: 'joaomoraesluz', texto: 'Excelente atendimento, recomendo, podem confiar.' },
  { arroba: '__erlandia7', verificado: true, texto: 'Excelente recomendo 😍 vou indicar pra minha amigas 👯‍♀️' },
  { arroba: 'paulinho_marcks_cesar', texto: 'Fiz meu pedido ... 👏👏👏 é super rápido e seguro.. tá de parabéns 👏👏😍😍😍' },
  { arroba: 'isa_shoes_185', texto: 'Super indico,super atencioso..ajuda muito nas vendas..' },
  { arroba: 'eupereirathai', texto: 'Indico muito, muito atencioso e gentil, obrigada ❤️' },
  { arroba: 'obohrer', texto: 'Recomendo, podem irem sem medo, top.' },
  { arroba: 'asantissimatrindade', texto: 'Recomendo. Excelente e confio. Sou cliente fiel' },
  { arroba: 'tata_assessoria', texto: 'Confesso q fiquei com medo  mais ele é super atencioso👏👏👏' },
  { arroba: 'alexlimeiira', texto: 'Muito bom o atendimento recomendo a todos 💯' },
  { arroba: 'psicopjessica_neves', texto: 'Super indico, é real meus números subiram gratidão ❤️👏' },
  { arroba: 'jcarlossound', texto: 'Top das galáxias, melhor do Brasil' },
  { arroba: 'maeleiadeoya.oficial', texto: 'Super indico, muito simpático! Obrigada' },
  { arroba: 'rafaela_fernanda_06', texto: 'Parabéns amei super recomendo 👏👏' },
  { arroba: 'mariojs1996', texto: 'Muito top pode confiar 👏👏👏' },
  { arroba: 'tomassousa990', texto: 'Muito atencioso . Super indico 👏👏top' },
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
        display: 'block', width: '100%', boxSizing: 'border-box', padding: alto ? '20px 16px' : '16px 16px', lineHeight: 1, fontSize: alto ? 16 : 18,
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
        @keyframes vlzGlow { 0%,100% { box-shadow: 0 0 10px 2px #ffffff26, 0 0 25px 5px #ffffff14; } 50% { box-shadow: 0 0 15px 4px #ffffff40, 0 0 40px 10px #ffffff1f; } }
        .vlz-glow { animation: vlzGlow 3s ease-in-out infinite; }
        .vlz-trilho { display: flex; gap: 33px; overflow-x: auto; scroll-snap-type: x mandatory; padding: 0 20px 8px; scrollbar-width: none; }
        .vlz-trilho::-webkit-scrollbar { display: none; }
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
            Utilizamos inteligência artificial para fazer seus vídeos alcançarem milhares de pessoas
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
            SERA QUE FUNCIONA MESMO?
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
            {COMENTARIOS.length > 0 && (
              <div className="vlz-trilho" style={{ marginTop: 35 }}>
                {COMENTARIOS.map((c) => (
                  <div key={c.arroba + c.texto.slice(0, 10)} style={{ flex: '0 0 auto', width: 'min(21rem, 80vw)', minHeight: 136, boxSizing: 'border-box', scrollSnapAlign: 'center', borderRadius: 15, background: '#171717', border: '1px solid rgba(255,255,255,.05)', padding: '22px 23px 18px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                      <div style={{ display: 'flex', alignItems: 'center', minWidth: 0 }}>
                        <span aria-hidden style={{ flex: '0 0 auto', width: 34, height: 34, borderRadius: '50%', marginRight: 10, display: 'grid', placeItems: 'center', fontWeight: 700, fontSize: 14, color: '#fff', background: `linear-gradient(135deg, ${COR}, #7b2ff7)` }}>{c.arroba.replace(/[^a-z0-9]/gi, '').charAt(0).toUpperCase()}</span>
                        <div style={{ minWidth: 0 }}>
                          <p style={{ margin: 0, fontWeight: 700, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {c.arroba.replace(/^@/, '')}
                            {c.verificado && <svg width="12" height="12" viewBox="0 0 24 24" style={{ marginLeft: 5, verticalAlign: 'middle' }} aria-label="Verificado"><path fill="#3897f0" d="m12 1 2.6 2.1 3.3-.4.9 3.2 3 1.5-1 3.1 1 3.1-3 1.5-.9 3.2-3.3-.4L12 23l-2.6-2.1-3.3.4-.9-3.2-3-1.5 1-3.1-1-3.1 3-1.5.9-3.2 3.3.4z" /><path d="m7.5 12 3 3 6-6" stroke="#fff" strokeWidth="2" fill="none" /></svg>}
                          </p>
                          {c.nome && <p style={{ margin: 0, fontSize: 11, color: 'rgba(255,255,255,.45)' }}>{c.nome}</p>}
                        </div>
                      </div>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="#ff3040" aria-label="Curtido"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.8 4.5c2.2 0 3.7 1.3 5.2 3 1.5-1.7 3-3 5.2-3 3.8 0 5.9 3.9 4.4 7.3C19.5 16.4 12 21 12 21z" /></svg>
                    </div>
                    <p style={{ margin: '10px 0 0', fontSize: 12, lineHeight: 1.45 }}>{c.texto}</p>
                  </div>
                ))}
              </div>
            )}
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
