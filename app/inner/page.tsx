'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

/*
  Loja da Inner: https://statuscontingencia.com/inner  (arquivo app/inner/page.tsx)
  Vitrine dos pacotes, checkout com Pix e "Meus pedidos".
  Lê e grava pela função "loja" do Supabase. Os pedidos aparecem na aba Loja do painel.
*/

const LOJA_API =
  (process.env.NEXT_PUBLIC_PAINEL_URL || 'https://cpekajyfxpnwbwooklgd.supabase.co/functions/v1/painel').replace(/\/painel\/?$/, '/loja');

type Rede = 'instagram' | 'tiktok' | 'kwai' | 'facebook' | 'youtube' | 'whatsapp' | 'x';
type Pacote = {
  id: number; rede: Rede; categoria: string; quantidade: number | null; descricao: string | null;
  itens: string[] | null; preco: number; badge: string | null; alvo: 'perfil' | 'post'; personalizado?: boolean;
};
type Pedido = {
  codigo: string; rede: Rede; descricao: string; valor: number; status: string; link: string;
  criado_em: string; pago_em: string | null; concluido_em: string | null; pagamento: string;
  pix_copia_cola: string | null; pix_qr_base64: string | null; pendencia?: string | null;
  preco_cheio?: number | null; desconto_indicacao?: number; credito_usado?: number;
  corrigir_link?: 'post' | 'perfil' | null; pode_confirmar?: boolean; conferencia?: 'conferindo' | 'revisao' | null; aviso?: string | null;
};
const COMENTARIO_MAX = 150; // mesmo limite da função loja
type Tela = { tipo: 'inicio' } | { tipo: 'rede'; rede: Rede } | { tipo: 'pedido'; codigo: string } | { tipo: 'pedidos' } | { tipo: 'compra'; ref: string } | { tipo: 'indique' };

const REDES: { id: Rede; nome: string; sigla: string; cor: string; frase: string }[] = [
  { id: 'instagram', nome: 'Instagram', sigla: 'IG', cor: 'linear-gradient(135deg,#7b2ff7,#d6249f 55%,#ff7a45)', frase: 'Engajamento, seguidores, curtidas e visualizações' },
  { id: 'tiktok', nome: 'TikTok', sigla: 'TT', cor: 'linear-gradient(135deg,#111,#2b2b2b)', frase: 'Seguidores, curtidas e visualizações brasileiras' },
  { id: 'kwai', nome: 'Kwai', sigla: 'KW', cor: 'linear-gradient(135deg,#ff6a00,#ff9a3c)', frase: 'Seguidores, curtidas e visualizações brasileiras' },
  { id: 'facebook', nome: 'Facebook', sigla: 'FB', cor: 'linear-gradient(135deg,#1d5bd8,#3b82f6)', frase: 'Seguidores, curtidas, visualizações e lives' },
  { id: 'youtube', nome: 'YouTube', sigla: 'YT', cor: 'linear-gradient(135deg,#d90f0f,#ff4040)', frase: 'Inscritos, curtidas, visualizações e lives' },
  { id: 'whatsapp', nome: 'WhatsApp', sigla: 'WA', cor: 'linear-gradient(135deg,#128c4a,#25d366)', frase: 'Membros para o seu canal' },
  { id: 'x', nome: 'X (Twitter)', sigla: 'X', cor: 'linear-gradient(135deg,#0f0f0f,#3a3a3a)', frase: 'Curtidas e retweets' },
];
const STATUS: Record<string, { nome: string; cor: string }> = {
  aguardando_pagamento: { nome: 'Aguardando pagamento', cor: '#c27c00' },
  pago: { nome: 'Pagamento confirmado', cor: '#16a34a' },
  em_andamento: { nome: 'Em andamento', cor: '#7b2ff7' },
  concluido: { nome: 'Concluído', cor: '#16a34a' },
  cancelado: { nome: 'Cancelado', cor: '#dc2626' },
};
// Pedido pago que parou na conferência (link errado etc.): mostra isso no lugar do status
const STATUS_CORRIGIR = { nome: 'Aguardando correção', cor: '#c2410c' };
const STATUS_CONFERINDO = { nome: 'Conferindo link', cor: '#7b2ff7' };
const statusDe = (p: { status: string; pendencia?: string | null; conferencia?: string | null }) =>
  (p.pendencia ? STATUS_CORRIGIR : p.conferencia === 'conferindo' ? STATUS_CONFERINDO : STATUS[p.status] ?? { nome: p.status, cor: '#ccc' });

// Aviso obrigatório da PushinPay (termos de uso, item 4.10): aparece na oferta, antes do pagamento
const AVISO_PUSHINPAY = 'A PUSHIN PAY atua exclusivamente como processadora de pagamentos e não possui qualquer responsabilidade pela entrega, suporte, conteúdo, qualidade ou cumprimento da oferta dos serviços vendidos pela Inner. Dúvidas e suporte sobre o pedido são com a Inner.';
const reais = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const numero = (n: number) => n.toLocaleString('pt-BR');
const dataHora = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }).replace(',', ' às');

async function api<T>(corpo: Record<string, unknown>): Promise<T> {
  const r = await fetch(LOJA_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.erro ?? 'Não foi possível concluir. Tente de novo.');
  return j as T;
}

/* ===== Pixel da Meta (instalado em app/inner/layout.tsx) ===== */
// Eventos do Google (GTM): o mesmo evento da Meta vai para o dataLayer no formato de e-commerce do GA4,
// para o Google Ads usar como conversão (purchase com transaction_id evita contar a mesma venda duas vezes).
const EVENTO_GOOGLE: Record<string, string> = { ViewContent: 'view_item', InitiateCheckout: 'begin_checkout', AddPaymentInfo: 'add_payment_info', Purchase: 'purchase' };
function dl(nome: string, dados: Record<string, unknown> | undefined) {
  const ev = EVENTO_GOOGLE[nome];
  if (!ev) return;
  try {
    const w = window as unknown as { dataLayer?: unknown[] };
    w.dataLayer = w.dataLayer || [];
    const d = dados ?? {};
    const valor = Number(d.value ?? 0) || 0;
    w.dataLayer.push({ ecommerce: null });
    w.dataLayer.push({
      event: ev,
      ecommerce: {
        currency: 'BRL', value: valor,
        ...(ev === 'purchase' && d.order_id ? { transaction_id: String(d.order_id) } : {}),
        items: [{ item_name: String(d.content_name ?? 'Pedido'), item_category: String(d.content_category ?? ''), price: valor, quantity: 1 }],
      },
    });
  } catch { /* sem GTM */ }
}
function px(...args: unknown[]) {
  try { (window as unknown as { fbq?: (...a: unknown[]) => void }).fbq?.(...args); } catch { /* pixel bloqueado */ }
  if (args[0] === 'track' && typeof args[1] === 'string') dl(args[1], args[2] as Record<string, unknown> | undefined);
}
function cookie(nome: string) {
  try { return document.cookie.split('; ').find((c) => c.startsWith(nome + '='))?.split('=')[1] ?? ''; } catch { return ''; }
}

/* ===== Programa de indicação: o código do amigo fica guardado 30 dias no navegador ===== */
const CHAVE_INDICA = 'inner_indica';
function guardarIndicacao(codigo: string) {
  try { localStorage.setItem(CHAVE_INDICA, JSON.stringify({ codigo: codigo.toUpperCase(), em: Date.now() })); } catch { /* sem storage */ }
}
function codigoIndicacao(): string {
  try {
    const j = JSON.parse(localStorage.getItem(CHAVE_INDICA) ?? 'null');
    if (j?.codigo && Date.now() - Number(j.em) < 30 * 86400_000) return String(j.codigo);
  } catch { /* sem storage */ }
  return '';
}

function lerHash(): Tela {
  // Link direto de serviço sem # (o WhatsApp da IA manda assim): ?servico=instagram-seguidores
  if (typeof window !== 'undefined' && !window.location.hash) {
    const sv = new URLSearchParams(window.location.search).get('servico');
    const [r, ...resto] = String(sv ?? '').toLowerCase().split(/[-_/]+/).filter(Boolean);
    if (r && REDES.some((x) => x.id === r)) {
      window.history.replaceState(null, '', `${window.location.pathname}#/${r}${resto.length ? `/${resto.join('-')}` : ''}`);
      return { tipo: 'rede', rede: r as Rede };
    }
  }
  const h = (typeof window !== 'undefined' ? window.location.hash : '').replace(/^#\/?/, '');
  const [a, b] = h.split('/');
  if (REDES.some((r) => r.id === a)) return { tipo: 'rede', rede: a as Rede };
  if (a === 'pedido' && b) return { tipo: 'pedido', codigo: b.toUpperCase() };
  if (a === 'pedidos') return { tipo: 'pedidos' };
  if (a === 'compra' && b) return { tipo: 'compra', ref: b.toLowerCase() };
  if (a === 'indique') return { tipo: 'indique' };
  // Link do WhatsApp (aviso de compra confirmada): ?pedido=CODIGO
  const q = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('pedido') : null;
  if (!h && q && /^IN[A-Z0-9]{6}$/i.test(q)) return { tipo: 'pedido', codigo: q.toUpperCase() };
  return { tipo: 'inicio' };
}
function irPara(t: Tela) {
  const h = t.tipo === 'rede' ? `#/${t.rede}` : t.tipo === 'pedido' ? `#/pedido/${t.codigo}` : t.tipo === 'pedidos' ? '#/pedidos' : t.tipo === 'compra' ? `#/compra/${t.ref}` : t.tipo === 'indique' ? '#/indique' : '#/';
  if (window.location.hash !== h) window.location.hash = h;
  window.scrollTo({ top: 0 });
}

/* ===== Marca ===== */
function Simbolo({ tamanho = 34 }: { tamanho?: number }) {
  return (
    <svg viewBox="70 50 1835 1350" width={tamanho * 1.36} height={tamanho} aria-hidden="true">
      <defs>
        <linearGradient id="inner-vermelho" x1="0" y1="66" x2="0" y2="1374" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ff4a32" />
          <stop offset="1" stopColor="#c80c12" />
        </linearGradient>
      </defs>
      <g fill="url(#inner-vermelho)">
        <path d="M85,245 L178,298 L178,1200 L85,1262 Z" />
        <path d="M250,90 L460,90 L460,228 L250,228 Z" />
        <path d="M250,280 L460,280 L460,955 L1312,383 L1320,1312 L1130,1312 L1124,782 L252,1342 Z" />
        <path d="M540,248 L680,343 L680,592 L1252,222 L1252,336 L545,832 Z" />
        <path d="M440,1352 L1052,898 L1058,1000 L468,1386 Z" />
        <path d="M1390,290 L1728,66 L1716,1312 L1545,1302 L1545,412 L1390,472 Z" />
        <path d="M1800,302 L1888,252 L1888,1222 L1800,1262 Z" />
      </g>
    </svg>
  );
}
function Marca({ onClick }: { onClick?: () => void }) {
  return (
    <button className="in-marca" onClick={onClick} aria-label="Inner, página inicial">
      <Simbolo />
      <span><b>INNER</b><small>SOLUÇÕES DIGITAIS</small></span>
    </button>
  );
}
// Rede que não está na lista (ex.: pedidos da página Viralize): selo genérico em vez de quebrar a página
function redeInfo(rede: string) {
  return REDES.find((x) => x.id === rede)
    ?? (rede === 'viralize'
      ? { id: 'instagram' as Rede, nome: 'Instagram', sigla: 'VZ', cor: 'linear-gradient(135deg,#7b2ff7,#d6249f 55%,#ff7a45)', frase: '' }
      : { id: 'instagram' as Rede, nome: 'Rede social', sigla: String(rede || '?').slice(0, 2).toUpperCase(), cor: 'linear-gradient(135deg,#555,#888)', frase: '' });
}
function SeloRede({ rede, grande }: { rede: Rede; grande?: boolean }) {
  const r = redeInfo(rede);
  return <span className={`in-selo ${grande ? 'grande' : ''}`} style={{ background: r.cor }}>{r.sigla}</span>;
}

/* ===== Página ===== */

// App da loja: registra o service worker, guarda o convite de instalação (Android) e mostra o passo a passo no iPhone
type EventoInstalar = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
function useAppLoja() {
  const [convite, setConvite] = useState<EventoInstalar | null>(null);
  const [instalado, setInstalado] = useState(true);
  const [ios, setIos] = useState(false);
  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
    setInstalado(standalone);
    setIos(/iphone|ipad|ipod/i.test(navigator.userAgent) && !/crios|fxios/i.test(navigator.userAgent));
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/loja-sw.js', { scope: '/' }).catch(() => {});
    const antes = (e: Event) => { e.preventDefault(); setConvite(e as EventoInstalar); };
    const feito = () => { setInstalado(true); setConvite(null); };
    window.addEventListener('beforeinstallprompt', antes);
    window.addEventListener('appinstalled', feito);
    return () => { window.removeEventListener('beforeinstallprompt', antes); window.removeEventListener('appinstalled', feito); };
  }, []);
  return { convite, instalado, ios, setConvite };
}

const CHAVE_APP_FECHADO = 'inner_app_fechado';
function ConviteApp({ app, abrirAjuda }: { app: ReturnType<typeof useAppLoja>; abrirAjuda: () => void }) {
  const [fechado, setFechado] = useState(true);
  useEffect(() => {
    let f = false;
    try { const v = Number(localStorage.getItem(CHAVE_APP_FECHADO) ?? 0); f = Date.now() - v < 7 * 86400_000; } catch { /* sem storage */ }
    setFechado(f);
  }, []);
  const celular = typeof window !== 'undefined' && window.matchMedia('(max-width: 820px)').matches;
  if (app.instalado || fechado || !celular || (!app.convite && !app.ios)) return null;
  const fechar = () => { setFechado(true); try { localStorage.setItem(CHAVE_APP_FECHADO, String(Date.now())); } catch { /* sem storage */ } };
  const instalar = async () => {
    if (app.convite) { await app.convite.prompt(); const r = await app.convite.userChoice; if (r.outcome === 'accepted') app.setConvite(null); else fechar(); }
    else abrirAjuda();
  };
  return (
    <div className="in-app-faixa" role="region" aria-label="App da Inner">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/loja-192.png" alt="" width={40} height={40} />
      <div className="in-app-faixa-txt"><b>App da Inner</b><span>Peça e acompanhe seus pedidos com 1 toque</span></div>
      <button className="in-app-faixa-bt" onClick={instalar}>Instalar</button>
      <button className="in-app-faixa-x" onClick={fechar} aria-label="Fechar">×</button>
    </div>
  );
}

function AjudaApp({ ios, onFechar }: { ios: boolean; onFechar: () => void }) {
  return (
    <div className="in-modal-fundo" onClick={onFechar}>
      <div className="in-modal in-app-ajuda" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Instalar o app">
        <header><b>App da Inner</b><button type="button" className="in-x" onClick={onFechar} aria-label="Fechar">✕</button></header>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/loja-192.png" alt="" width={64} height={64} />
        <h3>Instale o app da Inner</h3>
        {ios ? (
          <ol>
            <li>Abra este site no <b>Safari</b>.</li>
            <li>Toque em <b>Compartilhar</b> (o quadrado com a seta para cima).</li>
            <li>Escolha <b>Adicionar à Tela de Início</b> e toque em <b>Adicionar</b>.</li>
          </ol>
        ) : (
          <ol>
            <li>Abra este site no <b>Chrome</b>.</li>
            <li>Toque nos <b>3 pontinhos</b> no canto de cima.</li>
            <li>Escolha <b>Instalar app</b> ou <b>Adicionar à tela inicial</b>.</li>
          </ol>
        )}
        <p>Pronto: o ícone da Inner fica na sua tela, e você faz novos pedidos, acompanha os atuais e pega seu link de indicação com 1 toque.</p>
      </div>
    </div>
  );
}

