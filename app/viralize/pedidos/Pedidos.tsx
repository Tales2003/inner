'use client';

import { useCallback, useEffect, useState } from 'react';
import { api, px, reais, COR, cartao, entrada, BotaoPrincipal, Cabecalho, ESTILO_GLOBAL, type Pedido } from '../comum';

// Acompanhamento dos pedidos da /viralize (e de qualquer pedido da Inner): Pix, status e busca por código ou WhatsApp
const ETAPAS = [
  { id: 'aguardando_pagamento', nome: 'Pagamento' },
  { id: 'pago', nome: 'Pagamento confirmado' },
  { id: 'em_andamento', nome: 'Em andamento' },
  { id: 'concluido', nome: 'Concluído' },
];
const NOME_STATUS: Record<string, string> = {
  aguardando_pagamento: 'Aguardando pagamento', pago: 'Pagamento confirmado', em_andamento: 'Em andamento', concluido: 'Concluído', cancelado: 'Cancelado',
};
const quando = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', ' às') : '');

function Detalhe({ codigo }: { codigo: string }) {
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [chave, setChave] = useState<string | null>(null);
  const [erro, setErro] = useState('');
  const [copiado, setCopiado] = useState(false);
  const carregar = useCallback(async () => {
    try {
      const r = await api<{ pedido: Pedido; pix_chave: string | null }>({ acao: 'pedido_status', codigo });
      setPedido({ ...r.pedido, valor: Number(r.pedido.valor) }); setChave(r.pix_chave); setErro('');
    } catch (e) { setErro((e as Error).message); }
  }, [codigo]);
  useEffect(() => { carregar(); }, [carregar]);
  const st = pedido?.status;
  useEffect(() => {
    if (st !== 'aguardando_pagamento' && st !== 'pago' && st !== 'em_andamento') return;
    const t = setInterval(() => { if (!document.hidden) carregar(); }, st === 'aguardando_pagamento' ? 6000 : 15000);
    return () => clearInterval(t);
  }, [st, carregar]);
  // Compra para o pixel: uma vez por pedido (mesmo event_id do servidor)
  useEffect(() => {
    if (!pedido || pedido.pagamento === 'teste' || !['pago', 'em_andamento', 'concluido'].includes(pedido.status)) return;
    if (pedido.pago_em && Date.now() - new Date(pedido.pago_em).getTime() > 48 * 3600_000) return;
    const k = `inner_px_${pedido.codigo}`;
    try { if (localStorage.getItem(k)) return; localStorage.setItem(k, '1'); } catch { /* sem storage */ }
    px('track', 'Purchase', { value: pedido.valor, currency: 'BRL', content_type: 'product', content_name: pedido.descricao, content_category: 'viralize', order_id: pedido.codigo }, { eventID: `compra_${pedido.codigo}` });
  }, [pedido]);

  async function copiar(t: string) {
    try { await navigator.clipboard.writeText(t); } catch { /* ignora */ }
    setCopiado(true); setTimeout(() => setCopiado(false), 2000);
  }

  if (erro && !pedido) return <div style={cartao}><p style={{ margin: 0 }}>{erro}</p><p style={{ margin: '12px 0 0' }}><a href="/viralize/pedidos" style={{ color: COR }}>Buscar meus pedidos</a></p></div>;
  if (!pedido) return <p style={{ color: 'rgba(255,255,255,.6)' }}>Carregando pedido…</p>;
  const etapaAtual = Math.max(0, ETAPAS.findIndex((e) => e.id === pedido.status));
  const cancelado = pedido.status === 'cancelado';
  return (
    <>
      <div style={cartao}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 }}>
          <h2 style={{ margin: 0, fontSize: 20 }}>Pedido {pedido.codigo}</h2>
          <b style={{ color: cancelado ? '#ff8a80' : pedido.status === 'concluido' ? '#6AEC91' : COR, fontSize: 14 }}>{NOME_STATUS[pedido.status] ?? pedido.status}</b>
        </div>
        <p style={{ margin: '10px 0 0', color: 'rgba(255,255,255,.8)', fontSize: 15 }}>{pedido.descricao}</p>
        <p style={{ margin: '6px 0 0', fontSize: 13, color: 'rgba(255,255,255,.55)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Para: {pedido.link}</p>
        <p style={{ margin: '6px 0 0', fontSize: 13, color: 'rgba(255,255,255,.55)' }}>Feito em {quando(pedido.criado_em)} · {reais(pedido.valor)}</p>

        {!cancelado && (
          <ol style={{ listStyle: 'none', padding: 0, margin: '22px 0 0', display: 'grid', gap: 10 }}>
            {ETAPAS.map((e, k) => {
              const feito = k < etapaAtual || pedido.status === 'concluido';
              const agora = k === etapaAtual && pedido.status !== 'concluido';
              return (
                <li key={e.id} style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 14, color: feito || agora ? '#fff' : 'rgba(255,255,255,.4)' }}>
                  <span aria-hidden style={{ width: 22, height: 22, borderRadius: '50%', display: 'grid', placeItems: 'center', fontSize: 12, fontWeight: 800, background: feito ? COR : 'transparent', border: `2px solid ${feito || agora ? COR : 'rgba(255,255,255,.25)'}` }}>{feito ? '✓' : k + 1}</span>
                  {e.nome}{agora && pedido.status !== 'aguardando_pagamento' && <small style={{ color: 'rgba(255,255,255,.5)' }}> · agora</small>}
                </li>
              );
            })}
          </ol>
        )}
        {pedido.pendencia && (
          <p style={{ margin: '18px 0 0', padding: 12, borderRadius: 10, background: 'rgba(240,82,9,.12)', border: `1px solid ${COR}`, fontSize: 14 }}>
            {pedido.pendencia} <a href={`https://loja.innersocial.com.br/?pedido=${pedido.codigo}`} style={{ color: '#fff', fontWeight: 700 }}>Corrigir o link</a>
          </p>
        )}
        {pedido.aviso && <p style={{ margin: '18px 0 0', fontSize: 14, color: 'rgba(255,255,255,.75)' }}>{pedido.aviso}</p>}
      </div>

      {pedido.status === 'aguardando_pagamento' && (
        <div style={{ ...cartao, marginTop: 16, textAlign: 'center' }}>
          <h2 style={{ margin: '0 0 6px', fontSize: 20 }}>Pague com Pix</h2>
          <p style={{ margin: '0 0 18px', fontSize: 14, color: 'rgba(255,255,255,.65)' }}>Assim que o pagamento cair, o seu pedido começa sozinho. Esta página atualiza automaticamente.</p>
          {pedido.pix_qr_base64 && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`data:image/png;base64,${pedido.pix_qr_base64}`} alt="QR Code do Pix" width={220} height={220} style={{ width: 220, height: 220, background: '#fff', borderRadius: 12, padding: 8 }} />
          )}
          {pedido.pix_copia_cola ? (
            <>
              <p style={{ margin: '16px 0 8px', fontSize: 13, color: 'rgba(255,255,255,.6)' }}>Ou copie o código Pix (copia e cola):</p>
              <input readOnly value={pedido.pix_copia_cola} onFocus={(e) => e.currentTarget.select()} style={{ ...entrada, fontSize: 12, textAlign: 'center' }} />
              <div style={{ marginTop: 14 }}><BotaoPrincipal onClick={() => copiar(pedido.pix_copia_cola!)}>{copiado ? 'Código copiado!' : 'Copiar código Pix'}</BotaoPrincipal></div>
            </>
          ) : chave ? (
            <>
              <p style={{ margin: '0 0 8px', fontSize: 14 }}>Faça um Pix de <b>{reais(pedido.valor)}</b> para a chave:</p>
              <input readOnly value={chave} style={{ ...entrada, textAlign: 'center' }} />
              <div style={{ marginTop: 14 }}><BotaoPrincipal onClick={() => copiar(chave)}>{copiado ? 'Chave copiada!' : 'Copiar chave Pix'}</BotaoPrincipal></div>
              <p style={{ margin: '12px 0 0', fontSize: 13, color: 'rgba(255,255,255,.6)' }}>Depois, mande o comprovante no nosso WhatsApp com o código {pedido.codigo}.</p>
            </>
          ) : null}
        </div>
      )}
      {(pedido.status === 'pago' || pedido.status === 'em_andamento') && !pedido.pendencia && (
        <p style={{ marginTop: 16, textAlign: 'center', fontSize: 14, color: 'rgba(255,255,255,.7)' }}>Tudo certo! O seu pedido já está sendo processado. Você pode fechar esta página e voltar quando quiser.</p>
      )}
    </>
  );
}

