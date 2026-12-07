'use client';

// Peças comuns do checkout e do acompanhamento da /viralize. Usa a mesma função "loja" do site.
export const LOJA_API =
  (process.env.NEXT_PUBLIC_PAINEL_URL || 'https://cpekajyfxpnwbwooklgd.supabase.co/functions/v1/painel').replace(/\/painel\/?$/, '/loja');
export const COR = '#F05209';
export const AZUL = '#F05209';

export async function api<T>(corpo: Record<string, unknown>): Promise<T> {
  const r = await fetch(LOJA_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.erro ?? 'Não foi possível concluir. Tente de novo.');
  return j as T;
}
export function px(...args: unknown[]) {
  try { (window as unknown as { fbq?: (...a: unknown[]) => void }).fbq?.(...args); } catch { /* pixel bloqueado */ }
}
export function cookie(nome: string) {
  try { return document.cookie.split('; ').find((c) => c.startsWith(nome + '='))?.split('=')[1] ?? ''; } catch { return ''; }
}
export const reais = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const numero = (v: number) => v.toLocaleString('pt-BR');
export const curto = (v: number) => (v >= 1e6 ? `${(v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}M` : v >= 1e3 ? `${Math.round(v / 1e3)}K` : String(v));
// Cada pedido leva 10% de curtidas e 1% de compartilhamentos (mínimo de 100)
export const curtidasDe = (v: number) => Math.round(v * 0.1);
export const compartilhamentosDe = (v: number) => Math.max(100, Math.round(v * 0.01));

export type Pacote = { id: number; rede: string; categoria: string; quantidade: number | null; preco: number; badge: string | null; alvo: string };
export type Pedido = {
  codigo: string; rede: string; descricao: string; valor: number; status: string; link: string;
  criado_em: string; pago_em: string | null; concluido_em: string | null; pagamento: string;
  pix_copia_cola: string | null; pix_qr_base64: string | null; pendencia?: string | null; conferencia?: string | null; aviso?: string | null;
};

export function Cabecalho() {
  return (
    <header style={{ borderBottom: '1px solid rgba(255,255,255,.08)', background: 'rgba(0,0,0,.6)', backdropFilter: 'blur(8px)', position: 'sticky', top: 0, zIndex: 20 }}>
      <div style={{ maxWidth: 976, margin: '0 auto', padding: '14px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <a href="/viralize" aria-label="Inner">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/viralize/logo.png" alt="Inner Soluções Digitais" width={130} height={28} style={{ width: 130, height: 'auto', display: 'block' }} />
        </a>
        <nav style={{ display: 'flex', gap: 18, fontSize: 14 }}>
          <a href="/viralize/turbinar" style={{ color: '#fff', textDecoration: 'none' }}>Fazer pedido</a>
          <a href="/viralize/pedidos" style={{ color: 'rgba(255,255,255,.7)', textDecoration: 'none' }}>Meus pedidos</a>
        </nav>
      </div>
    </header>
  );
}

export const cartao: React.CSSProperties = {
  background: '#0D0D0D', border: '1px solid rgba(255,255,255,.15)', borderRadius: 10, padding: '28px 20px',
};
export const entrada: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', background: '#000', border: '1px solid rgba(255,255,255,.2)', borderRadius: 10,
  color: '#fff', padding: '14px 16px', fontSize: 16, outline: 'none',
};
export function BotaoPrincipal({ children, onClick, disabled, type = 'button' }: { children: React.ReactNode; onClick?: () => void; disabled?: boolean; type?: 'button' | 'submit' }) {
  return (
    <div className="vlz-glow" style={{ width: '100%', boxSizing: 'border-box', padding: 1, borderRadius: 999, background: 'linear-gradient(to bottom, #fff, #464646)', opacity: disabled ? 0.6 : 1 }}>
      <button type={type} onClick={onClick} disabled={disabled} style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, width: '100%', padding: '18px 16px', lineHeight: 1, fontSize: 18,
        borderRadius: 999, fontWeight: 900, color: '#fff', border: 0, cursor: disabled ? 'wait' : 'pointer', fontFamily: 'inherit',
        background: 'linear-gradient(to right, #46464620, #ffffff20, #46464620), #141414',
      }}>{children}</button>
    </div>
  );
}
export const ESTILO_GLOBAL = `
  @keyframes vlzGlow { 0%,100% { box-shadow: 0 0 10px 2px #ffffff26, 0 0 25px 5px #ffffff14; } 50% { box-shadow: 0 0 15px 4px #ffffff40, 0 0 40px 10px #ffffff1f; } }
  .vlz-glow { animation: vlzGlow 3s ease-in-out infinite; }
  .vlz-range { -webkit-appearance: none; appearance: none; width: 100%; height: 8px; border-radius: 8px; outline: none; cursor: pointer; }
  .vlz-range::-webkit-slider-thumb { -webkit-appearance: none; width: 22px; height: 22px; border-radius: 50%; background: #fff; border: 3px solid ${COR}; cursor: pointer; }
  .vlz-range::-moz-range-thumb { width: 18px; height: 18px; border-radius: 50%; background: #fff; border: 3px solid ${COR}; cursor: pointer; }
  input::placeholder { color: rgba(255,255,255,.35); }
`;