export default function LojaInner() {
  const app = useAppLoja();
  const [ajudaApp, setAjudaApp] = useState(false);
  const [tela, setTela] = useState<Tela>({ tipo: 'inicio' });
  const [pacotes, setPacotes] = useState<Pacote[] | null>(null);
  const [whats, setWhats] = useState('');
  const [erro, setErro] = useState('');
  const [comprando, setComprando] = useState<Pacote | null>(null);
  const [termos, setTermos] = useState(false);
  const [compras, setCompras] = useState<CompraRecente[]>([]);
  // Chegou pelo link de indicação de um amigo (?indica=CODIGO): guarda o código e mostra o desconto
  const [presente, setPresente] = useState<number | null>(null);
  useEffect(() => {
    const cod = new URLSearchParams(window.location.search).get('indica');
    const atual = cod && /^[A-Za-z0-9]{4,10}$/.test(cod) ? cod.toUpperCase() : codigoIndicacao();
    if (!atual) return;
    api<{ valido: boolean; desconto_pct: number }>({ acao: 'indicacao_codigo', codigo: atual })
      .then((r) => { if (r.valido) { if (cod) guardarIndicacao(atual); setPresente(r.desconto_pct); } })
      .catch(() => {});
  }, []);
  useEffect(() => {
    api<{ compras: CompraRecente[] }>({ acao: 'recentes' }).then((r) => setCompras(r.compras ?? [])).catch(() => {});
    // Último acesso de quem já comprou (identificado pelo WhatsApp usado na compra)
    let tel = '';
    try { tel = localStorage.getItem('inner_ultimo_whats') ?? ''; } catch { /* sem storage */ }
    if (tel) api({ acao: 'acesso', tel }).catch(() => {});
  }, []);
  // O aviso do canto aparece na hora em que o cliente abre o checkout e quando o Pix é gerado
  const [gatilho, setGatilho] = useState(0);
  useEffect(() => { if (comprando) setGatilho((g) => g + 1); }, [comprando]);
  useEffect(() => { if (tela.tipo === 'pedido') setGatilho((g) => g + 1); }, [tela]);

  useEffect(() => {
    setTela(lerHash());
    const mudou = () => { setTela(lerHash()); setComprando(null); px('track', 'PageView'); };
    window.addEventListener('hashchange', mudou);
    return () => window.removeEventListener('hashchange', mudou);
  }, []);

  useEffect(() => {
    api<{ pacotes: Pacote[]; whatsapp: string }>({ acao: 'catalogo' })
      .then((r) => { setPacotes(r.pacotes.map((p) => ({ ...p, preco: Number(p.preco) }))); setWhats(r.whatsapp); })
      .catch((e) => setErro((e as Error).message));
  }, []);

  const linkWhats = (texto: string) => `https://wa.me/${whats}?text=${encodeURIComponent(texto)}`;

  // Esta página é da Inner: esconde o que vem do layout do site da Status (cabeçalho, rodapé, faixas e botões)
  const raizRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const raiz = raizRef.current;
    if (!raiz) return;
    const ignorar = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'NOSCRIPT', 'TEMPLATE', 'NEXT-ROUTE-ANNOUNCER']);
    const escondidos: { el: HTMLElement; display: string }[] = [];
    const ajustados: { el: HTMLElement; css: string }[] = [];
    const limpar = () => {
      let atual: HTMLElement | null = raiz;
      while (atual && atual !== document.body) {
        const pai: HTMLElement | null = atual.parentElement;
        if (!pai) break;
        for (const irmao of Array.from(pai.children) as HTMLElement[]) {
          if (irmao === atual || ignorar.has(irmao.tagName) || irmao.dataset.innerOculto) continue;
          escondidos.push({ el: irmao, display: irmao.style.display });
          irmao.dataset.innerOculto = '1';
          irmao.style.setProperty('display', 'none', 'important');
        }
        if (pai !== document.body && !pai.dataset.innerAjustado) {
          ajustados.push({ el: pai, css: pai.style.cssText });
          pai.dataset.innerAjustado = '1';
          pai.style.cssText += ';margin:0!important;padding:0!important;max-width:none!important;width:100%!important;min-width:0!important;background:#fff!important;display:block!important;';
        }
        atual = pai;
      }
    };
    limpar();
    // O layout pode montar partes depois (ex.: botão flutuante): confere de novo quando a página muda
    const obs = new MutationObserver(() => limpar());
    obs.observe(document.body, { childList: true, subtree: false });
    const corpo = document.body.style.cssText;
    const html = document.documentElement.style.cssText;
    const solta = ';margin:0!important;padding:0!important;max-width:none!important;width:100%!important;min-width:0!important;background:#fff!important;display:block!important;';
    document.body.style.cssText += solta;
    document.documentElement.style.cssText += ';max-width:none!important;width:100%!important;margin:0!important;padding:0!important;background:#fff!important;';
    return () => {
      obs.disconnect();
      for (const e of escondidos) { e.el.style.display = e.display; delete e.el.dataset.innerOculto; }
      for (const a of ajustados) { a.el.style.cssText = a.css; delete a.el.dataset.innerAjustado; }
      document.body.style.cssText = corpo;
      document.documentElement.style.cssText = html;
    };
  }, []);

  return (
    <div className="in-raiz" ref={raizRef}>
      <Estilo />
      <header className="in-topo">
        <div className="in-largura in-topo-linha">
          <Marca onClick={() => irPara({ tipo: 'inicio' })} />
          <nav className="in-nav">
            <a href="#/" onClick={(e) => { e.preventDefault(); irPara({ tipo: 'inicio' }); setTimeout(() => document.getElementById('servicos')?.scrollIntoView({ behavior: 'smooth' }), 50); }}>Serviços</a>
            <a href="#/" onClick={(e) => { e.preventDefault(); irPara({ tipo: 'inicio' }); setTimeout(() => document.getElementById('depoimentos')?.scrollIntoView({ behavior: 'smooth' }), 50); }}>Depoimentos</a>
            <a href="#/" onClick={(e) => { e.preventDefault(); irPara({ tipo: 'inicio' }); setTimeout(() => document.getElementById('duvidas')?.scrollIntoView({ behavior: 'smooth' }), 50); }}>Dúvidas</a>
            <a href="#/indique">Indique e ganhe</a>
            <a href="#/pedidos" className="in-nav-pedidos">Meus pedidos</a>
          </nav>
        </div>
      </header>

      {presente !== null && tela.tipo !== 'indique' && (
        <div className="in-faixa-presente">🎁 Você chegou pela indicação de um amigo: <b>{presente}% de desconto</b> nas suas primeiras compras. O desconto aparece no checkout.</div>
      )}
      {/* Faixa de convite do app desligada por enquanto: <ConviteApp app={app} abrirAjuda={() => setAjudaApp(true)} /> */}
      <main>
        {erro && <div className="in-largura"><div className="in-alerta">{erro}</div></div>}
        {tela.tipo === 'inicio' && <Inicio pacotes={pacotes} onComprar={setComprando} />}
        {tela.tipo === 'rede' && <PaginaRedeComDepoimentos rede={tela.rede} pacotes={pacotes} onComprar={setComprando} linkWhats={linkWhats} />}
        {tela.tipo === 'pedido' && <PaginaPedido codigo={tela.codigo} linkWhats={linkWhats} />}
        {tela.tipo === 'pedidos' && <MeusPedidos linkWhats={linkSuporte} />}
        {tela.tipo === 'compra' && <PaginaCompra refCompra={tela.ref} />}
        {tela.tipo === 'indique' && <IndiqueGanhe />}
      </main>

      <footer className="in-rodape">
        <div className="in-largura in-rodape-grade">
          <div>
            <Marca onClick={() => irPara({ tipo: 'inicio' })} />
            <p>Engajamento para quem quer mais alcance nas redes, com pagamento por Pix e suporte de gente de verdade no WhatsApp.</p>
          </div>
          <div>
            <h4>Serviços</h4>
            {REDES.map((r) => <a key={r.id} href={`#/${r.id}`}>{r.nome}</a>)}
          </div>
          <div>
            <h4>Atendimento</h4>
            <a href="#/pedidos">Meus pedidos</a>
            <a href="#/indique">Indique e ganhe</a>
            {whats && <a href={linkWhats('Olá! Vim pelo site da Inner.')} target="_blank" rel="noreferrer">WhatsApp</a>}
            <a href="https://www.instagram.com/inner_solucoes" target="_blank" rel="noreferrer">Instagram @inner_solucoes</a>
            {!app.instalado && <button className="in-link" onClick={async () => { if (app.convite) { await app.convite.prompt(); app.setConvite(null); } else setAjudaApp(true); }}>Baixar o app</button>}
            <button className="in-link" onClick={() => setTermos(true)}>Termos e privacidade</button>
          </div>
        </div>
        <div className="in-largura in-copy">Inner Soluções Digitais © {new Date().getFullYear()}</div>
      </footer>

      {whats && (
        <a className="in-whats-flutuante" href={linkWhats('Olá! Vim pelo site da Inner e tenho uma dúvida.')} target="_blank" rel="noreferrer" aria-label="Falar no WhatsApp">
          <IconeWhats />
        </a>
      )}

      <AvisosCompras compras={compras} pausado={termos} gatilho={gatilho} />
      {comprando && <Checkout pacote={comprando} onFechar={() => setComprando(null)} onTermos={() => setTermos(true)} />}
      {termos && <Termos onFechar={() => setTermos(false)} />}
      {ajudaApp && <AjudaApp ios={app.ios} onFechar={() => setAjudaApp(false)} />}
    </div>
  );
}

/* ===== Avisos de compras reais recentes (sem nome ou telefone do cliente; com o post/perfil quando houver) ===== */
type CompraRecente = { o_que: string; uf: string | null; em: string; link?: string | null; rede?: string; valor?: number | null; itens?: string[]; ref?: string };
// Tira parâmetros de rastreio (utm, igsh...) do link antes de abrir
function linkLimpo(l: string) {
  try { const u = new URL(l); u.search = ''; u.hash = ''; return u.toString(); } catch { return l; }
}
function haQuanto(iso: string) {
  const min = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? 'ontem' : `há ${d} dias`;
}
// Vídeo da página inicial: leve no celular (só baixa quando a pessoa toca em assistir)
function VideoComoFunciona() {
  const ref = useRef<HTMLVideoElement>(null);
  const [tocou, setTocou] = useState(false);
  function assistir() {
    const v = ref.current;
    if (!v) return;
    setTocou(true);
    v.play().catch(() => {});
  }
  return (
    <div className="in-video">
      <video ref={ref} src="/inner/como-funciona.mp4" poster="/inner/como-funciona.jpg" playsInline preload="none"
        controls={tocou} controlsList="nodownload noplaybackrate" disablePictureInPicture width={1280} height={720} />
      {!tocou && (
        <button type="button" className="in-video-play" onClick={assistir} aria-label="Assistir o vídeo">
          <span className="in-video-cta">
            <span className="in-video-ico"><svg width="30" height="30" viewBox="0 0 24 24" fill="#fff" aria-hidden><path d="M8 5v14l11-7z" /></svg></span>
            <b>Assistir (34s)</b>
          </span>
        </button>
      )}
    </div>
  );
}

function AvisosCompras({ compras, pausado, gatilho }: { compras: CompraRecente[]; pausado: boolean; gatilho: number }) {
  const [atual, setAtual] = useState<CompraRecente | null>(null);
  const [fechado, setFechado] = useState(false);
  const idx = useRef(0);
  const sumir = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Abriu o checkout ou gerou o Pix: mostra uma compra na hora (passa pela lista e recomeça quando acaba)
  useEffect(() => {
    if (!gatilho || !compras.length || pausado) return;
    setFechado(false);
    setAtual(compras[idx.current++ % compras.length]);
    if (sumir.current) clearTimeout(sumir.current);
    sumir.current = setTimeout(() => setAtual(null), 9000);
  }, [gatilho, compras, pausado]);
  useEffect(() => {
    if (!compras.length || fechado || pausado) { setAtual(null); return; }
    let some: ReturnType<typeof setTimeout> | null = null;
    const mostrar = () => {
      if (idx.current >= compras.length) return; // cada compra aparece uma vez por visita
      setAtual(compras[idx.current++]);
      some = setTimeout(() => setAtual(null), 9000);
    };
    const primeiro = setTimeout(mostrar, 8000);
    const ciclo = setInterval(mostrar, 22000);
    return () => { clearTimeout(primeiro); clearInterval(ciclo); if (some) clearTimeout(some); };
  }, [compras, fechado, pausado]);
  if (!atual) return null;
  return (
    <div className="in-aviso-compra" role="status">
      <SeloRede rede={(REDES.some((r) => r.id === atual.rede) ? atual.rede : 'instagram') as Rede} />
      <div>
        <p><b>Alguém{atual.uf ? ` de ${atual.uf}` : ''}</b> comprou {atual.o_que}</p>
        <small>{haQuanto(atual.em)} · compra verificada</small>
        {atual.ref && <button type="button" className="in-aviso-ver" onClick={() => { const r = atual.ref!; setAtual(null); irPara({ tipo: 'compra', ref: r }); }}>Ver pedido</button>}
      </div>
      <button type="button" aria-label="Fechar avisos" onClick={() => setFechado(true)}>×</button>
    </div>
  );
}

// Página pública de uma compra real do aviso: o que foi comprado e para onde foi. Sem código, sem suporte e sem link para fora
type CompraPublica = { pacote: string | null; rede: string; uf: string | null; em: string; valor: number | null; itens: string[]; link: string | null; entregue: boolean };
function PaginaCompra({ refCompra }: { refCompra: string }) {
  const [c, setC] = useState<CompraPublica | null>(null);
  const [erro, setErro] = useState('');
  useEffect(() => {
    setC(null); setErro('');
    api<{ compra: CompraPublica }>({ acao: 'compra_publica', ref: refCompra }).then((r) => setC(r.compra)).catch((e) => setErro((e as Error).message));
  }, [refCompra]);
  if (erro) return <section className="in-secao"><div className="in-largura in-estreito"><div className="in-pedido"><p>{erro}</p><a className="in-botao" href="#/">Ver pacotes</a></div></div></section>;
  if (!c) return <section className="in-secao"><div className="in-largura"><div className="in-carregando">Carregando pedido…</div></div></section>;
  const rede = (REDES.some((r) => r.id === c.rede) ? c.rede : 'instagram') as Rede;
  const nomeRede = REDES.find((r) => r.id === rede)?.nome ?? 'Instagram';
  const destino = c.link ? linkLimpo(c.link).replace(/^https?:\/\/(www\.|m\.)?/i, '').replace(/\/$/, '') : null;
  return (
    <section className="in-secao">
      <div className="in-largura in-estreito">
        <div className="in-pedido in-detalhe-compra">
          <div className="in-pedido-topo">
            <div>
              <small>Compra verificada · {haQuanto(c.em)}</small>
              <h1>Pedido para {nomeRede}</h1>
            </div>
            <span className="in-status" style={{ color: c.entregue ? '#16a34a' : '#7b2ff7', borderColor: c.entregue ? '#16a34a' : '#7b2ff7' }}>{c.entregue ? 'Entregue' : 'Em andamento'}</span>
          </div>
          <p className="in-detalhe-quem"><SeloRede rede={rede} /> <b>Alguém{c.uf ? ` de ${c.uf}` : ''}</b> comprou{c.pacote ? ` o pacote ${c.pacote}` : ''}.</p>
          {c.valor != null && c.valor > 0 && <div className="in-detalhe-linha"><span>Valor pago</span><b>{reais(c.valor)}</b></div>}
          {!!c.itens.length && (
            <div className="in-detalhe-bloco">
              <span>Serviços do pedido</span>
              <ul className="in-modal-itens">{c.itens.map((it) => <li key={it}><IconeCheck /> {it}</li>)}</ul>
            </div>
          )}
          {destino && (
            <div className="in-detalhe-bloco">
              <span>Link que recebeu</span>
              <code className="in-detalhe-link">{destino}</code>
            </div>
          )}
          <a className="in-botao in-detalhe-cta" href={`#/${rede}`}>Quero o meu também</a>
        </div>
      </div>
    </section>
  );
}