function Busca() {
  const [termo, setTermo] = useState('');
  const [lista, setLista] = useState<Pedido[] | null>(null);
  const [erro, setErro] = useState('');
  const [buscando, setBuscando] = useState(false);
  const buscar = useCallback(async (t: string) => {
    if (!t.trim()) return;
    setBuscando(true); setErro('');
    try { const r = await api<{ pedidos: Pedido[] }>({ acao: 'pedidos_buscar', termo: t.trim() }); setLista(r.pedidos); }
    catch (e) { setErro((e as Error).message); setLista(null); }
    finally { setBuscando(false); }
  }, []);
  useEffect(() => {
    try { const w = localStorage.getItem('inner_ultimo_whats') ?? ''; if (w) { setTermo(w); buscar(w); } } catch { /* sem storage */ }
  }, [buscar]);
  return (
    <>
      <div style={cartao}>
        <h2 style={{ margin: '0 0 6px', fontSize: 22 }}>Meus pedidos</h2>
        <p style={{ margin: '0 0 16px', fontSize: 14, color: 'rgba(255,255,255,.65)' }}>Digite o código do pedido (ex.: IN7K2M9Q) ou o WhatsApp usado na compra.</p>
        <form onSubmit={(e) => { e.preventDefault(); buscar(termo); }}>
          <input value={termo} onChange={(e) => setTermo(e.target.value)} placeholder="Código ou WhatsApp" style={entrada} />
          <div style={{ marginTop: 14 }}><BotaoPrincipal type="submit" disabled={buscando}>{buscando ? 'Buscando…' : 'Buscar'}</BotaoPrincipal></div>
        </form>
        {erro && <p style={{ color: '#ff8a80', fontSize: 14, margin: '14px 0 0' }}>{erro}</p>}
      </div>
      {lista && (
        <ul style={{ listStyle: 'none', padding: 0, margin: '16px 0 0', display: 'grid', gap: 10 }}>
          {!lista.length && <li style={{ color: 'rgba(255,255,255,.6)', textAlign: 'center' }}>Nenhum pedido encontrado.</li>}
          {lista.map((p) => (
            <li key={p.codigo}>
              <a href={`/viralize/pedidos?codigo=${p.codigo}`} style={{ display: 'block', textDecoration: 'none', color: '#fff', ...cartao, padding: '16px 18px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                  <b>{p.codigo}</b>
                  <span style={{ fontSize: 13, color: p.status === 'concluido' ? '#6AEC91' : p.status === 'cancelado' ? '#ff8a80' : COR }}>{NOME_STATUS[p.status] ?? p.status}</span>
                </div>
                <p style={{ margin: '6px 0 0', fontSize: 14, color: 'rgba(255,255,255,.75)' }}>{p.descricao}</p>
                <p style={{ margin: '4px 0 0', fontSize: 12, color: 'rgba(255,255,255,.5)' }}>{quando(p.criado_em)} · {reais(Number(p.valor))}</p>
              </a>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function Pedidos() {
  const [codigo, setCodigo] = useState<string | null | undefined>(undefined);
  useEffect(() => { setCodigo(new URLSearchParams(window.location.search).get('codigo')); }, []);
  return (
    <div style={{ minHeight: '100vh', background: '#000', color: '#fff' }}>
      <style>{ESTILO_GLOBAL}</style>
      <Cabecalho />
      <main style={{ maxWidth: 500, margin: '0 auto', padding: '24px 16px 64px' }}>
        {codigo === undefined ? null : codigo ? (
          <>
            <Detalhe codigo={codigo.toUpperCase()} />
            <p style={{ textAlign: 'center', marginTop: 24 }}><a href="/viralize/pedidos" style={{ color: 'rgba(255,255,255,.6)', fontSize: 14 }}>Ver todos os meus pedidos</a></p>
          </>
        ) : <Busca />}
      </main>
    </div>
  );
}
