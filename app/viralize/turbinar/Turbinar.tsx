'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  api, px, cookie, reais, numero, curto, curtidasDe, compartilhamentosDe, COR, cartao, entrada,
  BotaoPrincipal, Cabecalho, ESTILO_GLOBAL, type Pacote, type Pedido,
} from '../comum';

// Checkout da /viralize: escolhe a quantidade, cola o link do Reels, informa o WhatsApp e paga por Pix.
// Os planos são os pacotes "viralize" da loja (painel > Loja > Pacotes); o pedido vira pedido normal da loja.
const BOTOES = [10000, 25000, 50000, 100000, 1000000];

export default function Turbinar() {
  const [pacotes, setPacotes] = useState<Pacote[] | null>(null);
  const [erroCarga, setErroCarga] = useState('');
  const [idx, setIdx] = useState(0);
  const [passo, setPasso] = useState<1 | 2>(1);
  const [link, setLink] = useState('');
  const [whats, setWhats] = useState('');
  const [email, setEmail] = useState('');
  const [erro, setErro] = useState('');
  const [faltando, setFaltando] = useState<{ link?: boolean; whats?: boolean }>({});
  const [enviando, setEnviando] = useState(false);
  const [dica, setDica] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const linkRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api<{ pacotes: Pacote[] }>({ acao: 'catalogo' })
      .then((r) => {
        const lista = r.pacotes.filter((p) => p.rede === 'viralize' && p.quantidade).map((p) => ({ ...p, preco: Number(p.preco) }))
          .sort((a, b) => Number(a.quantidade) - Number(b.quantidade));
        setPacotes(lista);
        const inicial = lista.findIndex((p) => p.quantidade === 100000);
        setIdx(inicial >= 0 ? inicial : 0);
      })
      .catch((e) => setErroCarga((e as Error).message));
    try { setWhats(localStorage.getItem('inner_ultimo_whats') ?? ''); } catch { /* sem storage */ }
  }, []);

  const pac = pacotes?.[idx] ?? null;
  const q = Number(pac?.quantidade ?? 0);
  const pct = pacotes && pacotes.length > 1 ? (idx / (pacotes.length - 1)) * 100 : 0;
  const dadosPixel = useMemo(() => pac ? { value: pac.preco, currency: 'BRL', content_type: 'product', content_name: `${numero(q)} visualizações`, content_category: 'viralize' } : null, [pac, q]);

  useEffect(() => { if (dadosPixel) px('track', 'ViewContent', dadosPixel); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function escolher(views: number) {
    if (!pacotes) return;
    const k = pacotes.findIndex((p) => p.quantidade === views);
    if (k >= 0) setIdx(k);
  }
  async function colar() {
    try {
      const t = (await navigator.clipboard.readText()).trim();
      if (t) { setLink(t); setFaltando((f) => ({ ...f, link: false })); }
    } catch { linkRef.current?.focus(); setErro('Não deu para colar automaticamente. Toque e segure o campo para colar.'); }
  }
  function avancar() {
    const okLink = /^https?:\/\/\S+\.\S+/i.test(link.trim());
    setFaltando({ link: !okLink });
    if (!okLink) { setErro('Cole o link do seu Reels (começando com https://).'); return; }
    setErro('');
    setPasso(2);
    if (dadosPixel) px('track', 'InitiateCheckout', dadosPixel);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  async function pagar() {
    if (!pac) return;
    const w = whats.replace(/\D/g, '');
    if (w.length < 10) { setFaltando({ whats: true }); setErro('Informe seu WhatsApp com DDD.'); return; }
    setEnviando(true); setErro('');
    try {
      const r = await api<{ pedido: Pedido }>({
        acao: 'pedido_criar', pacote_id: pac.id, link: link.trim(), whatsapp: whats, email,
        fbp: cookie('_fbp'), fbc: cookie('_fbc'), url: window.location.href,
      });
      if (dadosPixel) px('track', 'AddPaymentInfo', dadosPixel);
      try { localStorage.setItem('inner_ultimo_whats', whats); } catch { /* sem storage */ }
      window.location.href = `/viralize/pedidos?codigo=${encodeURIComponent(r.pedido.codigo)}`;
    } catch (e) {
      setErro((e as Error).message);
      setEnviando(false);
    }
  }

  return (
    <div style={{ minHeight: '100vh', background: '#000', color: '#fff' }}>
      <style>{ESTILO_GLOBAL}</style>
      <Cabecalho />
      <main style={{ maxWidth: 500, margin: '0 auto', padding: '24px 16px 64px' }}>
        <h1 style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>Pedido Inner</h1>
        {erroCarga ? <p style={{ color: '#ff8a80' }}>{erroCarga}</p> : !pacotes ? <p style={{ color: 'rgba(255,255,255,.6)' }}>Carregando…</p> : passo === 1 ? (
          <>
            <p style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '0 auto 20px', width: 'fit-content', maxWidth: '100%', fontSize: 11, fontWeight: 500, padding: '7px 12px', borderRadius: 999, border: '1px solid #fff', background: 'rgba(255,255,255,.1)' }}>
              <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden><circle cx="12" cy="12" r="11" fill={COR} /><path d="m7 12.5 3 3 7-7" stroke="#fff" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
              Lembrando que todas as quantidades vêm com 10% de curtidas e 1% de compartilhamentos
            </p>
            <div style={cartao}>
              <h2 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 8px' }}>Selecione suas visualizações.</h2>
              <p style={{ color: 'rgba(255,255,255,.75)', margin: 0, fontSize: 15 }}>Visualizações no seu Reels, com curtidas e compartilhamentos inclusos.</p>

              <ul style={{ display: 'flex', gap: 4, listStyle: 'none', padding: 0, margin: '28px 0 0' }}>
                {BOTOES.map((v, k) => {
                  const ativo = k < BOTOES.length - 1 ? q >= v && q < BOTOES[k + 1] : q >= v;
                  return (
                    <li key={v} style={{ flex: 1, position: 'relative' }}>
                      <button type="button" onClick={() => escolher(v)} style={{ width: '100%', borderRadius: 999, border: 0, padding: '7px 0', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', background: ativo ? '#fff' : '#000', color: ativo ? '#000' : '#fff' }}>
                        {(v === 100000 || v === 1000000) && <span style={{ position: 'absolute', right: 0, top: 0, transform: 'translate(20%,-40%)', background: COR, color: '#fff', fontSize: 8, padding: '3px 7px', borderRadius: 999, zIndex: 1 }}>Popular</span>}
                        {curto(v)}
                      </button>
                    </li>
                  );
                })}
              </ul>

              <div style={{ position: 'relative', marginTop: 52 }}>
                {dica && <div style={{ position: 'absolute', top: -34, left: `calc(${pct}% + ${(0.5 - pct / 100) * 22}px)`, transform: 'translateX(-50%)', background: '#191919', border: '1px solid rgba(255,255,255,.5)', color: 'rgba(255,255,255,.7)', padding: '2px 7px', borderRadius: 10, fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap' }}>{numero(q)}</div>}
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, position: 'absolute', top: -20, width: '100%' }}>
                  <span>{curto(Number(pacotes[0].quantidade))}</span><span>{curto(Number(pacotes[pacotes.length - 1].quantidade))}</span>
                </div>
                <input className="vlz-range" type="range" min={0} max={pacotes.length - 1} step={1} value={idx} aria-label="Quantidade de visualizações"
                  onChange={(e) => {
                    setIdx(Number(e.target.value)); setDica(true);
                    if (timer.current) clearTimeout(timer.current);
                    timer.current = setTimeout(() => setDica(false), 3000);
                  }}
                  style={{ background: `linear-gradient(to right, ${COR} 0%, ${COR} ${pct}%, rgba(255,255,255,.1) ${pct}%, rgba(255,255,255,.1) 100%)` }} />
                <p style={{ margin: '18px 0 0', fontSize: 14, lineHeight: 1.5 }}>
                  Você receberá <b style={{ color: COR }}>{numero(q)} visualizações</b>
                  <span style={{ color: 'rgba(255,255,255,.7)' }}> + {numero(curtidasDe(q))} curtidas + {numero(compartilhamentosDe(q))} compartilhamentos</span>
                </p>
              </div>

              <h2 style={{ fontSize: 18, fontWeight: 700, margin: '32px 0 12px' }}>Plataforma:</h2>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '12px 14px', borderRadius: 10, border: `1px solid ${COR}`, background: 'rgba(240,82,9,.08)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontWeight: 600 }}>
                  <span aria-hidden style={{ width: 40, height: 40, borderRadius: 10, display: 'grid', placeItems: 'center', background: 'linear-gradient(45deg,#feda75,#d62976,#962fbf,#4f5bd5)' }}>
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r="1" fill="#fff" /></svg>
                  </span>
                  Instagram (Reels)
                </div>
                <span aria-hidden style={{ width: 20, height: 20, borderRadius: '50%', border: `6px solid ${COR}`, boxSizing: 'border-box' }} />
              </div>

              <div style={{ marginTop: 24, display: 'flex', gap: 8, alignItems: 'stretch' }}>
                <input ref={linkRef} value={link} onChange={(e) => { setLink(e.target.value); setFaltando((f) => ({ ...f, link: false })); }}
                  placeholder="Cole o link do seu Reels" inputMode="url" autoComplete="off"
                  style={{ ...entrada, borderColor: faltando.link ? '#ff5252' : 'rgba(255,255,255,.2)' }} />
                <button type="button" onClick={colar} style={{ flex: '0 0 auto', borderRadius: 10, border: '1px solid rgba(255,255,255,.2)', background: '#141414', color: '#fff', padding: '0 14px', fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>Colar link</button>
              </div>
              <p style={{ fontSize: 12, color: 'rgba(255,255,255,.5)', margin: '8px 0 0' }}>No Instagram, abra o Reels, toque em compartilhar e em Copiar link. Nunca pedimos senha.</p>

              <div style={{ marginTop: 28, padding: 16, borderRadius: 10, background: '#000', border: '1px solid rgba(255,255,255,.12)' }}>
                <p style={{ display: 'flex', justifyContent: 'space-between', margin: 0, fontWeight: 600 }}><span>Orçamento do investimento</span><span style={{ fontSize: 20 }}>{reais(pac!.preco)}</span></p>
                <p style={{ display: 'flex', justifyContent: 'space-between', margin: '6px 0 16px', fontSize: 13, color: 'rgba(255,255,255,.6)' }}><span>Visualizações</span><span>{numero(q)}</span></p>
                {erro && <p style={{ color: '#ff8a80', fontSize: 14, margin: '0 0 12px' }}>{erro}</p>}
                <BotaoPrincipal onClick={avancar}>Avançar</BotaoPrincipal>
              </div>
            </div>
          </>
        ) : (
          <>
            <button type="button" onClick={() => { setPasso(1); setErro(''); }} style={{ background: 'none', border: 0, color: '#fff', display: 'flex', alignItems: 'center', gap: 8, fontSize: 15, cursor: 'pointer', padding: 0, fontFamily: 'inherit' }}>
              <span aria-hidden>←</span> Voltar
            </button>
            <p style={{ textAlign: 'center', fontSize: 13, color: 'rgba(255,255,255,.6)', margin: '12px 0 20px' }}>Atendimento no WhatsApp</p>

            <div style={cartao}>
              <h2 style={{ fontSize: 20, fontWeight: 700, margin: '0 0 16px' }}>Resumo do pedido:</h2>
              {[['Visualizações', numero(q)], ['Curtidas', numero(curtidasDe(q))], ['Compartilhamentos', numero(compartilhamentosDe(q))], ['Plataforma', 'Instagram (Reels)']].map(([a, b]) => (
                <p key={a} style={{ display: 'flex', justifyContent: 'space-between', margin: '0 0 8px', fontSize: 15 }}><span style={{ color: 'rgba(255,255,255,.65)' }}>{a}:</span><span style={{ fontWeight: 600 }}>{b}</span></p>
              ))}
              <p style={{ display: 'flex', justifyContent: 'space-between', gap: 12, margin: '0 0 8px', fontSize: 15 }}>
                <span style={{ color: 'rgba(255,255,255,.65)', flex: '0 0 auto' }}>Link:</span>
                <span style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{link}</span>
              </p>
              <p style={{ display: 'flex', justifyContent: 'space-between', margin: '16px 0 0', paddingTop: 14, borderTop: '1px solid rgba(255,255,255,.12)', fontSize: 18, fontWeight: 800 }}><span>Total</span><span>{reais(pac!.preco)}</span></p>
            </div>

            <div style={{ ...cartao, marginTop: 16 }}>
              <h2 style={{ fontSize: 18, fontWeight: 700, margin: '0 0 6px' }}>Seus dados</h2>
              <p style={{ margin: '0 0 14px', fontSize: 13, color: 'rgba(255,255,255,.6)' }}>Usamos o WhatsApp só para avisar sobre o seu pedido.</p>
              <input value={whats} onChange={(e) => { setWhats(e.target.value); setFaltando({}); }} placeholder="WhatsApp com DDD" inputMode="tel" autoComplete="tel"
                style={{ ...entrada, borderColor: faltando.whats ? '#ff5252' : 'rgba(255,255,255,.2)' }} />
              <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="E-mail (opcional)" inputMode="email" autoComplete="email" style={{ ...entrada, marginTop: 10 }} />
            </div>

            <div style={{ marginTop: 20 }}>
              {erro && <p style={{ color: '#ff8a80', fontSize: 14, margin: '0 0 12px' }}>{erro}</p>}
              <BotaoPrincipal onClick={pagar} disabled={enviando}>
                {enviando ? 'Gerando o Pix…' : 'Turbinar agora'}
                {!enviando && <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" aria-hidden><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>}
              </BotaoPrincipal>
              <p style={{ textAlign: 'center', fontSize: 13, color: 'rgba(255,255,255,.55)', margin: '12px 0 0' }}>Pagamento por Pix, confirmado na hora.</p>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