/* ===== Início ===== */
function Inicio({ pacotes, onComprar }: { pacotes: Pacote[] | null; onComprar: (p: Pacote) => void }) {
  const engajamento = (pacotes ?? []).filter((p) => p.rede === 'instagram' && !p.quantidade);
  const contagem = (r: Rede) => (pacotes ?? []).filter((p) => p.rede === r).length;
  return (
    <>
      <section className="in-hero">
        <div className="in-largura in-hero-grade">
          <div>
            <span className="in-etiqueta">Instagram · TikTok · Kwai · Facebook · YouTube</span>
            <h1>Engaje seu post <em>hoje mesmo</em></h1>
            <p className="in-hero-sub">Mais alcance, mais comentários e mais resultado para o seu perfil. Você escolhe o pacote, paga no Pix e acompanha tudo por aqui.</p>
            <div className="in-hero-botoes">
              <a className="in-botao" href="#servicos" onClick={(e) => { e.preventDefault(); document.getElementById('servicos')?.scrollIntoView({ behavior: 'smooth' }); }}>Ver pacotes</a>
              <a className="in-botao-sec" href="#/pedidos">Acompanhar pedido</a>
            </div>
            <ul className="in-confianca">
              <li><IconeCadeado /> Não pedimos sua senha</li>
              <li><IconePix /> Pagamento por Pix</li>
              <li><IconeRaio /> Começa em minutos</li>
            </ul>
          </div>
          <div className="in-hero-arte" aria-hidden="true">
            <div className="in-orbita" />
            <div className="in-hero-cartao">
              <span className="in-hero-cartao-topo"><SeloRede rede="instagram" /> Seu post</span>
              <div className="in-hero-metricas">
                <div><b>+10 mil</b><small>visualizações</small></div>
                <div><b>+350</b><small>curtidas</small></div>
                <div><b>+200</b><small>compartilhamentos</small></div>
                <div><b>+120</b><small>comentários</small></div>
              </div>
              <span className="in-preco-tag">a partir de <b>R$ 9,99</b></span>
            </div>
          </div>
        </div>
      </section>

      <section className="in-secao in-secao-video">
        <div className="in-largura in-estreito-video">
          <span className="in-sobretitulo">Veja na prática</span>
          <h2>Veja como é fácil comprar na Inner</h2>
          <VideoComoFunciona />
        </div>
      </section>

      {engajamento.length > 0 && (
        <section className="in-secao">
          <div className="in-largura">
            <span className="in-sobretitulo in-sobretitulo-ig"><SeloRede rede="instagram" /> Instagram · Mais vendidos</span>
            <h2>Pacotes de engajamento para post do Instagram</h2>
            <p className="in-secao-sub">Para um post ou reels do seu Instagram: visualizações, curtidas e compartilhamentos num pacote só. É só colar o link da publicação.</p>
            <div className="in-combos">
              {engajamento.map((p, i) => (
                <article key={p.id} className={`in-combo combo-${i}`}>
                  {p.badge && <span className="in-badge">{p.badge}</span>}
                  <span className="in-combo-rede"><SeloRede rede="instagram" /> Instagram</span>
                  <h3>{p.descricao}</h3>
                  <ul>{(p.itens ?? []).map((it) => <li key={it}><IconeCheck /> {it}</li>)}</ul>
                  <div className="in-combo-preco"><small>apenas</small><b>{reais(p.preco)}</b></div>
                  <button className="in-botao" onClick={() => onComprar(p)}>Comprar</button>
                </article>
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="in-secao in-secao-alt" id="servicos">
        <div className="in-largura">
          <span className="in-sobretitulo">Serviços</span>
          <h2>Escolha a rede</h2>
          <div className="in-redes">
            {REDES.map((r) => (
              <a key={r.id} className="in-rede-cartao" href={`#/${r.id}`}>
                <SeloRede rede={r.id} grande />
                <div>
                  <h3>{r.nome}</h3>
                  <p>{r.frase}</p>
                </div>
                <span className="in-rede-ver">{contagem(r.id) ? `${contagem(r.id)} pacotes` : 'Sob consulta'} <IconeSeta /></span>
              </a>
            ))}
          </div>
        </div>
      </section>

      <section className="in-secao">
        <div className="in-largura">
          <span className="in-sobretitulo">Como funciona</span>
          <h2>Do Pix ao resultado em 4 passos</h2>
          <ol className="in-passos">
            <li><b>1</b><h3>Escolha o pacote</h3><p>Veja os pacotes da rede que você quer impulsionar.</p></li>
            <li><b>2</b><h3>Informe o perfil ou o post</h3><p>Só o @ ou o link. Nunca pedimos senha.</p></li>
            <li><b>3</b><h3>Pague no Pix</h3><p>O pedido entra na fila assim que o pagamento é confirmado.</p></li>
            <li><b>4</b><h3>Acompanhe</h3><p>Use o código do pedido em Meus pedidos para ver o andamento.</p></li>
          </ol>
        </div>
      </section>

      <section className="in-secao">
        <div className="in-largura">
          <span className="in-sobretitulo">Por que a Inner</span>
          <h2>Feito para quem quer crescer sem dor de cabeça</h2>
          <div className="in-beneficios">
            <div><IconeRaio /><h3>Entrega rápida</h3><p>A maioria dos serviços começa poucos minutos depois do pagamento.</p></div>
            <div><IconeCadeado /><h3>Sem senha</h3><p>Trabalhamos só com o @ ou o link público. Sua conta continua só sua.</p></div>
            <div><IconeEscudo /><h3>Reposição</h3><p>Nos serviços com reposição, quedas dentro do prazo são repostas automaticamente.</p></div>
            <div><IconeWhats /><h3>Suporte no WhatsApp</h3><p>Dúvida sobre pedido? Fale direto com a nossa equipe.</p></div>
            <div><IconePix /><h3>Pix na hora</h3><p>Pagamento simples e rápido, com o valor exato do pacote.</p></div>
            <div><IconeCheck /><h3>Pedido rastreável</h3><p>Cada compra tem um código para acompanhar o status.</p></div>
          </div>
        </div>
      </section>

      <Depoimentos />

      <section className="in-secao" id="duvidas">
        <div className="in-largura in-faq-grade">
          <div className="in-faq-lado">
            <span className="in-sobretitulo">Dúvidas</span>
            <h2>Perguntas frequentes</h2>
            <p className="in-secao-sub">Não achou sua dúvida? Chame a gente no botão verde do WhatsApp, no canto da tela.</p>
            <a className="in-botao-sec" href="#/pedidos">Acompanhar meu pedido</a>
          </div>
          <Faq />
        </div>
      </section>
    </>
  );
}

function Faq() {
  const itens = [
    ['Vocês pedem a senha da minha conta?', 'Não. Só precisamos do @ do perfil (para seguidores) ou do link da publicação (para curtidas, visualizações e engajamento).'],
    ['Meu perfil precisa estar público?', 'Sim. O perfil precisa ficar público enquanto o pedido está em andamento, senão a entrega não consegue acontecer.'],
    ['Quanto tempo demora?', 'A maioria dos serviços começa poucos minutos depois da confirmação do Pix. Pacotes grandes são entregues de forma gradual para parecer natural.'],
    ['E se diminuir depois?', 'Alguma oscilação é normal nas redes. Nos serviços com reposição, as quedas dentro do prazo são repostas automaticamente.'],
    ['Posso cancelar?', 'Depois que o pedido começa, não é possível cancelar. Se por algum motivo não conseguirmos entregar, você recebe crédito para usar em outro pedido.'],
    ['Como acompanho meu pedido?', 'Em Meus pedidos, digite o código que aparece depois da compra ou o WhatsApp que você informou.'],
  ];
  const [aberto, setAberto] = useState<number | null>(0);
  return (
    <div className="in-faq">
      {itens.map(([p, r], i) => (
        <div key={p} className={`in-faq-item ${aberto === i ? 'aberto' : ''}`}>
          <button onClick={() => setAberto(aberto === i ? null : i)} aria-expanded={aberto === i}>
            {p}<span>{aberto === i ? '−' : '+'}</span>
          </button>
          {aberto === i && <p>{r}</p>}
        </div>
      ))}
    </div>
  );
}

/* ===== Depoimentos (os mesmos prints do site atual) ===== */
const DEPOIMENTOS = [
  'https://i.imgur.com/PH0wuhQ.png',
  'https://i.imgur.com/pqlSLpk.png',
  'https://i.imgur.com/iXGk79o.png',
  'https://i.imgur.com/8b5DmLT.png',
  'https://i.imgur.com/kg30MiA.png',
];
function Depoimentos() {
  const trilhoRef = useRef<HTMLDivElement>(null);
  const [aberto, setAberto] = useState<number | null>(null);
  const [inicio, setInicio] = useState(true);
  const [fim, setFim] = useState(false);

  const atualizar = useCallback(() => {
    const t = trilhoRef.current;
    if (!t) return;
    setInicio(t.scrollLeft < 8);
    setFim(t.scrollLeft + t.clientWidth > t.scrollWidth - 8);
  }, []);
  useEffect(() => {
    atualizar();
    window.addEventListener('resize', atualizar);
    return () => window.removeEventListener('resize', atualizar);
  }, [atualizar]);

  const rolar = (dir: number) => {
    const t = trilhoRef.current;
    if (!t) return;
    const item = t.querySelector('button') as HTMLElement | null;
    t.scrollBy({ left: dir * ((item?.offsetWidth ?? 300) + 20), behavior: 'smooth' });
  };

  useEffect(() => {
    if (aberto === null) return;
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAberto(null);
      if (e.key === 'ArrowRight') setAberto((a) => (a === null ? a : (a + 1) % DEPOIMENTOS.length));
      if (e.key === 'ArrowLeft') setAberto((a) => (a === null ? a : (a - 1 + DEPOIMENTOS.length) % DEPOIMENTOS.length));
    };
    window.addEventListener('keydown', tecla);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', tecla); document.body.style.overflow = ''; };
  }, [aberto]);

  return (
    <section className="in-secao in-secao-alt" id="depoimentos">
      <div className="in-largura">
        <div className="in-dep-topo">
          <div>
            <span className="in-sobretitulo">Depoimentos</span>
            <h2>Quem comprou, aprovou</h2>
            <p className="in-secao-sub">Comentários reais de clientes no Instagram da Inner. Toque para ampliar.</p>
          </div>
          <div className="in-dep-setas">
            <button aria-label="Anteriores" onClick={() => rolar(-1)} disabled={inicio}><IconeSeta esquerda /></button>
            <button aria-label="Próximos" onClick={() => rolar(1)} disabled={fim}><IconeSeta /></button>
          </div>
        </div>
        <div className="in-depoimentos" ref={trilhoRef} onScroll={atualizar}>
          {DEPOIMENTOS.map((src, i) => (
            <button key={src} className="in-dep-item" onClick={() => setAberto(i)} aria-label={`Ampliar depoimento ${i + 1}`}>
              <img src={src} alt={`Comentários de clientes da Inner, print ${i + 1}`} loading="lazy" onLoad={atualizar} />
              <span className="in-dep-lupa"><IconeLupa /></span>
            </button>
          ))}
        </div>
      </div>

      {aberto !== null && (
        <div className="in-lightbox" onClick={() => setAberto(null)} role="dialog" aria-label="Depoimento ampliado">
          <button className="in-lightbox-x" aria-label="Fechar" onClick={() => setAberto(null)}>✕</button>
          <button className="in-lightbox-nav esq" aria-label="Anterior"
            onClick={(e) => { e.stopPropagation(); setAberto((aberto - 1 + DEPOIMENTOS.length) % DEPOIMENTOS.length); }}><IconeSeta esquerda /></button>
          <img src={DEPOIMENTOS[aberto]} alt={`Depoimento ${aberto + 1}`} onClick={(e) => e.stopPropagation()} />
          <button className="in-lightbox-nav dir" aria-label="Próximo"
            onClick={(e) => { e.stopPropagation(); setAberto((aberto + 1) % DEPOIMENTOS.length); }}><IconeSeta /></button>
          <span className="in-lightbox-conta">{aberto + 1} de {DEPOIMENTOS.length}</span>
        </div>
      )}
    </section>
  );
}

/* ===== Pacotes de uma rede ===== */
function PaginaRedeComDepoimentos(props: {
  rede: Rede; pacotes: Pacote[] | null; onComprar: (p: Pacote) => void; linkWhats: (t: string) => string;
}) {
  return (<><PaginaRede {...props} /><Depoimentos /></>);
}

function PaginaRede({ rede, pacotes, onComprar, linkWhats }: {
  rede: Rede; pacotes: Pacote[] | null; onComprar: (p: Pacote) => void; linkWhats: (t: string) => string;
}) {
  const info = redeInfo(rede);
  useEffect(() => { px('track', 'ViewContent', { content_category: rede, content_name: info.nome }); }, [rede, info.nome]);
  const lista = useMemo(() => (pacotes ?? []).filter((p) => p.rede === rede), [pacotes, rede]);
  const categorias = useMemo(() => {
    const out: string[] = [];
    for (const p of lista) if (out.indexOf(p.categoria) < 0) out.push(p.categoria);
    return out;
  }, [lista]);
  const [cat, setCat] = useState<string | null>(null);
  // Link direto para um serviço: #/instagram/seguidores, #/tiktok/curtidas, #/instagram/reels...
  useEffect(() => {
    const sem = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const parte = sem(decodeURIComponent((window.location.hash.replace(/^#\/?/, '').split('/')[1] ?? '')));
    const palavras = parte.split(/[-_\s]+/).filter(Boolean);
    const achada = palavras.length ? categorias.find((c) => palavras.every((w) => sem(c).includes(w))) : undefined;
    setCat(achada ?? null);
  }, [rede, categorias]);
  const atual = cat && categorias.indexOf(cat) >= 0 ? cat : categorias[0];

  return (
    <section className="in-secao in-secao-rede">
      <div className="in-largura">
        <a className="in-voltar" href="#/"><IconeSeta esquerda /> Todas as redes</a>
        <div className="in-rede-titulo">
          <SeloRede rede={rede} grande />
          <div>
            <h1>{info.nome}</h1>
            <p>{info.frase}</p>
          </div>
        </div>

        {!pacotes ? (
          <div className="in-carregando">Carregando pacotes…</div>
        ) : !lista.length ? (
          <div className="in-vazio">
            <h3>Pacotes de {info.nome} sob consulta</h3>
            <p>Fale com a gente e montamos o pacote certo para você.</p>
            <a className="in-botao" href={linkWhats(`Olá! Quero saber dos pacotes de ${info.nome}.`)} target="_blank" rel="noreferrer">Chamar no WhatsApp</a>
          </div>
        ) : (
          <>
            <div className="in-abas" role="tablist">
              {categorias.map((c) => (
                <button key={c} role="tab" aria-selected={c === atual} className={c === atual ? 'ativo' : ''} onClick={() => setCat(c)}>{c}</button>
              ))}
            </div>
            <div className="in-pacotes">
              {lista.filter((p) => p.categoria === atual).map((p) => (
                <article key={p.id} className={`in-pacote ${p.quantidade ? '' : 'combo'}`}>
                  {p.badge && <span className="in-badge">{p.badge}</span>}
                  {p.quantidade ? (
                    <>
                      <b className="in-pacote-qtd">{numero(p.quantidade)}</b>
                      <span className="in-pacote-nome">{p.categoria}</span>
                    </>
                  ) : (
                    <>
                      <b className="in-pacote-qtd pequeno">{p.descricao}</b>
                      <ul>{(p.itens ?? []).map((it) => <li key={it}><IconeCheck /> {it}</li>)}</ul>
                    </>
                  )}
                  <span className="in-preco-tag"><b>{reais(p.preco)}</b></span>
                  <button className="in-botao" onClick={() => onComprar(p)}>Comprar</button>
                </article>
              ))}
            </div>
            {lista.some((p) => p.categoria === atual && p.personalizado) && (
              <p className="in-nota">Você escreve os comentários na hora da compra, um por linha (até {COMENTARIO_MAX} caracteres cada, sem links e sem @).</p>
            )}
            {/curtidas em coment/i.test(atual ?? '') && (
              <p className="in-nota">As curtidas vão para o comentário do link que você informar. Para pegar o link do comentário, abra o post no navegador, toque no horário do comentário e copie o endereço.</p>
            )}
            {/gen[eé]ricos/i.test(atual ?? '') && (
              <p className="in-nota">Comentários prontos, positivos e variados. Para escolher o texto de cada comentário, veja os Comentários personalizados.</p>
            )}
            <p className="in-nota">Pagamento por Pix. {lista.some((p) => p.alvo === 'perfil') ? 'Seguidores vão para o @ informado; os demais serviços, para o link da publicação.' : 'Os serviços são entregues no link da publicação que você informar.'}</p>
          </>
        )}
      </div>
    </section>
  );
}

/* ===== Checkout ===== */
function Checkout({ pacote, onFechar, onTermos }: { pacote: Pacote; onFechar: () => void; onTermos: () => void }) {
  const [link, setLink] = useState('');
  const [whats, setWhats] = useState('');
  const [email, setEmail] = useState('');
  const [publico, setPublico] = useState(false);
  const [aceite, setAceite] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');
  const [comentarios, setComentarios] = useState('');
  const [usarCredito, setUsarCredito] = useState(true);
  const [preco, setPreco] = useState<PrecoCheckout | null>(null);
  const indica = useMemo(() => codigoIndicacao(), []);
  // Preço com desconto de indicação e crédito: recalcula quando o WhatsApp muda
  useEffect(() => {
    const digitos = whats.replace(/\D/g, '');
    if (digitos.length < 10) { setPreco(null); return; }
    const t = setTimeout(() => {
      api<PrecoCheckout>({ acao: 'checkout_preco', pacote_id: pacote.id, whatsapp: whats, indica, usar_credito: usarCredito })
        .then(setPreco).catch(() => setPreco(null));
    }, 400);
    return () => clearTimeout(t);
  }, [whats, usarCredito, pacote.id, indica]);
  const total = preco?.total ?? pacote.preco;
  const personalizado = Boolean(pacote.personalizado);
  const qtdComentarios = Number(pacote.quantidade) || 0;
  const linhas = comentarios.split('\n').map((c) => c.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const problemaComentarios = !personalizado ? '' : (() => {
    const longo = linhas.findIndex((c) => c.length > COMENTARIO_MAX);
    if (longo >= 0) return `O comentário ${longo + 1} passou de ${COMENTARIO_MAX} caracteres.`;
    const marcado = linhas.findIndex((c) => /(https?:\/\/|www\.|\.com\b|\.br\b|@[A-Za-z0-9._])/i.test(c));
    if (marcado >= 0) return `O comentário ${marcado + 1} tem link ou @. Comentários assim não são entregues.`;
    if (linhas.length > qtdComentarios) return `Você escreveu ${linhas.length} comentários. Este pacote tem ${qtdComentarios}: apague ${linhas.length - qtdComentarios}.`;
    return '';
  })();
  const comentariosOk = !personalizado || (linhas.length === qtdComentarios && !problemaComentarios);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onFechar(); };
    window.addEventListener('keydown', esc);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', esc); document.body.style.overflow = ''; };
  }, [onFechar]);

  const nome = pacote.quantidade ? `${numero(pacote.quantidade)} ${pacote.categoria.toLowerCase()}` : `${pacote.categoria}: ${pacote.descricao}`;
  const rede = redeInfo(pacote.rede);
  const dadosPixel = { value: pacote.preco, currency: 'BRL', content_type: 'product', content_ids: [String(pacote.id)], content_name: nome, content_category: pacote.rede };
  useEffect(() => { px('track', 'InitiateCheckout', dadosPixel); }, [pacote.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function finalizar(e: React.FormEvent) {
    e.preventDefault();
    setEnviando(true);
    setErro('');
    try {
      const r = await api<{ pedido: Pedido }>({ acao: 'pedido_criar', pacote_id: pacote.id, link, whatsapp: whats, email, comentarios: personalizado ? linhas : undefined,
        indica, usar_credito: usarCredito,
        fbp: cookie('_fbp'), fbc: cookie('_fbc'), url: window.location.href });
      px('track', 'AddPaymentInfo', dadosPixel);
      try { localStorage.setItem('inner_ultimo_whats', whats); } catch { /* sem storage */ }
      onFechar();
      irPara({ tipo: 'pedido', codigo: r.pedido.codigo });
    } catch (err) {
      setErro((err as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  useEffect(() => {
    try { setWhats(localStorage.getItem('inner_ultimo_whats') ?? ''); } catch { /* sem storage */ }
  }, []);

  return (
    <div className="in-modal-fundo" onClick={onFechar}>
      <form className="in-modal" onClick={(e) => e.stopPropagation()} onSubmit={finalizar} role="dialog" aria-label="Finalizar compra">
        <header>
          <div className="in-modal-resumo">
            <SeloRede rede={pacote.rede} />
            <div><small>{rede.nome}</small><b>{nome}</b></div>
          </div>
          <button type="button" className="in-x" onClick={onFechar} aria-label="Fechar">✕</button>
        </header>
        {pacote.itens && pacote.itens.length > 0 && (
          <ul className="in-modal-itens">{pacote.itens.map((it) => <li key={it}><IconeCheck /> {it}</li>)}</ul>
        )}
        <label>
          <span>{/live/i.test(pacote.categoria) ? `Link da live no ${rede.nome}` : pacote.rede === 'whatsapp' ? 'Link do seu canal no WhatsApp' : pacote.rede === 'youtube' && pacote.alvo === 'perfil' ? 'Link do seu canal no YouTube' : pacote.alvo === 'perfil' ? `@ ou link do perfil no ${rede.nome}` : `Link da publicação no ${rede.nome}`}</span>
          <input required value={link} onChange={(e) => setLink(e.target.value)}
            placeholder={pacote.rede === 'whatsapp' ? 'https://whatsapp.com/channel/...' : pacote.alvo === 'perfil' && pacote.rede !== 'youtube' ? '@seuperfil' : 'https://...'} autoComplete="off" inputMode="url" />
        </label>
        {personalizado && (
          <label>
            <span>Seus comentários <i>(um por linha)</i></span>
            <textarea className="in-comentarios" value={comentarios} onChange={(e) => setComentarios(e.target.value)} rows={Math.min(8, Math.max(4, qtdComentarios))}
              placeholder={'Que foto linda! 😍\nAmei esse post\nArrasou demais 👏'} />
            <small className={problemaComentarios ? 'in-erro-campo' : linhas.length === qtdComentarios ? 'in-ok-campo' : undefined}>
              {problemaComentarios || `${linhas.length} de ${qtdComentarios} comentários. Escreva exatamente ${qtdComentarios}, cada um com até ${COMENTARIO_MAX} caracteres, sem links e sem marcar perfis (@).`}
            </small>
          </label>
        )}
        <label>
          <span>Seu WhatsApp</span>
          <input required value={whats} onChange={(e) => setWhats(e.target.value)} placeholder="(51) 99999-9999" inputMode="tel" autoComplete="tel" />
          <small>Usamos para falar sobre o pedido e para você acompanhar em Meus pedidos.</small>
        </label>
        <label>
          <span>E-mail <i>(opcional)</i></span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="voce@email.com" autoComplete="email" />
        </label>
        <label className="in-check">
          <input type="checkbox" checked={publico} onChange={(e) => setPublico(e.target.checked)} />
          <span>Meu perfil está público e vai continuar público até a entrega terminar.</span>
        </label>
        <label className="in-check">
          <input type="checkbox" checked={aceite} onChange={(e) => setAceite(e.target.checked)} />
          <span>Li e aceito os <button type="button" className="in-link" onClick={onTermos}>termos de serviço</button>.</span>
        </label>
        {preco?.aviso && <div className="in-aviso-indica">{preco.aviso}</div>}
        {preco && preco.saldo > 0 && (preco.credito_bloqueado
          ? <div className="in-aviso-indica">Você tem {reais(preco.saldo)} de crédito. {preco.credito_bloqueado}</div>
          : (
            <label className="in-check in-check-credito">
              <input type="checkbox" checked={usarCredito} onChange={(e) => setUsarCredito(e.target.checked)} />
              <span>Usar meu crédito da loja (saldo de {reais(preco.saldo)}). O crédito paga até {preco.credito_max_pct}% do pedido.</span>
            </label>
          ))}
        {erro && <div className="in-alerta">{erro}</div>}
        {preco && (preco.desconto > 0 || preco.credito > 0) && (
          <div className="in-modal-contas">
            <div><span>Pacote</span><span>{reais(preco.preco)}</span></div>
            {preco.desconto > 0 && <div className="in-verde"><span>Desconto de indicação ({preco.desconto_pct}%)</span><span>− {reais(preco.desconto)}</span></div>}
            {preco.credito > 0 && <div className="in-verde"><span>Crédito da loja</span><span>− {reais(preco.credito)}</span></div>}
          </div>
        )}
        <div className="in-modal-total">
          <span>Total</span>
          <b>{reais(total)}</b>
        </div>
        <button className="in-botao in-botao-cheio" disabled={enviando || !publico || !aceite || !link.trim() || !whats.trim() || !comentariosOk}>
          {enviando ? 'Gerando Pix…' : 'Pagar com Pix'}
        </button>
        <p className="in-aviso-gateway">{AVISO_PUSHINPAY}</p>
      </form>
    </div>
  );
}

/* ===== Pagamento e acompanhamento de um pedido ===== */
function PaginaPedido({ codigo, linkWhats }: { codigo: string; linkWhats: (t: string) => string }) {
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [chave, setChave] = useState<string | null>(null);
  const [erro, setErro] = useState('');
  const [copiado, setCopiado] = useState('');

  const carregar = useCallback(async () => {
    try {
      const r = await api<{ pedido: Pedido; pix_chave: string | null }>({ acao: 'pedido_status', codigo });
      setPedido(r.pedido);
      setChave(r.pix_chave);
      setErro('');
    } catch (e) {
      setErro((e as Error).message);
    }
  }, [codigo]);
  useEffect(() => { carregar(); }, [carregar]);
  useEffect(() => { api({ acao: 'acesso', codigo }).catch(() => {}); }, [codigo]);
  // Aguardando o Pix: confere a cada 8s. Pago: acompanha a conferência do link e o envio a cada 5s
  const statusAtual = pedido?.status;
  useEffect(() => {
    if (statusAtual !== 'aguardando_pagamento' && statusAtual !== 'pago') return;
    const t = setInterval(() => { if (!document.hidden) carregar(); }, statusAtual === 'pago' ? 5000 : 8000);
    return () => clearInterval(t);
  }, [statusAtual, carregar]);

  // Compra para o pixel: uma vez por pedido, só se o pagamento foi nas últimas 48h (mesmo event_id do servidor).
  // Pedido do WhatsApp (aberto pelo botão "Acompanhar pedido") não conta aqui: essa venda já vai para a Meta pela conversão do WhatsApp.
  useEffect(() => {
    if (!pedido || pedido.pagamento === 'teste' || pedido.pagamento === 'whatsapp' || !['pago', 'em_andamento', 'concluido'].includes(pedido.status)) return;
    if (pedido.pago_em && Date.now() - new Date(pedido.pago_em).getTime() > 48 * 3600_000) return;
    const chave = `inner_px_${pedido.codigo}`;
    try { if (localStorage.getItem(chave)) return; localStorage.setItem(chave, '1'); } catch { /* sem storage */ }
    px('track', 'Purchase', { value: pedido.valor, currency: 'BRL', content_type: 'product', content_name: pedido.descricao, content_category: pedido.rede, order_id: pedido.codigo }, { eventID: `compra_${pedido.codigo}` });
  }, [pedido]);

  async function copiar(texto: string, qual: string) {
    try { await navigator.clipboard.writeText(texto); } catch { /* ignora */ }
    setCopiado(qual);
    setTimeout(() => setCopiado(''), 2000);
  }

  if (erro && !pedido) {
    return (
      <section className="in-secao"><div className="in-largura in-estreito">
        <div className="in-vazio"><h3>{erro}</h3><a className="in-botao" href="#/pedidos">Buscar meus pedidos</a></div>
      </div></section>
    );
  }
  if (!pedido) return <section className="in-secao"><div className="in-largura"><div className="in-carregando">Carregando pedido…</div></div></section>;

  const st = statusDe(pedido);
  const aguardando = pedido.status === 'aguardando_pagamento';
  const passos = ['aguardando_pagamento', 'pago', 'em_andamento', 'concluido'];
  const idx = passos.indexOf(pedido.status);

  return (
    <section className="in-secao">
      <div className="in-largura in-estreito">
        <div className="in-pedido">
          <div className="in-pedido-topo">
            <div>
              <small>Pedido</small>
              <h1>{pedido.codigo}</h1>
            </div>
            <span className="in-status" style={{ color: st.cor, borderColor: st.cor }}>{st.nome}</span>
          </div>
          <div className="in-pedido-linha"><SeloRede rede={pedido.rede} /> <b>{pedido.descricao}</b><em className="in-pedido-valor">{reais(pedido.valor)}</em></div>
          <div className="in-pedido-link">Para: {pedido.link}</div>
          {((pedido.desconto_indicacao ?? 0) > 0 || (pedido.credito_usado ?? 0) > 0) && (
            <div className="in-pedido-link">
              {(pedido.desconto_indicacao ?? 0) > 0 && <>Desconto de indicação: {reais(pedido.desconto_indicacao!)}. </>}
              {(pedido.credito_usado ?? 0) > 0 && <>Crédito usado: {reais(pedido.credito_usado!)}.</>}
            </div>
          )}

          {pedido.status !== 'cancelado' && (
            <ol className="in-linha-tempo">
              {['Pagamento', pedido.pendencia || pedido.conferencia ? 'Conferindo dados' : 'Confirmado', 'Em andamento', 'Concluído'].map((n, i) => (
                <li key={n} className={i <= idx ? 'feito' : ''}><i />{n}</li>
              ))}
            </ol>
          )}

          {aguardando && pedido.pix_copia_cola && (
            <div className="in-pix">
              <h2>Pague com Pix</h2>
              {pedido.pix_qr_base64 && <img src={`data:image/png;base64,${pedido.pix_qr_base64}`} alt="QR Code do Pix" width={220} height={220} />}
              <p>Escaneie o QR Code ou use o Pix copia e cola. A confirmação é automática.</p>
              <div className="in-copiar">
                <input readOnly value={pedido.pix_copia_cola} onFocus={(e) => e.target.select()} />
                <button className="in-botao" onClick={() => copiar(pedido.pix_copia_cola!, 'cc')}>{copiado === 'cc' ? 'Copiado!' : 'Copiar'}</button>
              </div>
              <p className="in-aguardando"><span className="in-pulso" /> Aguardando o pagamento…</p>
              {pedido.pagamento === 'pushinpay' && <p className="in-aviso-gateway">{AVISO_PUSHINPAY}</p>}
            </div>
          )}

          {aguardando && !pedido.pix_copia_cola && (
            <div className="in-pix">
              <h2>Pague com Pix</h2>
              <div className="in-pix-valor"><small>Valor exato</small><b>{reais(pedido.valor)}</b></div>
              {chave && (
                <div className="in-copiar">
                  <div className="in-copiar-rotulo"><small>Chave Pix (e-mail)</small><b>{chave}</b></div>
                  <button className="in-botao" onClick={() => copiar(chave, 'chave')}>{copiado === 'chave' ? 'Copiado!' : 'Copiar chave'}</button>
                </div>
              )}
              <ol className="in-instrucoes">
                <li>Faça o Pix de <b>{reais(pedido.valor)}</b> para a chave acima.</li>
                <li>Mande o comprovante no WhatsApp com o código <b>{pedido.codigo}</b>.</li>
                <li>Assim que conferirmos, o pedido entra em andamento e você acompanha aqui.</li>
              </ol>
              <a className="in-botao in-botao-cheio in-botao-whats" target="_blank" rel="noreferrer"
                href={linkWhats(`Olá! Fiz o Pix do pedido ${pedido.codigo} (${pedido.descricao}, ${reais(pedido.valor)}). Segue o comprovante:`)}>
                <IconeWhats /> Já paguei, enviar comprovante
              </a>
            </div>
          )}

          {pedido.pendencia && (pedido.corrigir_link
            ? <CorrigirLink pedido={pedido} onAtualizado={setPedido} />
            : (
              <div className="in-msg-corrigir">
                <b>Precisamos de uma correção para enviar seu pedido</b>
                <p>{pedido.pendencia}</p>
                <a className="in-botao in-botao-cheio in-botao-whats" href={linkSuporte(textoCorrecao(pedido))} target="_blank" rel="noreferrer"><IconeWhats /> Corrigir pelo WhatsApp</a>
              </div>
            ))}
          {pedido.status === 'pago' && pedido.conferencia === 'conferindo' && (
            <p className="in-msg-status in-msg-conferindo"><span className="in-girando" aria-hidden="true" /> Pagamento confirmado! Estamos conferindo o link do seu pedido, leva só alguns segundos.</p>
          )}
          {pedido.status === 'pago' && pedido.conferencia === 'revisao' && pedido.aviso && <p className="in-msg-status">{pedido.aviso}</p>}
          {pedido.status === 'pago' && !pedido.pendencia && !pedido.conferencia && <p className="in-msg-status">Pagamento confirmado! Seu pedido entra em andamento em instantes.</p>}
          {pedido.status === 'em_andamento' && <p className="in-msg-status">Seu pedido está sendo entregue. Pacotes maiores chegam de forma gradual.</p>}
          {pedido.status === 'concluido' && <p className="in-msg-status">Pedido concluído. Obrigado por comprar com a Inner! 💜</p>}
          {pedido.status === 'cancelado' && <p className="in-msg-status">Esse pedido foi cancelado. Se você já pagou, fale com a gente no WhatsApp.</p>}

          {!aguardando && pedido.status !== 'cancelado' && (
            <a className="in-botao in-botao-cheio in-acompanhar" href="#/pedidos">Acompanhar meus pedidos</a>
          )}
          {!aguardando && pedido.status !== 'cancelado' && pedido.pagamento !== 'teste' && (
            <a className="in-cta-indique" href="#/indique">
              <b>🎁 Indique e ganhe crédito</b>
              <span>Seus amigos ganham 15% de desconto e você ganha 15% de cashback em crédito na loja a cada compra deles.</span>
              <i className="in-cta-indique-botao">Pegar meu link de indicação →</i>
            </a>
          )}
          <a className="in-botao-sec in-botao-cheio in-suporte" href={linkSuporte(textoSuporte(pedido))} target="_blank" rel="noreferrer">
            <IconeWhats /> Chamar suporte sobre este pedido
          </a>
          <p className="in-nota">Guarde o código <b>{pedido.codigo}</b>. Com ele você acompanha o pedido em <a href="#/pedidos">Meus pedidos</a>, a qualquer momento.</p>
        </div>
      </div>
    </section>
  );
}

/* ===== Meus pedidos ===== */
// Mensagem pronta para o suporte, com o código do pedido (a IA do WhatsApp reconhece e busca o pedido)
// Suporte dos pedidos: número Inner 4 (+55 51 92011-6562). As vendas continuam no WhatsApp da loja.
const WHATS_SUPORTE = '5551920116562';
const linkSuporte = (texto: string) => `https://wa.me/${WHATS_SUPORTE}?text=${encodeURIComponent(texto)}`;
const textoSuporte = (p: { codigo: string; descricao: string }) => `Olá! Preciso de ajuda com o meu pedido ${p.codigo}, feito no site (${p.descricao}).`;
/* Link errado depois do pagamento: o cliente corrige ali mesmo e o pedido é conferido de novo na hora */
function CorrigirLink({ pedido, onAtualizado }: { pedido: Pedido; onAtualizado: (p: Pedido) => void }) {
  const [novo, setNovo] = useState('');
  const [enviando, setEnviando] = useState<'' | 'link' | 'confirmar'>('');
  const [erro, setErro] = useState('');
  const perfil = pedido.corrigir_link === 'perfil';
  const rede = REDES.find((r) => r.id === pedido.rede)?.nome ?? 'rede social';
  async function enviar(confirmar: boolean) {
    setEnviando(confirmar ? 'confirmar' : 'link');
    setErro('');
    try {
      const r = await api<{ pedido: Pedido }>({ acao: 'pedido_corrigir_link', codigo: pedido.codigo, link: confirmar ? undefined : novo, confirmar });
      setNovo('');
      onAtualizado(r.pedido);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setEnviando('');
    }
  }
  return (
    <div className="in-msg-corrigir">
      <b>O link do seu pedido precisa de correção</b>
      <p>{pedido.pendencia}</p>
      {pedido.link && <p className="in-link-enviado">Link enviado: <span>{pedido.link}</span></p>}
      <form className="in-corrigir-form" onSubmit={(e) => { e.preventDefault(); if (novo.trim() && !enviando) enviar(false); }}>
        <input value={novo} onChange={(e) => setNovo(e.target.value)} inputMode="url" autoComplete="off"
          placeholder={perfil ? `@ ou link do seu perfil no ${rede}` : `Link da publicação no ${rede}`} aria-label="Link correto" />
        <button className="in-botao in-botao-cheio" disabled={!!enviando || !novo.trim()}>{enviando === 'link' ? 'Conferindo o link…' : 'Corrigir link'}</button>
      </form>
      <small>{perfil ? 'Cole o @ ou o link do seu perfil.' : 'Abra a publicação, toque em compartilhar e depois em Copiar link.'} O perfil precisa estar público.</small>
      {erro && <div className="in-alerta">{erro}</div>}
      <div className="in-corrigir-outros">
        {pedido.pode_confirmar && (
          <button type="button" className="in-link" disabled={!!enviando} onClick={() => enviar(true)}>
            {enviando === 'confirmar' ? 'Enviando…' : 'Meu link está certo'}
          </button>
        )}
        <a className="in-link" href={linkSuporte(textoCorrecao(pedido))} target="_blank" rel="noreferrer">Prefiro corrigir pelo WhatsApp</a>
      </div>
    </div>
  );
}

const textoCorrecao = (p: { codigo: string; descricao: string }) => `Olá! Quero corrigir o link do meu pedido ${p.codigo} (${p.descricao}). O link certo é: `;

function MeusPedidos({ linkWhats }: { linkWhats: ((t: string) => string) | null }) {
  const [termo, setTermo] = useState('');
  const [lista, setLista] = useState<Pedido[] | null>(null);
  const [erro, setErro] = useState('');
  const [buscando, setBuscando] = useState(false);

  const buscar = useCallback(async (t: string) => {
    if (!t.trim()) return;
    setBuscando(true);
    setErro('');
    try {
      const r = await api<{ pedidos: Pedido[] }>({ acao: 'pedidos_buscar', termo: t });
      setLista(r.pedidos);
    } catch (e) {
      setErro((e as Error).message);
      setLista(null);
    } finally {
      setBuscando(false);
    }
  }, []);

  useEffect(() => {
    try {
      const w = localStorage.getItem('inner_ultimo_whats');
      if (w) { setTermo(w); buscar(w); }
    } catch { /* sem storage */ }
  }, [buscar]);

  return (
    <section className="in-secao">
      <div className="in-largura in-estreito">
        <span className="in-sobretitulo">Acompanhamento</span>
        <h1 className="in-titulo-pagina">Meus pedidos</h1>
        <a className="in-cta-indique" href="#/indique">
          <b>🎁 Indique e ganhe crédito</b>
          <span>Mande seu link para os amigos: eles ganham 15% de desconto e você ganha 15% de cashback em crédito na loja.</span>
          <i className="in-cta-indique-botao">Pegar meu link de indicação →</i>
        </a>
        <form className="in-busca" onSubmit={(e) => { e.preventDefault(); buscar(termo); }}>
          <input value={termo} onChange={(e) => setTermo(e.target.value)} placeholder="Código do pedido ou WhatsApp" />
          <button className="in-botao" disabled={buscando || !termo.trim()}>{buscando ? 'Buscando…' : 'Buscar'}</button>
        </form>
        {erro && <div className="in-alerta">{erro}</div>}
        {lista && !lista.length && <div className="in-vazio"><h3>Nenhum pedido encontrado.</h3><p>Confira o código ou o número usado na compra.</p></div>}
        {lista && lista.length > 0 && (
          <div className="in-lista-pedidos">
            {lista.map((p) => {
              const st = statusDe(p);
              return (
                <div key={p.codigo} className="in-pedido-bloco">
                  <a className="in-pedido-item" href={`#/pedido/${p.codigo}`}>
                    <SeloRede rede={p.rede} />
                    <div><b>{p.descricao}</b><small>{p.codigo} · {dataHora(p.criado_em)}</small></div>
                    <span className="in-status" style={{ color: st.cor, borderColor: st.cor }}>{st.nome}</span>
                  </a>
                  {linkWhats && (
                    <a className="in-suporte-mini" href={linkWhats(textoSuporte(p))} target="_blank" rel="noreferrer"><IconeWhats /> Chamar suporte sobre este pedido</a>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

/* ===== Indique e ganhe ===== */
type PrecoCheckout = { preco: number; desconto: number; desconto_pct: number; credito: number; saldo: number; total: number; aviso: string | null; credito_bloqueado: string | null; credito_max_pct: number };
type MinhaIndicacao = {
  codigo: string; link: string; saldo: number; ganhos: number;
  amigos: { tel: string; desde: string }[];
  extrato: { valor: number; tipo: string; obs: string | null; em: string }[];
  regras: { desconto_pct: number; cashback_pct: number; max_compras: number; credito_max_pct: number };
};
const NOME_CREDITO: Record<string, string> = { cashback: 'Cashback de indicação', uso: 'Usado em pedido', estorno: 'Crédito devolvido', estorno_cashback: 'Cashback estornado', ajuste: 'Ajuste' };
function IndiqueGanhe() {
  const [whats, setWhats] = useState('');
  const [dados, setDados] = useState<MinhaIndicacao | null>(null);
  const [erro, setErro] = useState('');
  const [buscando, setBuscando] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [buscado, setBuscado] = useState('');
  const buscar = useCallback(async (w: string) => {
    if (!w.trim()) return;
    setBuscando(true);
    setErro('');
    try {
      setDados(await api<MinhaIndicacao>({ acao: 'indicacao_minha', whatsapp: w }));
      setBuscado(w);
      try { localStorage.setItem('inner_ultimo_whats', w); } catch { /* sem storage */ }
    } catch (e) {
      setErro((e as Error).message);
      setDados(null);
    } finally {
      setBuscando(false);
    }
  }, []);
  useEffect(() => {
    try { const w = localStorage.getItem('inner_ultimo_whats'); if (w) { setWhats(w); buscar(w); } } catch { /* sem storage */ }
  }, [buscar]);
  const r = dados?.regras ?? { desconto_pct: 15, cashback_pct: 15, max_compras: 5, credito_max_pct: 50 };
  const textoConvite = dados ? `Eu compro engajamentos no site da Inner e gostei dos serviços. Pelo meu link você ganha ${r.desconto_pct}% de desconto: ${dados.link}` : '';
  async function copiar() {
    if (!dados) return;
    try { await navigator.clipboard.writeText(dados.link); } catch { /* ignora */ }
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2000);
  }
  return (
    <section className="in-secao">
      <div className="in-largura in-estreito">
        <span className="in-sobretitulo">Programa de indicação</span>
        <h1 className="in-titulo-pagina">Indique e ganhe</h1>
        <div className="in-indique-passos">
          <div><b>1</b><span>Pegue seu link aqui embaixo e mande para os amigos.</span></div>
          <div><b>2</b><span>Eles ganham <strong>{r.desconto_pct}% de desconto</strong> nas {r.max_compras} primeiras compras.</span></div>
          <div><b>3</b><span>Você ganha <strong>{r.cashback_pct}% de cada uma dessas compras</strong> em crédito na loja.</span></div>
        </div>
        <div className="in-indique-exemplo">
          <b>Exemplo</b>
          <p>Seu amigo faz 5 compras de {reais(40)}. Em cada pedido ele ganha {reais(40 * r.desconto_pct / 100)} de desconto ({r.desconto_pct}%).</p>
          <p>Nas 5 compras de {reais(40)}, são {reais(200)} em pedidos, e você ganha <strong>{reais(200 * r.cashback_pct / 100)} de cashback</strong> ({r.cashback_pct}% de {reais(200)}).</p>
        </div>
        <form className="in-busca" onSubmit={(e) => { e.preventDefault(); buscar(whats); }}>
          <input value={whats} onChange={(e) => setWhats(e.target.value)} placeholder="WhatsApp usado nas suas compras" inputMode="tel" />
          {/* Com o link já na tela, o botão some; volta se a pessoa trocar o número */}
          {(!dados || whats !== buscado) && <button className="in-botao" disabled={buscando || !whats.trim()}>{buscando ? 'Buscando…' : 'Ver meu link'}</button>}
        </form>
        {erro && <div className="in-alerta">{erro}</div>}
        {dados && (
          <>
            <div className="in-indique-link">
              <small>Seu link de indicação</small>
              <div className="in-copiar">
                <input readOnly value={dados.link} onFocus={(e) => e.target.select()} />
                <button type="button" className="in-botao" onClick={copiar}>{copiado ? 'Copiado!' : 'Copiar'}</button>
              </div>
              <a className="in-botao in-botao-cheio in-botao-whats" href={`https://wa.me/?text=${encodeURIComponent(textoConvite)}`} target="_blank" rel="noreferrer">
                <IconeWhats /> Enviar para amigos no WhatsApp
              </a>
            </div>
            <div className="in-indique-numeros">
              <div><small>Seu crédito</small><b>{reais(dados.saldo)}</b></div>
              <div><small>Já ganhou</small><b>{reais(dados.ganhos)}</b></div>
              <div><small>Amigos</small><b>{dados.amigos.length}</b></div>
            </div>
            {dados.saldo > 0 && <a className="in-botao in-botao-cheio" href="#/" onClick={(e) => { e.preventDefault(); irPara({ tipo: 'inicio' }); setTimeout(() => document.getElementById('servicos')?.scrollIntoView({ behavior: 'smooth' }), 50); }}>Usar meu crédito</a>}
            {dados.extrato.length > 0 && (
              <div className="in-indique-extrato">
                <h3>Extrato</h3>
                {dados.extrato.map((c, i) => (
                  <div key={i}><span>{NOME_CREDITO[c.tipo] ?? c.tipo}<small>{dataHora(c.em)}</small></span><b className={c.valor >= 0 ? 'in-verde' : ''}>{c.valor >= 0 ? '+' : '−'} {reais(Math.abs(c.valor))}</b></div>
                ))}
              </div>
            )}
          </>
        )}
        <div className="in-indique-regras">
          <h3>Regras</h3>
          <ul>
            <li>O desconto vale para quem nunca comprou com a gente, nas {r.max_compras} primeiras compras feitas no site, em qualquer serviço.</li>
            <li>O cashback é de {r.cashback_pct}% do valor do pacote que o amigo comprou e entra quando o pedido dele é concluído. Se o pedido for cancelado, o crédito daquele pedido sai.</li>
            <li><strong>O crédito vale só para pedidos de engajamento</strong> (curtidas, visualizações, comentários, compartilhamentos, reposts e combos). Não vale para seguidores, inscritos ou membros.</li>
            <li>O crédito paga até {r.credito_max_pct}% de cada pedido. É usado no checkout, com o mesmo WhatsApp das suas compras.</li>
            <li>Não vale indicar a si mesmo, nem usar outro número para ganhar o desconto.</li>
          </ul>
        </div>
      </div>
    </section>
  );
}

/* ===== Termos ===== */
function Termos({ onFechar }: { onFechar: () => void }) {
  return (
    <div className="in-modal-fundo" onClick={onFechar}>
      <div className="in-modal in-termos" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Termos de serviço">
        <header><b>Termos de serviço e privacidade</b><button type="button" className="in-x" onClick={onFechar} aria-label="Fechar">✕</button></header>
        <div className="in-termos-texto">
          <h4>Serviço</h4>
          <p>A Inner oferece serviços de engajamento para perfis e publicações em redes sociais. Os resultados dependem do perfil estar público e do conteúdo continuar no ar durante a entrega. As plataformas têm regras próprias sobre engajamento; ao contratar, você declara estar ciente delas.</p>
          <h4>Prazos</h4>
          <p>A maioria dos serviços começa em poucos minutos após a confirmação do pagamento. Pacotes grandes são entregues de forma gradual.</p>
          <h4>Cancelamento e crédito</h4>
          <p>Depois de iniciado, o pedido não pode ser cancelado. Se não for possível entregar (por exemplo, perfil privado ou link inválido), entraremos em contato para corrigir ou você recebe crédito no valor do pedido.</p>
          <h4>Reposição</h4>
          <p>Nos serviços com reposição, quedas dentro do prazo do serviço são repostas sem custo.</p>
          <h4>Pagamento</h4>
          <p>{AVISO_PUSHINPAY}</p>
          <h4>Privacidade</h4>
          <p>Coletamos só o necessário para entregar o pedido: o @ ou link informado, seu WhatsApp e, se você quiser, seu e-mail. Não pedimos senha e não compartilhamos seus dados com terceiros, exceto o necessário para processar o pagamento.</p>
        </div>
      </div>
    </div>
  );
}

/* ===== Ícones ===== */
const IconeCheck = () => (<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z" /></svg>);
const IconeCadeado = () => (<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 2a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1V7a5 5 0 0 0-5-5zm-3 8V7a3 3 0 0 1 6 0v3H9z" /></svg>);
const IconeRaio = () => (<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M13 2 4 14h7l-1 8 9-12h-7z" /></svg>);
const IconeEscudo = () => (<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 2 4 5v6c0 5 3.4 9.7 8 11 4.6-1.3 8-6 8-11V5l-8-3zm-1 14-4-4 1.4-1.4L11 13.2l4.6-4.6L17 10l-6 6z" /></svg>);
const IconePix = () => (<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 2.5 21.5 12 12 21.5 2.5 12 12 2.5zm0 3.3L5.8 12l6.2 6.2 6.2-6.2L12 5.8zm0 3.4L14.8 12 12 14.8 9.2 12 12 9.2z" /></svg>);
const IconeWhats = () => (<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.7 15l-1.3 5 5.1-1.3A10 10 0 1 0 12 2zm0 18a8 8 0 0 1-4.1-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8 8 0 1 1 12 20zm4.4-6c-.2-.1-1.4-.7-1.6-.8-.2-.1-.4-.1-.5.1l-.7.9c-.1.2-.3.2-.5.1a6.5 6.5 0 0 1-3.2-2.8c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.7-1.7c-.2-.4-.4-.4-.5-.4h-.5a1 1 0 0 0-.7.3 2.8 2.8 0 0 0-.9 2.1 4.9 4.9 0 0 0 1 2.6 11.2 11.2 0 0 0 4.3 3.8c1.6.7 2.2.7 3 .6.5-.1 1.4-.6 1.6-1.1.2-.6.2-1 .1-1.1l-.4-.3z" /></svg>);
const IconeLupa = () => (<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M10 2a8 8 0 0 1 6.3 12.9l5.4 5.4-1.4 1.4-5.4-5.4A8 8 0 1 1 10 2zm0 2a6 6 0 1 0 0 12 6 6 0 0 0 0-12zm-1 2h2v3h3v2h-3v3H9v-3H6V9h3V6z" /></svg>);
const IconeSeta = ({ esquerda }: { esquerda?: boolean }) => (<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" style={esquerda ? { transform: 'rotate(180deg)' } : undefined}><path fill="currentColor" d="M8.6 5.4 7.2 6.8 12.4 12l-5.2 5.2 1.4 1.4L15.2 12z" /></svg>);

/* ===== Estilo (fundo branco, cores da Inner) ===== */
function Estilo() {
  return (
    <style>{`
      @import url('https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700;800;900&display=swap');
      :root { --in-fundo: #ffffff; --in-suave: #f8f4ff; --in-cartao: #ffffff; --in-borda: #ece4f8;
        --in-texto: #1b0b40; --in-texto-2: #6a5c88; --in-rosa: #d6249f; --in-roxo: #7b2ff7; --in-laranja: #ff6a3d; --in-amarelo: #ffd23f;
        --in-grad: linear-gradient(135deg, #7b2ff7 0%, #d6249f 55%, #ff6a3d 100%);
        --in-sombra: 0 10px 30px -18px rgba(60, 20, 120, .35); }
      html { scroll-behavior: smooth; }
      body { margin: 0; background: #fff; }
      .in-raiz { min-height: 100vh; background: #fff; color: var(--in-texto);
        font-family: Poppins, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; line-height: 1.5; overflow-x: hidden; }
      .in-raiz *, .in-raiz *::before, .in-raiz *::after { box-sizing: border-box; }
      .in-raiz a { color: inherit; text-decoration: none; }
      .in-raiz button { font: inherit; cursor: pointer; }
      .in-largura { width: 100%; max-width: 1240px; margin: 0 auto; padding: 0 32px; }
      .in-raiz { width: 100%; }
      .in-estreito { max-width: 760px; }

      .in-topo { position: sticky; top: 0; z-index: 30; background: rgba(255,255,255,.9); backdrop-filter: blur(12px); border-bottom: 1px solid var(--in-borda); }
      .in-topo-linha { display: flex; align-items: center; justify-content: space-between; height: 68px; gap: 16px; }
      .in-marca { display: inline-flex; align-items: center; gap: 10px; background: none; border: 0; color: var(--in-texto); padding: 0; }
      .in-marca span { display: flex; flex-direction: column; line-height: 1; text-align: left; }
      .in-marca b { font-weight: 800; font-size: 20px; letter-spacing: .06em; }
      .in-marca small { font-size: 8.5px; letter-spacing: .28em; color: var(--in-texto-2); margin-top: 4px; }
      .in-nav { display: flex; align-items: center; gap: 22px; font-size: 14.5px; font-weight: 500; }
      .in-nav a { color: var(--in-texto-2); }
      .in-nav a:hover { color: var(--in-roxo); }
      .in-nav .in-nav-pedidos { color: #fff; background: var(--in-grad); padding: 8px 16px; border-radius: 999px; font-weight: 600; }
      .in-nav .in-nav-pedidos:hover { color: #fff; filter: brightness(1.06); }

      .in-botao { display: inline-flex; align-items: center; justify-content: center; gap: 8px; border: 0; border-radius: 999px; padding: 12px 24px;
        background: var(--in-grad); color: #fff !important; font-weight: 700; font-size: 15px; box-shadow: 0 10px 24px -10px rgba(214,36,159,.6); transition: transform .15s, filter .15s; }
      .in-botao:hover { transform: translateY(-1px); filter: brightness(1.06); }
      .in-botao:disabled { opacity: .45; cursor: not-allowed; transform: none; filter: none; box-shadow: none; }
      .in-botao-sec { display: inline-flex; align-items: center; border: 1.5px solid var(--in-borda); border-radius: 999px; padding: 11px 22px; font-weight: 600; font-size: 15px; background: #fff; color: var(--in-texto); }
      .in-botao-sec:hover { border-color: var(--in-roxo); color: var(--in-roxo); }
      .in-botao-cheio { width: 100%; padding: 15px; font-size: 16px; }
      .in-link { background: none; border: 0; color: var(--in-rosa); padding: 0; text-decoration: underline; font-size: inherit; text-align: left; }

      .in-hero { padding: 60px 0 44px; background:
          radial-gradient(700px 380px at 90% 0%, rgba(214,36,159,.12), transparent 65%),
          radial-gradient(700px 400px at 0% 30%, rgba(123,47,247,.10), transparent 65%), #fff; }
      .in-hero-grade { display: grid; grid-template-columns: 1.1fr .9fr; gap: 40px; align-items: center; }
      .in-etiqueta { display: inline-block; font-size: 12.5px; font-weight: 600; color: var(--in-rosa); background: #fde8f5; border: 1px solid #f8c6e6; padding: 6px 12px; border-radius: 999px; }
      .in-hero h1 { font-size: clamp(38px, 6vw, 66px); line-height: 1.02; font-weight: 900; margin: 18px 0 16px; letter-spacing: -.02em; }
      .in-hero h1 em { font-style: normal; background: var(--in-grad); -webkit-background-clip: text; background-clip: text; color: transparent; }
      .in-hero-sub { font-size: 18px; color: var(--in-texto-2); max-width: 540px; margin: 0 0 26px; }
      .in-hero-botoes { display: flex; gap: 12px; flex-wrap: wrap; }
      .in-confianca { list-style: none; padding: 0; margin: 28px 0 0; display: flex; gap: 10px 22px; flex-wrap: wrap; font-size: 14px; color: var(--in-texto-2); }
      .in-confianca li { display: inline-flex; align-items: center; gap: 7px; }
      .in-confianca svg { color: var(--in-rosa); }
      .in-hero-arte { position: relative; display: grid; place-items: center; min-height: 380px; }
      .in-orbita { position: absolute; width: 330px; height: 330px; border-radius: 50%; background: var(--in-grad); filter: blur(70px); opacity: .28; }
      .in-hero-cartao { position: relative; width: 100%; max-width: 360px; background: linear-gradient(160deg, #2a0f63, #1b0b40); color: #fff; border-radius: 26px;
        padding: 22px; box-shadow: 0 30px 70px -28px rgba(60,20,120,.7); transform: rotate(-2deg); }
      .in-hero-cartao-topo { display: flex; align-items: center; gap: 10px; font-weight: 600; }
      .in-hero-metricas { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 18px 0; }
      .in-hero-metricas div { background: rgba(255,255,255,.08); border-radius: 16px; padding: 14px; }
      .in-hero-metricas b { display: block; font-size: 24px; font-weight: 800; }
      .in-hero-metricas small { color: #cdbff0; font-size: 12.5px; }

      .in-preco-tag { display: inline-flex; align-items: baseline; gap: 6px; background: var(--in-amarelo); color: #1b0b40; padding: 6px 14px; border-radius: 12px; font-weight: 600; font-size: 13px; transform: rotate(-2deg); box-shadow: 0 5px 0 #e0b100; }
      .in-preco-tag b { font-size: 20px; font-weight: 900; }

      .in-secao { padding: 56px 0; }
      .in-secao-video { padding-top: 8px; }
      .in-estreito-video { max-width: 980px; }
      .in-secao.in-secao-video h2 { margin-bottom: 22px; }
      .in-video { position: relative; width: 100%; aspect-ratio: 16 / 9; border-radius: 22px; overflow: hidden; background: #f1ecfb; box-shadow: 0 24px 60px rgba(80,40,160,.18); border: 1px solid #ece6fb; }
      .in-video video { display: block; width: 100%; height: 100%; object-fit: cover; background: #f1ecfb; }
      .in-video-play { position: absolute; inset: 0; display: flex; flex-direction: row; align-items: flex-end; justify-content: flex-start; gap: 12px; border: 0; padding: 22px; cursor: pointer; background: linear-gradient(to top, rgba(27,16,64,.22), transparent 45%); -webkit-tap-highlight-color: transparent; }
      .in-video-cta { display: flex; align-items: center; gap: 12px; }
      .in-video-ico { display: flex; width: 76px; height: 76px; align-items: center; justify-content: center; border-radius: 999px; background: linear-gradient(135deg,#7b2ff7,#d6249f 60%,#ff7a45); box-shadow: 0 14px 34px rgba(214,36,159,.45); padding-left: 4px; transition: transform .15s; }
      .in-video-play:active .in-video-ico { transform: scale(.94); }
      .in-video-play b { font-size: 15px; font-weight: 700; color: #1b1040; background: rgba(255,255,255,.95); padding: 8px 16px; border-radius: 999px; box-shadow: 0 8px 20px rgba(27,16,64,.15); }
      @media (max-width: 600px) {
        .in-video { border-radius: 16px; }
        .in-video-play { padding: 12px; }
        .in-video-cta { gap: 8px; }
        .in-video-ico { width: 52px; height: 52px; }
        .in-video-ico svg { width: 24px; height: 24px; }
        .in-video-play b { font-size: 12px; padding: 5px 12px; }
      }
      .in-secao-alt { background: var(--in-suave); }
      .in-sobretitulo { font-size: 13px; font-weight: 700; letter-spacing: .14em; text-transform: uppercase; color: var(--in-rosa); }
      .in-secao h2, .in-titulo-pagina { font-size: clamp(28px, 4vw, 40px); font-weight: 800; line-height: 1.1; margin: 8px 0 10px; letter-spacing: -.01em; }
      .in-secao-sub { color: var(--in-texto-2); margin: 0 0 26px; max-width: 620px; }

      .in-combos { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px; margin-top: 26px; }
      .in-combo { position: relative; border-radius: 24px; padding: 26px 22px 22px; background: #fff; border: 2px solid var(--in-borda); display: flex; flex-direction: column; box-shadow: var(--in-sombra); }
      .in-combo.combo-0 { border-color: #ffc4b0; }
      .in-combo.combo-1 { border-color: var(--in-roxo); box-shadow: 0 22px 50px -24px rgba(123,47,247,.7); }
      .in-combo.combo-2 { border-color: #ffe08a; }
      .in-suporte { margin-top: 10px; display: flex; align-items: center; justify-content: center; gap: 8px; text-decoration: none; }
      .in-pedido-bloco { display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; min-width: 0; }
      .in-suporte-mini { display: inline-flex; align-items: center; gap: 6px; justify-self: end; font-size: 13px; font-weight: 600; color: #15803d !important; text-decoration: none; padding: 2px 6px; max-width: 100%; }
      .in-suporte-mini svg { width: 16px; height: 16px; }
      .in-acompanhar { margin-top: 14px; text-align: center; text-decoration: none; display: block; }
      .in-aviso-gateway { margin: 10px 0 0; font-size: 11.5px; line-height: 1.45; color: #6b6280; text-align: center; }
      .in-sobretitulo-ig { display: inline-flex; align-items: center; gap: 8px; }
      .in-sobretitulo-ig .in-selo, .in-combo-rede .in-selo, .in-aviso-compra .in-selo { width: 22px; height: 22px; border-radius: 6px; font-size: 9px; }
      .in-combo-rede { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 700; color: #6b6280; margin-bottom: 6px; }
      .in-aviso-compra { position: fixed; left: 16px; bottom: 18px; z-index: 70; display: flex; align-items: center; gap: 10px; max-width: min(360px, calc(100vw - 104px)); background: #fff; color: #1d1530; border-radius: 14px; padding: 10px 12px; box-shadow: 0 10px 30px rgba(29, 21, 48, .18); border: 1px solid #eee6fb; animation: in-aviso-entra .35s ease-out; }
      .in-aviso-compra p { margin: 0; font-size: 13.5px; line-height: 1.35; }
      .in-aviso-compra small { display: block; margin-top: 2px; font-size: 11.5px; color: #6b6280; }
      .in-detalhe-quem { margin: 0; font-size: 15px; line-height: 1.45; }
      .in-detalhe-linha { display: flex; justify-content: space-between; align-items: center; padding: 12px 14px; border-radius: 14px; background: #f6f2ff; }
      .in-detalhe-linha span, .in-detalhe-bloco > span { font-size: 13px; color: var(--in-texto-2); font-weight: 600; }
      .in-detalhe-linha b { font-size: 20px; }
      .in-detalhe-bloco { display: flex; flex-direction: column; gap: 8px; }
      .in-detalhe-bloco .in-modal-itens { margin: 0; }
      .in-detalhe-link { display: block; padding: 10px 12px; border-radius: 12px; background: #f4f4f7; font-size: 13.5px; word-break: break-all; user-select: all; }
      .in-detalhe-cta { justify-content: center; text-align: center; }
      .in-detalhe-compra { display: flex; flex-direction: column; gap: 14px; }
      .in-detalhe-quem { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .in-aviso-compra button.in-aviso-ver { border: 0; cursor: pointer; font-family: inherit; }
      .in-aviso-compra a.in-aviso-ver, .in-aviso-compra button.in-aviso-ver { display: flex; align-items: center; justify-content: center; gap: 6px; width: 100%; box-sizing: border-box; margin-top: 9px; font-size: 14.5px; font-weight: 800; letter-spacing: .2px; color: #fff !important; background: linear-gradient(135deg, #7b2ff7 0%, #d6249f 60%, #ff6a3d 100%); padding: 10px 14px; border-radius: 12px; text-decoration: none; text-shadow: 0 1px 2px rgba(0,0,0,.25); box-shadow: 0 6px 16px rgba(214, 36, 159, .35); animation: in-aviso-pulsa 1.6s ease-in-out infinite; }
      .in-aviso-compra a.in-aviso-ver:hover, .in-aviso-compra button.in-aviso-ver:hover { filter: brightness(1.1); }
      @keyframes in-aviso-pulsa { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.03); } }
      .in-aviso-compra button { flex: none; align-self: flex-start; background: none; border: 0; font-size: 18px; line-height: 1; color: #8b82a0; cursor: pointer; padding: 0 2px; }
      @keyframes in-aviso-entra { from { opacity: 0; transform: translateY(12px); } to { opacity: 1; transform: none; } }
      .in-combo h3 { margin: 0 0 14px; font-size: 24px; font-weight: 800; text-transform: uppercase; letter-spacing: .02em; }
      .in-combo.combo-0 h3 { color: #e8452a; }
      .in-combo.combo-1 h3 { color: var(--in-roxo); }
      .in-combo.combo-2 h3 { color: #d08a00; }
      .in-combo ul, .in-pacote ul, .in-modal-itens { list-style: none; padding: 0; margin: 0 0 18px; display: flex; flex-direction: column; gap: 8px; font-size: 15px; }
      .in-combo li, .in-pacote li, .in-modal-itens li { display: flex; align-items: center; gap: 8px; }
      .in-combo li svg, .in-pacote li svg, .in-modal-itens li svg { color: #16a34a; flex: none; }
      .in-combo-preco { margin: auto 0 16px; }
      .in-combo-preco small { display: block; font-size: 12px; font-weight: 700; text-transform: uppercase; color: var(--in-texto-2); letter-spacing: .1em; }
      .in-combo-preco b { font-size: 40px; font-weight: 900; color: var(--in-texto); line-height: 1.1; }
      .in-badge { position: absolute; top: -12px; right: 16px; background: var(--in-amarelo); color: #1b0b40; font-size: 11.5px; font-weight: 800; padding: 4px 10px; border-radius: 999px; text-transform: uppercase; letter-spacing: .03em; box-shadow: 0 3px 0 #e0b100; }

      .in-redes { display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 14px; margin-top: 22px; }
      .in-rede-cartao { display: flex; align-items: center; gap: 16px; padding: 18px; border-radius: 20px; background: #fff; border: 1px solid var(--in-borda); box-shadow: var(--in-sombra); transition: border-color .15s, transform .15s; }
      .in-rede-cartao:hover { border-color: var(--in-roxo); transform: translateY(-2px); }
      .in-rede-cartao h3 { margin: 0; font-size: 18px; font-weight: 700; }
      .in-rede-cartao p { margin: 2px 0 0; color: var(--in-texto-2); font-size: 13.5px; }
      .in-rede-ver { margin-left: auto; display: inline-flex; align-items: center; gap: 4px; font-size: 13px; color: var(--in-rosa); white-space: nowrap; font-weight: 600; }
      .in-selo { flex: none; display: inline-grid; place-items: center; width: 34px; height: 34px; border-radius: 10px; color: #fff; font-weight: 800; font-size: 13px; letter-spacing: .02em; }
      .in-selo.grande { width: 52px; height: 52px; border-radius: 15px; font-size: 17px; }

      .in-passos { list-style: none; padding: 0; margin: 24px 0 0; display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; }
      .in-passos li { background: #fff; border: 1px solid var(--in-borda); border-radius: 20px; padding: 20px; box-shadow: var(--in-sombra); }
      .in-passos b { display: inline-grid; place-items: center; width: 36px; height: 36px; border-radius: 50%; background: var(--in-grad); color: #fff; font-weight: 800; }
      .in-passos h3 { margin: 12px 0 4px; font-size: 17px; }
      .in-passos p { margin: 0; color: var(--in-texto-2); font-size: 14px; }

      .in-beneficios { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; margin-top: 24px; }
      .in-beneficios div { padding: 20px; border-radius: 20px; background: #fff; border: 1px solid var(--in-borda); }
      .in-beneficios svg { color: var(--in-rosa); width: 26px; height: 26px; }
      .in-beneficios h3 { margin: 10px 0 4px; font-size: 17px; }
      .in-beneficios p { margin: 0; color: var(--in-texto-2); font-size: 14px; }

      .in-dep-topo { display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; }
      .in-dep-topo .in-secao-sub { margin-bottom: 0; }
      .in-dep-setas { display: flex; gap: 10px; flex: none; }
      .in-dep-setas button { width: 48px; height: 48px; border-radius: 50%; border: 1.5px solid var(--in-borda); background: #fff; color: var(--in-texto);
        display: grid; place-items: center; box-shadow: var(--in-sombra); transition: border-color .15s, color .15s; }
      .in-dep-setas button:hover:not(:disabled) { border-color: var(--in-roxo); color: var(--in-roxo); }
      .in-dep-setas button:disabled { opacity: .35; cursor: default; }
      .in-dep-setas svg { width: 20px; height: 20px; }
      .in-depoimentos { display: flex; gap: 20px; overflow-x: auto; scroll-snap-type: x mandatory; scrollbar-width: none; margin-top: 26px;
        padding: 6px 4px 18px; scroll-padding: 4px; align-items: flex-start; }
      .in-depoimentos::-webkit-scrollbar { display: none; }
      .in-dep-item { position: relative; flex: 0 0 300px; scroll-snap-align: start; padding: 0; border: 0; border-radius: 24px; overflow: hidden; background: #fff;
        box-shadow: 0 18px 40px -22px rgba(60,20,120,.45); cursor: zoom-in; transition: transform .2s; }
      .in-dep-item:hover { transform: translateY(-4px); }
      .in-dep-item img { display: block; width: 100%; height: auto; }
      .in-dep-lupa { position: absolute; right: 12px; bottom: 12px; width: 36px; height: 36px; border-radius: 50%; background: rgba(27,11,64,.75); color: #fff;
        display: grid; place-items: center; opacity: 0; transition: opacity .2s; }
      .in-dep-item:hover .in-dep-lupa { opacity: 1; }
      .in-lightbox { position: fixed; inset: 0; z-index: 80; background: rgba(12,4,30,.88); display: flex; align-items: center; justify-content: center; padding: 24px 80px; }
      .in-lightbox img { max-width: 100%; max-height: calc(100vh - 80px); border-radius: 18px; box-shadow: 0 30px 80px rgba(0,0,0,.5); cursor: default; }
      .in-lightbox-x { position: absolute; top: 16px; right: 16px; width: 44px; height: 44px; border-radius: 50%; border: 0; background: rgba(255,255,255,.14); color: #fff; font-size: 18px; }
      .in-lightbox-nav { position: absolute; top: 50%; transform: translateY(-50%); width: 52px; height: 52px; border-radius: 50%; border: 0; background: rgba(255,255,255,.14); color: #fff; display: grid; place-items: center; }
      .in-lightbox-nav svg { width: 24px; height: 24px; }
      .in-lightbox-nav:hover, .in-lightbox-x:hover { background: rgba(255,255,255,.26); }
      .in-lightbox-nav.esq { left: 16px; }
      .in-lightbox-nav.dir { right: 16px; }
      .in-lightbox-conta { position: absolute; bottom: 14px; left: 50%; transform: translateX(-50%); color: #d9cff5; font-size: 13px; }

      .in-faq-grade { display: grid; grid-template-columns: 1fr; gap: 10px; }
      .in-faq { margin-top: 20px; display: flex; flex-direction: column; gap: 10px; }
      .in-faq-item { border: 1px solid var(--in-borda); border-radius: 16px; background: #fff; }
      .in-faq-item.aberto { border-color: #d9c6fb; box-shadow: var(--in-sombra); }
      .in-faq-item button { width: 100%; display: flex; justify-content: space-between; align-items: center; gap: 12px; background: none; border: 0; color: var(--in-texto); padding: 16px 18px; font-weight: 600; font-size: 15.5px; text-align: left; }
      .in-faq-item button span { font-size: 22px; color: var(--in-rosa); }
      .in-faq-item p { margin: 0; padding: 0 18px 16px; color: var(--in-texto-2); }

      .in-secao-rede { padding-top: 28px; }
      .in-voltar { display: inline-flex; align-items: center; gap: 4px; color: var(--in-texto-2) !important; font-size: 14px; }
      .in-rede-titulo { display: flex; align-items: center; gap: 16px; margin: 16px 0 22px; }
      .in-rede-titulo h1 { margin: 0; font-size: clamp(30px, 5vw, 44px); font-weight: 900; line-height: 1.05; }
      .in-rede-titulo p { margin: 2px 0 0; color: var(--in-texto-2); }
      .in-abas { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 6px; scrollbar-width: none; }
      .in-abas button { flex: none; border: 1.5px solid var(--in-borda); background: #fff; color: var(--in-texto-2); border-radius: 999px; padding: 9px 16px; font-weight: 600; font-size: 14px; }
      .in-abas button.ativo { background: var(--in-texto); color: #fff; border-color: var(--in-texto); }
      .in-pacotes { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 16px; margin-top: 22px; }
      .in-pacote { position: relative; display: flex; flex-direction: column; align-items: flex-start; gap: 6px; padding: 22px 18px 18px; border-radius: 22px;
        background: #fff; border: 1px solid var(--in-borda); box-shadow: var(--in-sombra); }
      .in-pacote-qtd { font-size: 34px; font-weight: 900; line-height: 1; }
      .in-pacote-qtd.pequeno { font-size: 22px; text-transform: uppercase; margin-bottom: 8px; color: var(--in-roxo); }
      .in-pacote-nome { color: var(--in-texto-2); font-size: 14px; margin-bottom: 14px; }
      .in-pacote .in-preco-tag { margin: auto 0 16px; }
      .in-pacote .in-botao { width: 100%; padding: 11px; }
      .in-nota { color: var(--in-texto-2); font-size: 13.5px; margin-top: 20px; }
      .in-faixa-presente { background: linear-gradient(90deg,#fff1f6,#f4edff); border-bottom: 1px solid var(--in-borda); text-align: center; padding: 10px 16px; font-size: 14px; color: var(--in-texto); }
      .in-aviso-indica { background: #fff7e6; border: 1px solid #f3d9a4; color: #7a4b00; padding: 10px 14px; border-radius: 12px; font-size: 13.5px; }
      .in-check-credito { background: #f1fbf4; border: 1px solid #b9e8c9; border-radius: 12px; padding: 10px 12px; }
      .in-modal-contas { display: flex; flex-direction: column; gap: 4px; font-size: 14px; color: var(--in-texto-2); }
      .in-modal-contas div { display: flex; justify-content: space-between; }
      .in-verde { color: #15803d !important; }
      .in-cta-indique { display: flex; flex-direction: column; gap: 2px; margin: 16px 0; padding: 14px 16px; border-radius: 16px; background: linear-gradient(135deg,#fff1f6,#f4edff); border: 1px solid #ead9ff; color: var(--in-texto); text-decoration: none; }
      .in-cta-indique b { font-size: 15.5px; }
      .in-cta-indique span { font-size: 13.5px; color: var(--in-texto-2); }
      .in-cta-indique { gap: 4px; transition: transform .12s, box-shadow .12s; }
      .in-cta-indique:hover { transform: translateY(-1px); box-shadow: 0 12px 26px -16px rgba(123,47,247,.55); }
      .in-cta-indique-botao { align-self: flex-start; margin-top: 10px; font-style: normal; display: inline-flex; align-items: center; gap: 6px;
        background: var(--in-grad); color: #fff; font-weight: 700; font-size: 14.5px; padding: 10px 18px; border-radius: 999px; box-shadow: 0 10px 22px -12px rgba(214,36,159,.7); }
      @media (max-width: 560px) { .in-cta-indique-botao { align-self: stretch; justify-content: center; } }
      .in-indique-passos { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin: 16px 0 6px; }
      .in-indique-passos div { background: var(--in-suave); border: 1px solid var(--in-borda); border-radius: 16px; padding: 14px; display: flex; flex-direction: column; gap: 6px; font-size: 14px; }
      .in-indique-passos b { width: 28px; height: 28px; border-radius: 50%; background: var(--in-grad); color: #fff; display: grid; place-items: center; font-size: 14px; }
      .in-indique-link { display: flex; flex-direction: column; gap: 10px; margin: 10px 0 16px; }
      .in-indique-link small { color: var(--in-texto-2); font-size: 13px; }
      .in-indique-numeros { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 14px; }
      .in-indique-numeros div { background: #fff; border: 1px solid var(--in-borda); border-radius: 16px; padding: 12px; text-align: center; }
      .in-indique-numeros small { display: block; color: var(--in-texto-2); font-size: 12.5px; }
      .in-indique-numeros b { font-size: 20px; }
      .in-indique-extrato, .in-indique-regras { margin-top: 18px; }
      .in-indique-exemplo { background: #fff; border: 1.5px dashed #d9c4ff; border-radius: 16px; padding: 14px 16px; margin: 12px 0 4px; font-size: 14.5px; }
      .in-indique-exemplo b { display: block; margin-bottom: 4px; }
      .in-indique-exemplo p { margin: 4px 0; color: var(--in-texto-2); }
      .in-indique-exemplo strong { color: var(--in-texto); }
      .in-indique-destaque { font-weight: 800; color: var(--in-texto) !important; }
      .in-indique-extrato h3, .in-indique-regras h3 { margin: 0 0 8px; font-size: 17px; }
      .in-indique-extrato div { display: flex; justify-content: space-between; align-items: center; padding: 10px 0; border-bottom: 1px solid var(--in-borda); font-size: 14px; }
      .in-indique-extrato small { display: block; color: var(--in-texto-2); font-size: 12px; }
      .in-indique-regras ul { margin: 0; padding-left: 18px; color: var(--in-texto-2); font-size: 14px; display: flex; flex-direction: column; gap: 6px; }
      .in-vazio { text-align: center; padding: 40px 20px; border-radius: 22px; background: var(--in-suave); border: 1px solid var(--in-borda); }
      .in-vazio h3 { margin: 0 0 6px; }
      .in-vazio p { color: var(--in-texto-2); margin: 0 0 18px; }
      .in-carregando { padding: 40px 0; color: var(--in-texto-2); text-align: center; }
      .in-alerta { background: #fdecec; border: 1px solid #f5b5b5; color: #a12121; padding: 10px 14px; border-radius: 12px; font-size: 14px; margin: 12px 0; }

      .in-app-faixa { display: flex; align-items: center; gap: 10px; padding: 10px 12px; background: #0f0f11; color: #fff; }
      .in-app-faixa img { border-radius: 10px; flex: none; }
      .in-app-faixa-txt { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.25; }
      .in-app-faixa-txt b { font-size: 14px; }
      .in-app-faixa-txt span { font-size: 12.5px; color: #c9c9d1; }
      .in-app-faixa-bt { flex: none; border: 0; border-radius: 999px; padding: 8px 16px; background: #e3262f; color: #fff; font-weight: 700; font-size: 14px; cursor: pointer; }
      .in-app-faixa-x { flex: none; border: 0; background: transparent; color: #9a9aa5; font-size: 22px; line-height: 1; padding: 4px 6px; cursor: pointer; }
      .in-app-ajuda { align-items: center; text-align: center; }
      .in-app-ajuda header { align-self: stretch; display: flex; justify-content: space-between; align-items: center; }
      .in-app-ajuda img { border-radius: 16px; }
      .in-app-ajuda h3 { margin: 0; font-size: 20px; }
      .in-app-ajuda ol { text-align: left; margin: 0; padding-left: 22px; display: flex; flex-direction: column; gap: 8px; font-size: 15px; }
      .in-app-ajuda p { margin: 0; color: var(--in-texto-2); font-size: 14px; }
      .in-modal-fundo { position: fixed; inset: 0; z-index: 60; background: rgba(27,11,64,.45); backdrop-filter: blur(3px); display: grid; place-items: center; padding: 16px; }
      .in-modal { width: 100%; max-width: 460px; max-height: calc(100dvh - 32px); overflow-y: auto; background: #fff; border-radius: 24px; padding: 20px; display: flex; flex-direction: column; gap: 14px; color: var(--in-texto); box-shadow: 0 30px 80px -20px rgba(27,11,64,.45); }
      .in-modal header { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
      .in-modal-resumo { display: flex; align-items: center; gap: 12px; }
      .in-modal-resumo small { display: block; color: var(--in-texto-2); font-size: 12.5px; }
      .in-modal-resumo b { font-size: 17px; }
      .in-x { width: 34px; height: 34px; border-radius: 50%; border: 0; background: var(--in-suave); color: var(--in-texto); flex: none; }
      .in-modal label { display: flex; flex-direction: column; gap: 6px; font-size: 14px; font-weight: 600; }
      .in-modal label i { font-weight: 400; color: var(--in-texto-2); font-style: normal; }
      .in-modal input:not([type=checkbox]), .in-busca input, .in-copiar input { width: 100%; height: 46px; border-radius: 12px; border: 1.5px solid var(--in-borda); background: #fff; color: var(--in-texto); padding: 0 14px; font: inherit; font-size: 15px; outline: 0; }
      .in-modal input:focus, .in-busca input:focus { border-color: var(--in-roxo); box-shadow: 0 0 0 3px rgba(123,47,247,.12); }
      .in-modal label small { font-weight: 400; color: var(--in-texto-2); font-size: 12.5px; }
      .in-modal textarea.in-comentarios { width: 100%; border-radius: 12px; border: 1.5px solid var(--in-borda); background: #fff; color: var(--in-texto); padding: 10px 14px; font: inherit; font-size: 15px; font-weight: 400; line-height: 1.5; outline: 0; resize: vertical; }
      .in-modal textarea.in-comentarios:focus { border-color: var(--in-roxo); box-shadow: 0 0 0 3px rgba(123,47,247,.12); }
      .in-modal label small.in-erro-campo { color: #a12121; }
      .in-modal label small.in-ok-campo { color: #137a3a; }
      .in-modal .in-check { flex-direction: row; align-items: flex-start; gap: 10px; font-weight: 400; font-size: 13.5px; color: var(--in-texto-2); }
      .in-check input { width: 18px; height: 18px; margin: 2px 0 0; accent-color: var(--in-roxo); flex: none; }
      .in-modal-total { display: flex; justify-content: space-between; align-items: baseline; border-top: 1px solid var(--in-borda); padding-top: 12px; }
      .in-modal-total b { font-size: 28px; font-weight: 900; }
      .in-modal-itens { margin: 0; }
      .in-termos { max-width: 620px; }
      .in-termos-texto h4 { margin: 14px 0 4px; }
      .in-termos-texto p { margin: 0; color: var(--in-texto-2); font-size: 14px; }

      .in-pedido { background: #fff; border: 1px solid var(--in-borda); border-radius: 26px; padding: 26px; box-shadow: var(--in-sombra); }
      .in-pedido-topo { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
      .in-pedido-topo small { color: var(--in-texto-2); }
      .in-pedido-topo h1 { margin: 0; font-size: 34px; font-weight: 900; letter-spacing: .04em; }
      .in-msg-corrigir { border: 1.5px solid #fdba74; background: #fff7ed; border-radius: 16px; padding: 14px 16px; display: flex; flex-direction: column; gap: 8px; color: #7c2d12; }
      .in-msg-corrigir p { margin: 0; font-size: 14.5px; line-height: 1.45; }
      .in-msg-corrigir small { font-size: 12.5px; color: #9a3412; }
      .in-link-enviado span { word-break: break-all; opacity: .8; }
      .in-corrigir-form { display: flex; flex-direction: column; gap: 8px; }
      .in-corrigir-form input { width: 100%; height: 46px; border-radius: 12px; border: 1.5px solid #fdba74; background: #fff; color: var(--in-texto); padding: 0 14px; font: inherit; font-size: 15px; outline: 0; }
      .in-corrigir-form input:focus { border-color: var(--in-roxo); box-shadow: 0 0 0 3px rgba(123,47,247,.12); }
      .in-corrigir-outros { display: flex; flex-wrap: wrap; gap: 6px 18px; font-size: 14px; }
      .in-msg-conferindo { display: flex; align-items: center; gap: 10px; background: #f3edff; border-color: #d8c6ff; color: #4c1d95; }
      .in-girando { width: 16px; height: 16px; flex: none; border-radius: 50%; border: 2px solid #c4b5fd; border-top-color: #7b2ff7; animation: in-gira .8s linear infinite; }
      @keyframes in-gira { to { transform: rotate(360deg); } }
      .in-status { display: inline-block; border: 1.5px solid; border-radius: 999px; padding: 5px 12px; font-size: 13px; font-weight: 700; white-space: nowrap; background: #fff; }
      .in-pedido-linha { display: flex; align-items: center; gap: 10px; margin-top: 16px; font-size: 16px; }
      .in-pedido-linha .in-pedido-valor { margin-left: auto; font-style: normal; font-weight: 800; white-space: nowrap; }
      .in-pedido-link { color: var(--in-texto-2); font-size: 13.5px; margin-top: 6px; word-break: break-all; }
      .in-linha-tempo { list-style: none; padding: 0; margin: 22px 0; display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; font-size: 12.5px; color: var(--in-texto-2); }
      .in-linha-tempo li { display: flex; flex-direction: column; gap: 6px; }
      .in-linha-tempo i { height: 6px; border-radius: 6px; background: var(--in-borda); }
      .in-linha-tempo li.feito { color: var(--in-texto); font-weight: 600; }
      .in-linha-tempo li.feito i { background: var(--in-grad); }
      .in-pix { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 12px; background: var(--in-suave); border-radius: 20px; padding: 22px; }
      .in-pix h2 { margin: 0; font-size: 22px; }
      .in-pix img { background: #fff; border-radius: 14px; padding: 8px; }
      .in-pix p { margin: 0; color: var(--in-texto-2); font-size: 14px; }
      .in-pix-valor small { display: block; color: var(--in-texto-2); font-size: 12.5px; }
      .in-pix-valor b { font-size: 36px; font-weight: 900; }
      .in-copiar { display: flex; gap: 8px; width: 100%; align-items: center; }
      .in-copiar .in-botao { flex: none; padding: 12px 18px; }
      .in-copiar-rotulo { flex: 1; text-align: left; background: #fff; border: 1.5px solid var(--in-borda); border-radius: 12px; padding: 8px 14px; min-width: 0; }
      .in-copiar-rotulo small { display: block; color: var(--in-texto-2); font-size: 12px; }
      .in-copiar-rotulo b { font-size: 17px; letter-spacing: .03em; word-break: break-all; }
      .in-instrucoes { text-align: left; margin: 4px 0; padding-left: 20px; color: var(--in-texto-2); font-size: 14px; display: flex; flex-direction: column; gap: 6px; align-self: stretch; }
      .in-instrucoes b { color: var(--in-texto); }
      .in-botao-whats { background: #1fae54 !important; box-shadow: 0 10px 24px -12px rgba(31,174,84,.8); }
      .in-aguardando { display: inline-flex; align-items: center; gap: 8px; }
      .in-pulso { width: 10px; height: 10px; border-radius: 50%; background: var(--in-rosa); animation: in-pulso 1.2s infinite; }
      @keyframes in-pulso { 0%,100% { opacity: 1; } 50% { opacity: .3; } }
      .in-msg-status { background: #e9f9ef; border: 1px solid #b9e8c9; color: #14532d; border-radius: 14px; padding: 12px 14px; margin: 14px 0 0; }

      .in-busca { display: flex; gap: 10px; margin: 18px 0; }
      .in-busca .in-botao { flex: none; }
      .in-lista-pedidos { display: flex; flex-direction: column; gap: 10px; }
      .in-pedido-item { display: flex; align-items: center; gap: 12px; padding: 14px 16px; border-radius: 16px; background: #fff; border: 1px solid var(--in-borda); }
      .in-pedido-item:hover { border-color: var(--in-roxo); }
      .in-pedido-item div { flex: 1; min-width: 0; }
      .in-pedido-item b { display: block; font-size: 15px; }
      .in-pedido-item small { color: var(--in-texto-2); font-size: 12.5px; }

      .in-rodape { padding: 44px 0 26px; margin-top: 30px; background: #1b0b40; color: #fff; }
      .in-rodape .in-marca { color: #fff; }
      .in-rodape .in-marca small { color: #b9a9e0; }
      .in-rodape-grade { display: grid; grid-template-columns: 1.4fr 1fr 1fr; gap: 30px; }
      .in-rodape p { color: #c9bde6; font-size: 14px; max-width: 340px; }
      .in-rodape h4 { margin: 4px 0 10px; font-size: 14px; text-transform: uppercase; letter-spacing: .12em; color: #ff9fd6; }
      .in-rodape a, .in-rodape .in-link { display: block; color: #c9bde6; font-size: 14px; margin: 6px 0; text-decoration: none; }
      .in-rodape a:hover, .in-rodape .in-link:hover { color: #fff; }
      .in-copy { color: #9d8fc4; font-size: 12.5px; margin-top: 28px; }
      .in-whats-flutuante { position: fixed; right: 18px; bottom: 18px; z-index: 40; width: 56px; height: 56px; border-radius: 50%; background: #1fae54; color: #fff !important;
        display: grid; place-items: center; box-shadow: 0 12px 30px -8px rgba(0,0,0,.35); }
      .in-whats-flutuante svg { width: 28px; height: 28px; }

      @media (min-width: 1000px) {
        .in-hero { padding: 56px 0 40px; }
        .in-hero-arte { min-height: 340px; }
        .in-redes { grid-template-columns: repeat(5, 1fr); gap: 16px; }
        .in-rede-cartao { flex-direction: column; align-items: flex-start; gap: 14px; padding: 22px 20px; }
        .in-rede-cartao > div { flex: 1; }
        .in-rede-ver { margin-left: 0; }
        .in-faq-grade { grid-template-columns: 380px 1fr; gap: 60px; align-items: start; }
        .in-faq-lado { position: sticky; top: 100px; }
        .in-faq-lado .in-secao-sub { margin-bottom: 22px; }
        .in-faq { margin-top: 0; }
      }
      @media (min-width: 1500px) {
        .in-largura { max-width: 1320px; }
        .in-largura.in-estreito { max-width: 820px; }
        .in-hero { padding: 64px 0 48px; }
        .in-hero h1 { font-size: 76px; }
        .in-hero-sub { font-size: 19px; max-width: 580px; }
        .in-hero-cartao { max-width: 400px; padding: 26px; }
        .in-secao { padding: 72px 0; }
        .in-pacotes { grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); }
        .in-dep-item { flex-basis: 320px; }
      }
      @media (max-width: 900px) {
        .in-hero-grade { grid-template-columns: 1fr; }
        .in-hero-arte { min-height: 300px; }
        .in-combos, .in-beneficios { grid-template-columns: 1fr; }
        .in-passos { grid-template-columns: 1fr 1fr; }
        .in-rodape-grade { grid-template-columns: 1fr 1fr; }
        .in-rodape-grade > :first-child { grid-column: 1 / -1; }
        .in-dep-item { flex-basis: 270px; }
      }
      @media (max-width: 560px) {
        .in-aviso-compra { top: 12px; bottom: auto; left: 12px; right: 12px; max-width: none; }
        .in-largura { padding: 0 16px; }
        .in-nav a:not(.in-nav-pedidos) { display: none; }
        .in-hero { padding-top: 36px; }
        .in-hero-sub { font-size: 16px; }
        .in-redes { grid-template-columns: 1fr; }
        .in-pacotes { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
        .in-pacote.combo { grid-column: 1 / -1; }
        .in-pacote-nome { font-size: 13px; }
        .in-pacote { padding: 18px 14px 14px; }
        .in-pacote-qtd { font-size: 26px; }
        .in-passos { grid-template-columns: 1fr; }
        .in-dep-setas { display: none; }
        .in-depoimentos { gap: 14px; margin-right: -16px; padding-right: 16px; }
        .in-dep-item { flex-basis: 78vw; border-radius: 20px; }
        .in-lightbox { padding: 60px 12px; }
        .in-lightbox-nav { top: auto; bottom: 10px; transform: none; width: 44px; height: 44px; }
        .in-modal-fundo { align-items: end; padding: 0; }
        .in-modal { border-radius: 24px 24px 0 0; max-height: 94dvh; }
        .in-pedido { padding: 20px; }
        .in-linha-tempo { font-size: 11px; }
        .in-busca { flex-direction: column; }
        .in-indique-passos { grid-template-columns: 1fr; }
        .in-copiar { flex-direction: column; align-items: stretch; }
      }
    `}</style>
  );
}
