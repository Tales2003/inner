'use client';

import React, { Fragment, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

/*
  Painel de atendimento: conversas ao vivo, pipeline de vendas e prompt do agente de IA
  Rota: app/painel/page.tsx  =>  https://statuscontingencia.com/painel

  Lê a função "painel" do Supabase (projeto ia-barbearia), protegida por senha.
  A senha fica na tabela config, chave painel_senha.
*/

const API =
  process.env.NEXT_PUBLIC_PAINEL_URL || 'https://cpekajyfxpnwbwooklgd.supabase.co/functions/v1/painel';
const TZ = 'America/Sao_Paulo';
const CHAVE_SENHA = 'painel_barbearia_senha';

/* ===== Pipeline ===== */

const ETAPAS = [
  { id: 'entrada', nome: 'Entrada', curto: 'Entrada', cor: '#9b8fb8' },
  { id: 'potencial', nome: 'Potencial cliente', curto: 'Potencial', cor: '#d6249f' },
  { id: 'aguardando_pagamento', nome: 'Aguardando pagamento', curto: 'Aguard. pagto', cor: '#ff6a3d' },
  { id: 'cliente', nome: 'Cliente', curto: 'Cliente', cor: '#16a34a' },
  { id: 'recorrente', nome: 'Cliente recorrente', curto: 'Recorrente', cor: '#7b2ff7' },
] as const;
type EtapaId = (typeof ETAPAS)[number]['id'];
const etapaInfo = (id: string) => ETAPAS.find((e) => e.id === id) ?? ETAPAS[0];

type Aba = 'conversas' | 'pipeline' | 'esteira' | 'contingencia' | 'comercial' | 'insights' | 'aprovar' | 'loja' | 'indicacao' | 'assistente' | 'disparos' | 'financeiro' | 'ads' | 'prompt' | 'adm';

type Conversa = {
  tel: string;
  nome: string | null;
  ultima: string | null;
  ultima_origem: 'cliente' | 'ia' | 'humano' | null;
  ultima_em: string;
  nao_lidas: number;
  ia_pausada: boolean;
  proximo_inicio: string | null;
  proximo_servico: string | null;
  etapa: EtapaId;
  etapa_em: string | null;
  instagram: string | null;
  marcada_nao_lida?: boolean;
  numero_id?: string | null;
  prioridade?: 'aberta' | 'pendente' | null;
  prioridade_motivo?: string | null;
  prioridade_em?: string | null;
  chegou_em?: string | null;
};

type NumeroConta = {
  phone_number_id: string;
  waba_id: string | null;
  display_phone_number: string | null;
  rotulo: string | null;
  ativo?: boolean;
  fora_do_ar?: boolean;
  erro_desde?: string | null;
  erro?: string | null;
};

// Nome curto do número para os selos (rótulo ou final do telefone)
function nomeNumero(n: NumeroConta | undefined | null) {
  if (!n) return '';
  if (n.rotulo) return n.rotulo;
  const d = (n.display_phone_number ?? '').replace(/\D/g, '');
  return d ? `final ${d.slice(-4)}` : n.phone_number_id.slice(-4);
}

type Mensagem = {
  id: number;
  papel: 'user' | 'assistant';
  origem: 'cliente' | 'ia' | 'humano' | null;
  conteudo: string;
  criado_em: string;
  entrega?: string | null;
  entrega_erro?: string | null;
};

type ConfigPrompt = { regras: string; nome_negocio: string; agenda_ativa: boolean; tag_mensagem: string };

type DadosAdm = {
  stats: {
    mes_inicio: string;
    banco_bytes: number;
    tabelas: { nome: string; bytes: number; linhas: number }[] | null;
    entregas: { categoria: string; tipo: string; subtipo: string; cobravel: boolean; qtd: number }[];
    servico_por_numero?: { numero_id: string; rotulo: string | null; telefone: string | null; servico: number; servico_pagas: number; anuncio_gratis: number; templates: number; templates_pagos: number }[];
    enviadas_ia: number;
    enviadas_painel: number;
    falhas_envio: number;
    recebidas: number;
    conversas_mes: number;
    uso_mes: {
      painel_chamadas: number; webhook_chamadas: number; openai_chamadas: number;
      tokens_entrada: number; tokens_cache: number; tokens_saida: number;
      ia_bloqueadas_limite: number; desde: string | null;
    };
  };
  meta: { ok: boolean; erro?: string; moeda?: string | null; pontos?: any[] };
  config: Record<string, string>;
  limites: { banco_bytes: number; funcoes_mes: number; servico_gratis_mes: number };
  modelo: string;
};

/* ===== Níveis de acesso ===== */
// A senha define o papel: dono (tudo), admin (tudo menos acessos e conectar números) e espectador (vê tudo, nada é salvo)
type Papel = 'dono' | 'admin' | 'espectador';
const PapelCtx = createContext<Papel | null>(null);
const usePapel = () => useContext(PapelCtx);
const NOME_PAPEL: Record<Papel, string> = { dono: 'Dono', admin: 'Admin', espectador: 'Espectador' };

/* ===== Utilidades ===== */

function lerSenha() {
  try { return localStorage.getItem(CHAVE_SENHA) ?? ''; } catch { return ''; }
}
function salvarSenha(s: string) {
  try { s ? localStorage.setItem(CHAVE_SENHA, s) : localStorage.removeItem(CHAVE_SENHA); } catch { /* sem storage */ }
}

async function chamar<T>(senha: string, corpo: Record<string, unknown>, url: string = API): Promise<T> {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-painel-senha': senha },
    body: JSON.stringify(corpo),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(j?.erro ?? 'Falha na comunicação') as Error & { status?: number };
    e.status = r.status;
    throw e;
  }
  return j as T;
}

function formatarTel(tel: string) {
  const d = tel.replace(/\D/g, '');
  if (d.startsWith('55') && (d.length === 12 || d.length === 13)) {
    const ddd = d.slice(2, 4);
    const num = d.slice(4);
    return `+55 ${ddd} ${num.slice(0, num.length - 4)} ${num.slice(-4)}`;
  }
  return `+${d}`;
}

function iniciais(nome: string | null, tel: string) {
  if (nome) {
    const p = nome.trim().split(/\s+/);
    return ((p[0]?.[0] ?? '') + (p[1]?.[0] ?? '')).toUpperCase();
  }
  return tel.slice(-2);
}

function diaChave(iso: string) {
  return new Date(iso).toLocaleDateString('en-CA', { timeZone: TZ });
}
function horaCurta(iso: string) {
  return new Date(iso).toLocaleTimeString('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
}
function rotuloDia(iso: string) {
  const d = diaChave(iso);
  if (d === diaChave(new Date().toISOString())) return 'Hoje';
  if (d === diaChave(new Date(Date.now() - 86400000).toISOString())) return 'Ontem';
  return new Date(iso).toLocaleDateString('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' });
}
function horaLista(iso: string) {
  const d = diaChave(iso);
  if (d === diaChave(new Date().toISOString())) return horaCurta(iso);
  if (d === diaChave(new Date(Date.now() - 86400000).toISOString())) return 'Ontem';
  return new Date(iso).toLocaleDateString('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit' });
}
function proximoTexto(c: Conversa) {
  if (!c.proximo_inicio) return null;
  const d = new Date(c.proximo_inicio);
  const dia = d.toLocaleDateString('pt-BR', { timeZone: TZ, weekday: 'short', day: '2-digit', month: '2-digit' });
  const h = d.toLocaleTimeString('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
  return `${c.proximo_servico ?? 'Horário'} ${dia} às ${h}`;
}
const nomeOuTel = (c: Conversa) => c.nome ?? formatarTel(c.tel);
const NOME_MIDIA_PREVIA: Record<string, string> = { image: 'Foto', audio: 'Áudio', video: 'Vídeo', document: 'Documento' };
function previaTexto(t: string | null) {
  return (t ?? '')
    .replace(/^\[midia:(\w+)\|[^\]]*\]\n?/, (_, tipo) => `📎 ${NOME_MIDIA_PREVIA[tipo] ?? 'Arquivo'} `)
    .replace(/^\[Template ([^\]]+)\]\n?/, '📣 ')
    .replace(/\*/g, '');
}
const ehCelular = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 760px)').matches;

/* Negrito do WhatsApp (*texto*) e quebras de linha */
const RE_URL_TEXTO = /((?:https?:\/\/|www\.)[^\s<]+[^\s<.,;:!?)\]'"])/gi;
function TextoWhats({ texto }: { texto: string }) {
  const partes = texto.split(/(\*[^*\n]+\*)/g);
  const links: string[] = [];
  const comLinks = (t: string, base: number) => t.split(RE_URL_TEXTO).map((x, j) => {
    if (j % 2 === 1) {
      links.push(x);
      return <a key={`${base}-${j}`} className="wa-link-texto" href={urlAbrivel(x) ?? undefined} target="_blank" rel="noopener noreferrer">{x}</a>;
    }
    return <span key={`${base}-${j}`}>{x}</span>;
  });
  const corpo = partes.map((p, i) =>
    p.startsWith('*') && p.endsWith('*') && p.length > 2 ? <strong key={i}>{comLinks(p.slice(1, -1), i)}</strong> : <Fragment key={i}>{comLinks(p, i)}</Fragment>
  );
  return (
    <>
      {corpo}
      {links.length > 0 && <span className="wa-links-msg">{links.slice(0, 3).map((l, k) => <BotaoAbrirLink key={k} url={l} compacto />)}</span>}
    </>
  );
}

/* ===== Ícones ===== */

const IconeEnviar = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
    <path fill="currentColor" d="M1.101 21.757 23.8 12.028 1.101 2.3l.011 7.912 13.623 1.816-13.623 1.817-.011 7.912z" />
  </svg>
);
const IconeVoltar = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
    <path fill="currentColor" d="M12 4l1.4 1.4L7.8 11H20v2H7.8l5.6 5.6L12 20l-8-8z" />
  </svg>
);
const IconeBusca = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
    <path fill="currentColor" d="M15.009 13.805h-.636l-.22-.219a5.184 5.184 0 0 0 1.256-3.386 5.207 5.207 0 1 0-5.207 5.208 5.183 5.183 0 0 0 3.385-1.255l.221.22v.635l4.004 3.999 1.194-1.195-3.997-4.007zm-4.808 0a3.605 3.605 0 1 1 0-7.21 3.605 3.605 0 0 1 0 7.21z" />
  </svg>
);
const IconeRobo = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
    <path fill="currentColor" d="M12 2a2 2 0 0 1 2 2c0 .74-.4 1.39-1 1.73V7h1a7 7 0 0 1 7 7h1a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-1v1a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-1H2a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1h1a7 7 0 0 1 7-7h1V5.73A2 2 0 0 1 12 2zM7.5 13a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm9 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z" />
  </svg>
);
const IconeChat = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
    <path fill="currentColor" d="M12 3C6.48 3 2 6.94 2 11.8c0 2.4 1.1 4.58 2.9 6.17L4 22l4.4-2.07c1.1.33 2.3.5 3.6.5 5.52 0 10-3.94 10-8.8S17.52 3 12 3zm-4 9.8a1.3 1.3 0 1 1 0-2.6 1.3 1.3 0 0 1 0 2.6zm4 0a1.3 1.3 0 1 1 0-2.6 1.3 1.3 0 0 1 0 2.6zm4 0a1.3 1.3 0 1 1 0-2.6 1.3 1.3 0 0 1 0 2.6z" />
  </svg>
);
const IconePipeline = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
    <path fill="currentColor" d="M3 4h4v16H3V4zm7 0h4v11h-4V4zm7 0h4v7h-4V4z" />
  </svg>
);
const IconePrompt = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
    <path fill="currentColor" d="M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zm1 2v12h14V6H5zm2 2h10v2H7V8zm0 4h7v2H7v-2z" />
  </svg>
);

const IconeDisparo = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
    <path fill="currentColor" d="M3 10v4a1 1 0 0 0 1 1h2l4 4V5L6 9H4a1 1 0 0 0-1 1zm10.5 2A4.5 4.5 0 0 0 11 8v8a4.47 4.47 0 0 0 2.5-4zM14 3.23v2.06a7 7 0 0 1 0 13.42v2.06A9 9 0 0 0 14 3.23z" />
  </svg>
);

const IconeAssistente = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
    <path fill="currentColor" d="M12 2l1.8 4.6L18.5 8.4l-4.7 1.8L12 15l-1.8-4.8L5.5 8.4l4.7-1.8L12 2zm6.5 10l.9 2.3 2.3.9-2.3.9-.9 2.4-.9-2.4-2.3-.9 2.3-.9.9-2.3zM6 14l1.1 2.9L10 18l-2.9 1.1L6 22l-1.1-2.9L2 18l2.9-1.1L6 14z" />
  </svg>
);

const IconeLoja = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
    <path fill="currentColor" d="M7 7V6a5 5 0 0 1 10 0v1h3l-1.2 13.1A2 2 0 0 1 16.8 22H7.2a2 2 0 0 1-2-1.9L4 7h3zm2 0h6V6a3 3 0 0 0-6 0v1zm-2.8 2 1 11h9.6l1-11H17v2h-2V9H9v2H7V9h-.8z" />
  </svg>
);

const IconeIndicacao = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
    <path fill="currentColor" d="M9 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8zm0 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm0 8c3.3 0 6 1.6 6 4v2H3v-2c0-2.4 2.7-4 6-4zm0 2c-2.2 0-3.7.9-4 2h8c-.3-1.1-1.8-2-4-2zm9-8h2v3h3v2h-3v3h-2v-3h-3v-2h3V8z" />
  </svg>
);

const IconeAprovar = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
    <path fill="currentColor" d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zm0 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16zm4.3 4.3 1.4 1.4-7 7-4.4-4.4 1.4-1.4 3 3 5.6-5.6z" />
  </svg>
);

const IconeMelhorias = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
    <path fill="currentColor" d="M3 5h2v2H3V5zm4 0h14v2H7V5zM3 11h2v2H3v-2zm4 0h14v2H7v-2zm-4 6h2v2H3v-2zm4 0h9v2H7v-2zm10.3 2.7-1.4-1.4.7-.7 1.4 1.4 3.3-3.3.7.7-4 4-.7-.7z" />
  </svg>
);

const IconeComercial = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
    <path fill="currentColor" d="M3 20h18v2H3v-2zm2-2V10h3v8H5zm5 0V5h3v13h-3zm5 0v-6h3v6h-3zm3.3-14.7 1.4 1.4-4.2 4.2-2-2-2.8 2.8-1.4-1.4 4.2-4.2 2 2 2.8-2.8z" />
  </svg>
);

const IconeNaoLida = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
    <path fill="currentColor" d="M20 8.2V18a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h11.1a4.5 4.5 0 0 0-.1 1.8H4.6L11 10.4l3.9-2.8c.4.6.9 1.1 1.5 1.5L11 13 3.8 7.8V18H18V8.9c.7-.1 1.4-.3 2-.7z" />
    <circle cx="19" cy="5" r="3" fill="#25d366" />
  </svg>
);

const IconeAds = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
    <path fill="currentColor" d="M12 2a10 10 0 1 0 10 10h-2a8 8 0 1 1-8-8V2zm0 4a6 6 0 1 0 6 6h-2a4 4 0 1 1-4-4V6zm0 4a2 2 0 1 0 2 2h-2v-2zm7.6-6.6L18 2v2.6l-4.3 4.3 1.4 1.4L19.4 6H22l-1.4-1.4z" />
  </svg>
);

const IconeFin = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
    <path fill="currentColor" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 15.9V19h-2v-1.1c-1.6-.3-2.9-1.3-3-2.9h2c.1.8.9 1.4 2 1.4 1.3 0 1.8-.6 1.8-1.2 0-.8-.5-1.2-2.2-1.6-2-.5-3.3-1.3-3.3-3 0-1.4 1.1-2.4 2.7-2.7V6.8h2v1.1c1.5.3 2.5 1.4 2.6 2.8h-2c-.1-.8-.7-1.3-1.7-1.3-1 0-1.6.5-1.6 1.1 0 .6.5 1 2.1 1.4 2.2.5 3.4 1.4 3.4 3.1 0 1.5-1.1 2.6-2.8 2.9z" />
  </svg>
);

const IconeAdm = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
    <path fill="currentColor" d="M4 19h16v2H4v-2zm1-2V9h3v8H5zm5 0V4h3v13h-3zm5 0v-6h3v6h-3z" />
  </svg>
);

const IconeEsteira = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
    <path fill="currentColor" d="M13.5 2c.6 2.4-.3 4-1.4 5.4-1 1.2-2 2.4-1.6 4.3.2.9.9 1.6 1.8 1.6 1.3 0 2-1.1 1.9-2.6 1.6 1.2 2.4 3 2.1 4.9-.4 2.3-2.4 3.9-4.8 3.9A5 5 0 0 1 6.5 14.5c0-3.3 2.2-5 3.9-6.8 1.4-1.5 2.8-3 3.1-5.7zM3 20h18v2H3v-2z" />
  </svg>
);

const IconeInsights = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
    <path fill="currentColor" d="M12 2a7 7 0 0 1 4 12.7V17a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1v-2.3A7 7 0 0 1 12 2zm0 2a5 5 0 0 0-2.8 9.1l.8.6V16h4v-2.3l.8-.6A5 5 0 0 0 12 4zM9 20h6v2H9v-2z" />
  </svg>
);

const IconeRoi = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
    <path fill="currentColor" d="M3 4h2v14h16v2H3V4zm4 10.6 4-4 3 3 5.3-5.3H17V6.3h5.6v5.6h-2V9.7L14 16.4l-3-3-2.6 2.6L7 14.6z" />
  </svg>
);

const IconeEstrategia = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
    <path fill="currentColor" d="M6 2a3 3 0 0 1 1 5.8V11h4a3 3 0 0 0 3-3v-.2a3 3 0 1 1 2 0V8a5 5 0 0 1-5 5H7v3.2A3 3 0 1 1 5 16.2V7.8A3 3 0 0 1 6 2zm0 2a1 1 0 1 0 0 2 1 1 0 0 0 0-2zm9 0a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM6 18a1 1 0 1 0 0 2 1 1 0 0 0 0-2zm12-4 4 4-4 4-1.4-1.4 1.6-1.6H13v-2h5.2l-1.6-1.6L18 14z" />
  </svg>
);

/* ===== Formatação ===== */

const reais = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: v > 0 && v < 1 ? 4 : 2 });
const dolares = (v: number) => `US$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: v > 0 && v < 1 ? 4 : 2 })}`;
const numero = (v: number) => Math.round(v).toLocaleString('pt-BR');
function tamanho(bytes: number) {
  const fmt = (v: number, casas: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: casas });
  if (bytes >= 1024 * 1024 * 1024) return `${fmt(bytes / 1024 / 1024 / 1024, 2)} GB`;
  if (bytes >= 1024 * 1024) return `${fmt(bytes / 1024 / 1024, 1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
const NOMES_CATEGORIA: Record<string, string> = {
  service: 'Serviço (respostas)', marketing: 'Marketing', marketing_lite: 'Marketing Lite', utility: 'Utilidade',
  authentication: 'Autenticação', authentication_international: 'Autenticação internacional', desconhecida: 'Sem classificação',
};
const nomeCategoria = (c: string) => NOMES_CATEGORIA[c.toLowerCase()] ?? c;

function Barra({ valor, maximo, alerta = 0.8 }: { valor: number; maximo: number; alerta?: number }) {
  const p = maximo > 0 ? Math.min(1, valor / maximo) : 0;
  const cor = p >= 1 ? '#d93025' : p >= alerta ? '#e8730c' : 'var(--wa-verde)';
  return (
    <div className="adm-barra" aria-hidden="true">
      <span style={{ width: `${Math.max(p * 100, valor > 0 ? 1.5 : 0)}%`, background: cor }} />
    </div>
  );
}

/* ===== Aba Adm ===== */

function AbaAdm({ senha, onErro }: { senha: string; onErro: (e: unknown) => void }) {
  const [dados, setDados] = useState<DadosAdm | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [limite, setLimite] = useState('');
  const [limiteDia, setLimiteDia] = useState('');
  const [espera, setEspera] = useState('');
  const [cotacao, setCotacao] = useState('');
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const r = await chamar<DadosAdm>(senha, { acao: 'admin' });
      setDados(r);
      setLimite(r.config.limite_ia_hora ?? '20');
      setLimiteDia(r.config.limite_ia_dia ?? '60');
      setEspera(r.config.espera_ia_segundos ?? '10');
      setCotacao((r.config.cotacao_dolar ?? '5.50').replace('.', ','));
    } catch (e) {
      onErro(e);
    } finally {
      setCarregando(false);
    }
  }, [senha, onErro]);

  useEffect(() => { carregar(); }, [carregar]);

  async function salvar() {
    setMsg(null);
    try {
      await chamar(senha, {
        acao: 'admin_salvar',
        limite_ia_hora: Number(limite),
        limite_ia_dia: Number(limiteDia),
        espera_ia_segundos: Number(espera),
        cotacao_dolar: cotacao,
      });
      setMsg({ tipo: 'ok', texto: 'Salvo. Vale a partir da próxima mensagem.' });
      carregar();
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e);
      else setMsg({ tipo: 'erro', texto: err.message });
    }
  }

  if (!dados) return <div className="wa-prompt"><div className="wa-carregando">Carregando custos…</div></div>;

  const { stats, meta, config, limites } = dados;
  const cot = Number(config.cotacao_dolar ?? '5.5') || 5.5;
  const preco = (k: string, padrao: number) => Number(config[k] ?? padrao) || padrao;

  /* WhatsApp: contagem própria a partir dos status de entrega */
  const ent = stats.entregas ?? [];
  const servicoTotal = ent.filter((e) => e.categoria === 'service').reduce((s, e) => s + e.qtd, 0);
  const servicoPago = ent.filter((e) => e.categoria === 'service' && e.cobravel).reduce((s, e) => s + e.qtd, 0);
  const templates: Record<string, { qtd: number; pagos: number }> = {};
  for (const e of ent) {
    if (e.categoria === 'service') continue;
    const t = (templates[e.categoria] ??= { qtd: 0, pagos: 0 });
    t.qtd += e.qtd;
    if (e.cobravel) t.pagos += e.qtd;
  }
  const precoCategoria = (c: string) =>
    c.startsWith('marketing') ? preco('preco_meta_marketing', 0.3217)
      : c.startsWith('authentication') ? preco('preco_meta_autenticacao', 0.035)
      : c === 'utility' ? preco('preco_meta_utilidade', 0.035)
      : preco('preco_meta_servico', 0.035);
  const custoServicoEstimado = servicoPago * preco('preco_meta_servico', 0.035);
  const custoTemplatesEstimado = Object.entries(templates).reduce((s, [c, t]) => s + t.pagos * precoCategoria(c), 0);

  /* WhatsApp: valor oficial da Meta, quando disponível */
  let metaPorCategoria: Record<string, { volume: number; custo: number }> | null = null;
  let custoMetaOficial: number | null = null;
  if (meta.ok && meta.pontos) {
    metaPorCategoria = {};
    let total = 0;
    for (const p of meta.pontos) {
      const cat = String(p.pricing_category ?? 'desconhecida').toLowerCase();
      const c = (metaPorCategoria[cat] ??= { volume: 0, custo: 0 });
      c.volume += Number(p.volume ?? 0);
      c.custo += Number(p.cost ?? 0);
      total += Number(p.cost ?? 0);
    }
    const emReais = (meta.moeda ?? 'USD').toUpperCase() === 'BRL';
    custoMetaOficial = emReais ? total : total * cot;
    if (!emReais) for (const k of Object.keys(metaPorCategoria)) metaPorCategoria[k].custo *= cot;
  }
  const custoWhats = custoMetaOficial ?? custoServicoEstimado + custoTemplatesEstimado;

  /* OpenAI */
  const u = stats.uso_mes;
  const semCache = Math.max(0, u.tokens_entrada - u.tokens_cache);
  const custoIAusd =
    (semCache * preco('preco_openai_entrada_usd', 0.25) + u.tokens_cache * preco('preco_openai_cache_usd', 0.025) +
      u.tokens_saida * preco('preco_openai_saida_usd', 2)) / 1e6;
  const custoIA = custoIAusd * cot;
  const respostasIA = stats.enviadas_ia;
  const custoPorResposta = respostasIA > 0 ? custoIA / respostasIA : 0;

  /* Supabase */
  const chamadas = u.painel_chamadas + u.webhook_chamadas;
  const hoje = new Date();
  const desde = u.desde ? new Date(`${u.desde}T12:00:00-03:00`) : hoje;
  const diasMedidos = Math.max(1, Math.round((hoje.getTime() - desde.getTime()) / 86400000) + 1);
  const diasNoMes = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0).getDate();
  const projecaoChamadas = (chamadas / diasMedidos) * diasNoMes;

  const total = custoWhats + custoIA;
  const mesNome = new Date(stats.mes_inicio).toLocaleDateString('pt-BR', { timeZone: TZ, month: 'long', year: 'numeric' });
  const desdeTexto = u.desde ? new Date(`${u.desde}T12:00:00-03:00`).toLocaleDateString('pt-BR', { timeZone: TZ }) : null;

  return (
    <div className="wa-prompt">
      <div className="adm">
        <div className="adm-topo">
          <div>
            <h2>Custos de {mesNome}</h2>
            <p>Valores do mês atual. Dólar convertido a {reais(cot)}.</p>
          </div>
          <button className="wa-botao-sec" onClick={carregar} disabled={carregando}>{carregando ? 'Atualizando…' : 'Atualizar'}</button>
        </div>

        {/* Resumo */}
        <div className="adm-resumo">
          <div className="adm-card destaque">
            <span>Total estimado no mês</span>
            <strong>{reais(total)}</strong>
            <small>WhatsApp + IA. Supabase, Vercel e Google estão no plano grátis.</small>
          </div>
          <div className="adm-card">
            <span>WhatsApp (Meta)</span>
            <strong>{reais(custoWhats)}</strong>
            <small>{custoMetaOficial !== null ? 'Valor informado pela Meta' : 'Estimativa pela contagem própria'}</small>
          </div>
          <div className="adm-card">
            <span>IA (OpenAI)</span>
            <strong>{reais(custoIA)}</strong>
            <small>{respostasIA > 0 ? `${reais(custoPorResposta)} por resposta` : 'Sem respostas medidas ainda'}</small>
          </div>
          <div className="adm-card">
            <span>Conversas no mês</span>
            <strong>{numero(stats.conversas_mes)}</strong>
            <small>{numero(stats.recebidas)} mensagens recebidas</small>
          </div>
        </div>

        {/* Mensagens de serviço */}
        <section className="adm-bloco">
          <h3>Mensagens de serviço (respostas dentro de 24h)</h3>
          <p className="adm-nota-franquia">Cada número tem {numero(limites.servico_gratis_mes)} mensagens de serviço grátis por mês. Respostas a leads de anúncio não gastam a franquia.</p>
          {(stats.servico_por_numero?.length ? stats.servico_por_numero : [{ numero_id: '', rotulo: 'Todos os números', telefone: null, servico: servicoTotal, servico_pagas: servicoPago, anuncio_gratis: 0, templates: 0, templates_pagos: 0 }]).map((n) => (
            <div key={n.numero_id} className="adm-franquia">
              <div className="adm-linha-barra">
                <div>
                  <b className="adm-franquia-nome">{n.rotulo ?? n.telefone}</b>{' '}
                  <strong>{numero(n.servico)}</strong> de {numero(limites.servico_gratis_mes)} grátis
                </div>
                <span>{n.servico >= limites.servico_gratis_mes ? `Franquia esgotada${n.servico_pagas ? `, ${numero(n.servico_pagas)} pagas (${reais(n.servico_pagas * preco('preco_meta_servico', 0.035))})` : ''}` : `${numero(limites.servico_gratis_mes - n.servico)} restantes`}</span>
              </div>
              <Barra valor={n.servico} maximo={limites.servico_gratis_mes} />
              {n.numero_id && <small className="adm-franquia-extra">{numero(n.anuncio_gratis)} grátis por anúncio (fora da franquia){n.templates ? ` · ${numero(n.templates)} templates, ${numero(n.templates_pagos)} pagos` : ''}</small>}
            </div>
          ))}
          <div className="adm-grade">
            <div><span>Pagas</span><b>{numero(servicoPago)}</b></div>
            <div><span>Custo das pagas</span><b>{reais(custoServicoEstimado)}</b></div>
            <div><span>Enviadas pela IA</span><b>{numero(stats.enviadas_ia)}</b></div>
            <div><span>Enviadas pelo painel</span><b>{numero(stats.enviadas_painel)}</b></div>
            <div><span>Falhas de envio</span><b>{numero(stats.falhas_envio)}</b></div>
            <div><span>Preço depois da franquia</span><b>{reais(preco('preco_meta_servico', 0.035))}</b></div>
          </div>
        </section>

        {/* Templates */}
        <section className="adm-bloco">
          <h3>Templates de disparo</h3>
          {Object.keys(templates).length === 0 && !metaPorCategoria ? (
            <p className="adm-vazio">Nenhum template enviado neste mês.</p>
          ) : (
            <table className="adm-tabela">
              <thead><tr><th>Categoria</th><th>Enviados</th><th>Cobrados</th><th>Preço un.</th><th>Custo</th></tr></thead>
              <tbody>
                {Object.entries(templates).map(([c, t]) => (
                  <tr key={c}>
                    <td>{nomeCategoria(c)}</td>
                    <td>{numero(t.qtd)}</td>
                    <td>{numero(t.pagos)}</td>
                    <td>{reais(precoCategoria(c))}</td>
                    <td>{reais(t.pagos * precoCategoria(c))}</td>
                  </tr>
                ))}
                {Object.keys(templates).length === 0 && (
                  <tr><td colSpan={5} className="adm-vazio">Nenhum template entregue por este sistema neste mês.</td></tr>
                )}
              </tbody>
            </table>
          )}
          <p className="adm-nota">Marketing custa cerca de 9 vezes uma resposta de serviço. Contagem feita pelos avisos de entrega da Meta.</p>
        </section>

        {/* Meta oficial */}
        <section className="adm-bloco">
          <h3>Conferência com a Meta</h3>
          {metaPorCategoria ? (
            <table className="adm-tabela">
              <thead><tr><th>Categoria</th><th>Volume</th><th>Custo</th></tr></thead>
              <tbody>
                {Object.entries(metaPorCategoria).map(([c, v]) => (
                  <tr key={c}><td>{nomeCategoria(c)}</td><td>{numero(v.volume)}</td><td>{reais(v.custo)}</td></tr>
                ))}
                {Object.keys(metaPorCategoria).length === 0 && <tr><td colSpan={3} className="adm-vazio">A Meta ainda não registrou cobrança neste mês.</td></tr>}
              </tbody>
            </table>
          ) : (
            <p className="adm-vazio">Não foi possível ler os custos direto da Meta ({meta.erro ?? 'sem resposta'}). Os valores acima são estimados pela contagem própria.</p>
          )}
          <p className="adm-nota">Inclui tudo que saiu pelo número na API, mesmo enviado por fora deste sistema. A Meta atualiza esses números com algumas horas de atraso.</p>
        </section>

        {/* IA */}
        <section className="adm-bloco">
          <h3>IA (OpenAI, modelo {dados.modelo})</h3>
          <div className="adm-grade">
            <div><span>Chamadas à IA</span><b>{numero(u.openai_chamadas)}</b></div>
            <div><span>Tokens de entrada</span><b>{numero(u.tokens_entrada)}</b></div>
            <div><span>Dos quais em cache</span><b>{numero(u.tokens_cache)}</b></div>
            <div><span>Tokens de saída</span><b>{numero(u.tokens_saida)}</b></div>
            <div><span>Custo em dólar</span><b>{dolares(custoIAusd)}</b></div>
            <div><span>Custo em reais</span><b>{reais(custoIA)}</b></div>
          </div>
          <p className="adm-nota">
            {desdeTexto ? `Medição começou em ${desdeTexto}.` : 'A medição começa na próxima resposta da IA.'} Cada resposta pode usar mais de uma chamada quando a IA consulta a agenda.
            Defina um limite de gasto no painel da OpenAI para se proteger de abuso.
          </p>
        </section>

        {/* Supabase */}
        <section className="adm-bloco">
          <h3>Banco e servidor (Supabase, plano grátis)</h3>
          <div className="adm-linha-barra">
            <div>Banco de dados: <strong>{tamanho(stats.banco_bytes)}</strong> de {tamanho(limites.banco_bytes)}</div>
            <span>{((stats.banco_bytes / limites.banco_bytes) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%</span>
          </div>
          <Barra valor={stats.banco_bytes} maximo={limites.banco_bytes} />
          <div className="adm-linha-barra">
            <div>Chamadas de função no mês: <strong>{numero(chamadas)}</strong> de {numero(limites.funcoes_mes)}</div>
            <span>projeção {numero(projecaoChamadas)}</span>
          </div>
          <Barra valor={projecaoChamadas} maximo={limites.funcoes_mes} />
          <div className="adm-grade">
            <div><span>Do painel</span><b>{numero(u.painel_chamadas)}</b></div>
            <div><span>Do WhatsApp</span><b>{numero(u.webhook_chamadas)}</b></div>
            <div><span>Se passar do grátis</span><b>US$ 25/mês</b></div>
          </div>
          {projecaoChamadas > limites.funcoes_mes * 0.8 && (
            <div className="wa-prompt-msg erro">No ritmo atual o mês passa do limite grátis. O que mais consome é o painel aberto: feche abas que não estiver usando.</div>
          )}
          <details className="adm-detalhes">
            <summary>Tamanho por tabela</summary>
            <table className="adm-tabela">
              <thead><tr><th>Tabela</th><th>Linhas</th><th>Tamanho</th></tr></thead>
              <tbody>
                {(stats.tabelas ?? []).map((t) => (
                  <tr key={t.nome}><td>{t.nome}</td><td>{numero(t.linhas)}</td><td>{tamanho(t.bytes)}</td></tr>
                ))}
              </tbody>
            </table>
          </details>
        </section>

        <ChavesIA senha={senha} onErro={onErro} />
        <NumerosConectados senha={senha} onErro={onErro} />
        <AvisosWhats senha={senha} onErro={onErro} />
        <Notificacoes senha={senha} />
        <ConfigAnuncios senha={senha} onErro={onErro} />
        <Acessos senha={senha} onErro={onErro} />

        {/* Limites */}
        <section className="adm-bloco">
          <h3>Limites e proteção</h3>
          <div className="adm-campos">
            <label>
              <span>Respostas da IA por conversa, por hora</span>
              <input type="number" inputMode="numeric" min={1} max={500} value={limite} onChange={(e) => setLimite(e.target.value)} />
              <small>Passando disso, a IA para de responder aquele contato até a hora seguinte. A mensagem dele continua aparecendo aqui.</small>
            </label>
            <label>
              <span>Respostas da IA por conversa, por dia</span>
              <input type="number" inputMode="numeric" min={1} max={5000} value={limiteDia} onChange={(e) => setLimiteDia(e.target.value)} />
              <small>Conta desde a meia noite (horário de Brasília). Precisa ser igual ou maior que o limite por hora.</small>
            </label>
            <label>
              <span>Espera antes de responder (segundos)</span>
              <input type="number" inputMode="numeric" min={0} max={60} value={espera} onChange={(e) => setEspera(e.target.value)} />
              <small>A IA aguarda esse tempo para juntar todas as mensagens que o lead mandar em sequência e responde uma vez só. Use 0 para responder na hora (máximo 60).</small>
            </label>
            <label>
              <span>Cotação do dólar usada nos cálculos</span>
              <input inputMode="decimal" value={cotacao} onChange={(e) => setCotacao(e.target.value)} />
              <small>Só muda a conversão desta tela.</small>
            </label>
          </div>
          <div className="adm-grade">
            <div><span>Respostas bloqueadas pelo limite no mês</span><b>{numero(u.ia_bloqueadas_limite)}</b></div>
          </div>
          {msg && <div className={`wa-prompt-msg ${msg.tipo}`}>{msg.texto}</div>}
          <div className="wa-prompt-acoes">
            <button className="wa-botao-pri" onClick={salvar}>Salvar limites</button>
          </div>
        </section>
      </div>
    </div>
  );
}

/* ===== Chaves de IA em ordem de prioridade ===== */

type ChaveIA = {
  id: number; nome: string; provedor: 'openai' | 'gemini'; final: string; modelo: string; prioridade: number; ativa: boolean;
  bloqueada_ate: string | null; ultimo_erro: string | null; ultimo_erro_em: string | null; ultimo_uso: string | null; usos: number;
};
const NOME_PROVEDOR: Record<string, string> = { openai: 'OpenAI', gemini: 'Gemini (Google)' };
const IA_CHAVES_URL = API.replace(/\/painel\/?$/, '/ia-chaves');
const FORM_CHAVE_VAZIO = { id: 0, nome: '', provedor: 'gemini' as 'openai' | 'gemini', modelo: '', chave: '', ativa: true };

function horaOuData(iso: string) {
  const d = new Date(iso);
  const hoje = new Date();
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === hoje.toDateString() ? hora : `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} às ${hora}`;
}

function motivoParada(erro: string | null) {
  const e = (erro ?? '').toLowerCase();
  if (/^(401|403)/.test(e)) return 'chave inválida';
  if (e.includes('insufficient_quota') || e.includes('billing') || e.startsWith('402')) return 'sem crédito';
  if (e.startsWith('429')) return /per ?day|perday|daily/.test(e) ? 'cota do dia acabou' : 'limite por minuto';
  if (/^(400|404)/.test(e)) return 'modelo ou pedido recusado';
  return 'erro no provedor';
}

function ChavesIA({ senha, onErro }: { senha: string; onErro: (e: unknown) => void }) {
  const papel = usePapel();
  const [lista, setLista] = useState<ChaveIA[] | null>(null);
  const [padrao, setPadrao] = useState('');
  const [form, setForm] = useState<typeof FORM_CHAVE_VAZIO | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);

  const carregar = useCallback(async () => {
    try {
      const r = await chamar<{ chaves: ChaveIA[]; padrao_modelo: string }>(senha, { acao: 'ia_chaves' }, IA_CHAVES_URL);
      setLista(r.chaves);
      setPadrao(r.padrao_modelo);
    } catch (e) {
      onErro(e);
    }
  }, [senha, onErro]);
  useEffect(() => { if (papel === 'dono') carregar(); }, [carregar, papel]);
  if (papel !== 'dono') return null;

  async function executar(corpo: Record<string, unknown>, ok?: string) {
    setOcupado(true);
    setMsg(null);
    try {
      await chamar(senha, corpo, IA_CHAVES_URL);
      if (ok) setMsg({ tipo: 'ok', texto: ok });
      await carregar();
      return true;
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e);
      else setMsg({ tipo: 'erro', texto: err.message });
      return false;
    } finally {
      setOcupado(false);
    }
  }

  async function mover(i: number, d: -1 | 1) {
    if (!lista) return;
    const nova = [...lista];
    const j = i + d;
    if (j < 0 || j >= nova.length) return;
    [nova[i], nova[j]] = [nova[j], nova[i]];
    setLista(nova);
    await executar({ acao: 'ia_chaves_ordem', ids: nova.map((c) => c.id) });
  }

  async function salvar() {
    if (!form) return;
    const { id, ...resto } = form;
    if (await executar({ acao: 'ia_chave_salvar', ...(id ? { id } : {}), ...resto }, id ? 'Chave atualizada.' : 'Chave adicionada no fim da fila. Use Testar para conferir.')) setForm(null);
  }

  async function testar(c: ChaveIA) {
    setOcupado(true);
    setMsg(null);
    try {
      const r = await chamar<{ ok: boolean; ms?: number; status?: number; erro?: string }>(senha, { acao: 'ia_chave_testar', id: c.id }, IA_CHAVES_URL);
      setMsg(r.ok
        ? { tipo: 'ok', texto: `${c.nome} respondeu em ${((r.ms ?? 0) / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s.` }
        : { tipo: 'erro', texto: `${c.nome} falhou${r.status ? ` (${r.status})` : ''}: ${r.erro ?? 'sem resposta'}` });
      await carregar();
    } catch (e) {
      onErro(e);
    } finally {
      setOcupado(false);
    }
  }

  const agora = Date.now();
  const emUso = lista?.find((c) => c.ativa && (!c.bloqueada_ate || new Date(c.bloqueada_ate).getTime() <= agora));

  return (
    <section className="adm-bloco">
      <h3>Chaves de IA (ordem de uso)</h3>
      <p className="adm-nota">
        O agente usa a primeira chave livre da lista. Quando ela trava (limite do dia, limite por minuto, crédito acabou ou chave inválida), passa na hora para a próxima e volta para a primeira assim que ela libera.
        Por último entra sempre a chave padrão do servidor (OpenAI, modelo {padrao || '...'}).
      </p>
      {!lista ? (
        <div className="wa-carregando">Carregando…</div>
      ) : !lista.length ? (
        <p className="adm-vazio">Nenhuma chave cadastrada. Hoje o agente usa só a chave padrão do servidor.</p>
      ) : (
        <div className="iak-lista">
          {lista.map((c, i) => {
            const parada = c.ativa && c.bloqueada_ate && new Date(c.bloqueada_ate).getTime() > agora;
            const status = !c.ativa ? { cls: 'off', txt: 'Desligada' }
              : parada ? { cls: 'parada', txt: `Parada até ${horaOuData(c.bloqueada_ate!)} (${motivoParada(c.ultimo_erro)})` }
              : emUso?.id === c.id ? { cls: 'uso', txt: 'Em uso agora' } : { cls: 'livre', txt: 'Reserva' };
            return (
              <div key={c.id} className="iak-item">
                <div className="iak-ordem">
                  <button className="wa-link" disabled={ocupado || i === 0} onClick={() => mover(i, -1)} title="Subir">▲</button>
                  <b>{i + 1}</b>
                  <button className="wa-link" disabled={ocupado || i === lista.length - 1} onClick={() => mover(i, 1)} title="Descer">▼</button>
                </div>
                <div className="iak-info">
                  <div className="iak-nome">{c.nome} <span className={`iak-status ${status.cls}`}>{status.txt}</span></div>
                  <small>{NOME_PROVEDOR[c.provedor]} · {c.modelo} · chave terminando em {c.final} · {c.usos.toLocaleString('pt-BR')} usos{c.ultimo_uso ? `, último ${horaOuData(c.ultimo_uso)}` : ''}</small>
                  {c.ultimo_erro && c.ultimo_erro_em && (!c.ultimo_uso || c.ultimo_erro_em > c.ultimo_uso) && (
                    <small className="iak-erro" title={c.ultimo_erro}>Último erro ({horaOuData(c.ultimo_erro_em)}): {c.ultimo_erro.slice(0, 140)}</small>
                  )}
                </div>
                <div className="iak-acoes">
                  <button className="wa-link" disabled={ocupado} onClick={() => testar(c)}>Testar</button>
                  {parada && <button className="wa-link" disabled={ocupado} onClick={() => executar({ acao: 'ia_chave_liberar', id: c.id }, `${c.nome} liberada.`)}>Liberar</button>}
                  <button className="wa-link" disabled={ocupado} onClick={() => { setMsg(null); setForm({ id: c.id, nome: c.nome, provedor: c.provedor, modelo: c.modelo, chave: '', ativa: c.ativa }); }}>Editar</button>
                  <button className="wa-link" disabled={ocupado} onClick={() => executar({ acao: 'ia_chave_salvar', id: c.id, nome: c.nome, provedor: c.provedor, modelo: c.modelo, ativa: !c.ativa })}>{c.ativa ? 'Desligar' : 'Ligar'}</button>
                  <button className="wa-link rr-apagar" disabled={ocupado} onClick={() => { if (window.confirm(`Apagar a chave ${c.nome}?`)) executar({ acao: 'ia_chave_apagar', id: c.id }, 'Chave apagada.'); }}>Apagar</button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {msg && <div className={`wa-prompt-msg ${msg.tipo}`}>{msg.texto}</div>}
      {!form ? (
        <div className="wa-prompt-acoes">
          <button className="wa-botao-sec" onClick={() => { setMsg(null); setForm({ ...FORM_CHAVE_VAZIO }); }}>Adicionar chave</button>
        </div>
      ) : (
        <>
          <div className="adm-campos">
            <label>
              <span>Nome</span>
              <input value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} placeholder="Ex.: Gemini 1" maxLength={40} />
            </label>
            <label>
              <span>Provedor</span>
              <select value={form.provedor} onChange={(e) => setForm({ ...form, provedor: e.target.value as 'openai' | 'gemini' })}>
                <option value="gemini">Gemini (Google)</option>
                <option value="openai">OpenAI</option>
              </select>
            </label>
            <label>
              <span>Modelo</span>
              <input value={form.modelo} onChange={(e) => setForm({ ...form, modelo: e.target.value.trim() })} placeholder={form.provedor === 'openai' ? padrao : 'Nome exato do modelo'} />
              <small>{form.provedor === 'gemini'
                ? 'Copie o nome exato no Google AI Studio. Na faixa grátis, use um modelo Flash ou Flash Lite.'
                : 'Copie o nome exato na OpenAI. O agente hoje usa o modelo do servidor mostrado acima.'}</small>
            </label>
            <label>
              <span>Chave de API</span>
              <input className="largo" type="password" autoComplete="off" value={form.chave} onChange={(e) => setForm({ ...form, chave: e.target.value })}
                placeholder={form.id ? 'Deixe em branco para manter a atual' : form.provedor === 'gemini' ? 'AIza…' : 'sk…'} />
              <small>{form.provedor === 'gemini' ? 'Crie em aistudio.google.com, em Get API key. Cada conta do Google tem a sua cota grátis por projeto.' : 'Crie em platform.openai.com, em API keys.'}</small>
            </label>
          </div>
          <div className="wa-prompt-acoes">
            <button className="wa-botao-sec" onClick={() => setForm(null)} disabled={ocupado}>Cancelar</button>
            <button className="wa-botao-pri" onClick={salvar} disabled={ocupado || !form.nome.trim() || !form.modelo || (!form.id && !form.chave.trim())}>
              {ocupado ? 'Salvando…' : form.id ? 'Salvar' : 'Adicionar'}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

/* ===== Números do WhatsApp conectados ===== */

function NumerosConectados({ senha, onErro }: { senha: string; onErro: (e: unknown) => void }) {
  const papel = usePapel();
  const [lista, setLista] = useState<NumeroConta[] | null>(null);
  const [abrir, setAbrir] = useState(false);
  const [form, setForm] = useState({ phone_number_id: '', waba_id: '', token: '', pin: '', rotulo: '' });
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);

  const carregar = useCallback(async () => {
    try {
      const r = await chamar<{ numeros: NumeroConta[] }>(senha, { acao: 'numeros' });
      setLista(r.numeros);
    } catch (e) {
      onErro(e);
    }
  }, [senha, onErro]);
  useEffect(() => { carregar(); }, [carregar]);

  const mudar = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function adicionar() {
    setSalvando(true);
    setMsg(null);
    try {
      const r = await chamar<{ numero?: string; nome?: string }>(senha, { acao: 'numero_adicionar', ...form });
      setMsg({ tipo: 'ok', texto: `Número ${r.numero ?? ''}${r.nome ? ` (${r.nome})` : ''} conectado. Mande uma mensagem de teste para ele e veja se aparece em Conversas.` });
      setForm({ phone_number_id: '', waba_id: '', token: '', pin: '', rotulo: '' });
      setAbrir(false);
      carregar();
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e);
      else setMsg({ tipo: 'erro', texto: err.message });
    } finally {
      setSalvando(false);
    }
  }

  return (
    <section className="adm-bloco">
      <h3>Números do WhatsApp conectados</h3>
      {!lista ? (
        <div className="wa-carregando">Carregando…</div>
      ) : (
        <div className="adm-grade">
          {lista.map((n) => (
            <div key={n.phone_number_id}>
              <span>{n.rotulo || 'Sem rótulo'}</span>
              <b>{n.display_phone_number ?? n.phone_number_id}</b>
            </div>
          ))}
        </div>
      )}
      <p className="adm-nota">Todos os números usam o mesmo prompt, catálogo e IA. Cada conversa responde pelo número em que o lead escreveu.</p>
      {msg && <div className={`wa-prompt-msg ${msg.tipo}`}>{msg.texto}</div>}
      {papel !== 'dono' ? null : !abrir ? (
        <div className="wa-prompt-acoes">
          <button className="wa-botao-sec" onClick={() => { setAbrir(true); setMsg(null); }}>Adicionar número</button>
        </div>
      ) : (
        <>
          <div className="adm-campos">
            <label>
              <span>Rótulo (como vai aparecer nas conversas)</span>
              <input value={form.rotulo} onChange={mudar('rotulo')} placeholder="Ex.: Número 2" maxLength={40} />
            </label>
            <label>
              <span>ID do número de telefone</span>
              <input value={form.phone_number_id} onChange={mudar('phone_number_id')} inputMode="numeric" placeholder="Ex.: 1094004513799294" />
              <small>No painel de apps da Meta, em WhatsApp &gt; Configuração da API.</small>
            </label>
            <label>
              <span>ID da conta do WhatsApp Business (WABA)</span>
              <input value={form.waba_id} onChange={mudar('waba_id')} inputMode="numeric" />
            </label>
            <label>
              <span>Token permanente</span>
              <input className="largo" value={form.token} onChange={mudar('token')} type="password" autoComplete="off" placeholder="EAA…" />
              <small>Token de usuário do sistema da BM do número, com as permissões whatsapp_business_messaging e whatsapp_business_management.</small>
            </label>
            <label>
              <span>PIN de 6 dígitos (opcional)</span>
              <input value={form.pin} onChange={mudar('pin')} inputMode="numeric" maxLength={6} />
              <small>Preencha só se o número ainda não foi registrado na API. Se já tiver PIN de confirmação em duas etapas, use o mesmo.</small>
            </label>
          </div>
          <div className="wa-prompt-acoes">
            <button className="wa-botao-sec" onClick={() => setAbrir(false)} disabled={salvando}>Cancelar</button>
            <button className="wa-botao-pri" onClick={adicionar} disabled={salvando || !form.phone_number_id || !form.waba_id || !form.token}>
              {salvando ? 'Conectando…' : 'Conectar número'}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

/* ===== Compra: pacote escolhido quando o lead vira cliente ===== */

const CONVERSOES_URL = API.replace(/\/painel\/?$/, '/conversoes');
type CompraAguardando = { id: number; valor: number | null; pacote: string | null; sugestao: { motivo?: string } | null; criado_em: string };
type PacoteMeta = { nome: string; valor: number };

// Faixa no topo do chat: "O valor da conversão foi de R$ X?" Só vai para a Meta depois de aprovar.
function FaixaCompra({ senha, tel, versao, onErro }: { senha: string; tel: string; versao: number; onErro: (e: unknown) => void }) {
  const [compra, setCompra] = useState<CompraAguardando | null>(null);
  const [pacotes, setPacotes] = useState<PacoteMeta[]>([]);
  const [editando, setEditando] = useState(false);
  const [escolha, setEscolha] = useState('');
  const [outro, setOutro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);

  const carregar = useCallback(async () => {
    try {
      const r = await chamar<{ pendente: CompraAguardando | null; pacotes: PacoteMeta[] }>(senha, { acao: 'pendente', tel }, CONVERSOES_URL);
      setCompra(r.pendente);
      setPacotes(r.pacotes ?? []);
    } catch (e) {
      if ((e as { status?: number }).status === 401) onErro(e);
    }
  }, [senha, tel, onErro]);

  useEffect(() => { setCompra(null); setEditando(false); setAviso(null); carregar(); }, [carregar]);
  useEffect(() => { if (versao) carregar(); }, [versao, carregar]);

  useEffect(() => {
    if (!compra) return;
    const igual = pacotes.find((p) => p.valor === compra.valor);
    setEscolha(igual ? igual.nome : compra.valor ? 'outro' : pacotes[0]?.nome ?? 'outro');
    setOutro(compra.valor && !igual ? String(compra.valor).replace('.', ',') : '');
  }, [compra, pacotes]);

  if (aviso && !compra) return <div className={`wa-faixa compra-faixa ${aviso.tipo}`}>{aviso.texto}</div>;
  if (!compra) return null;

  const valorOutro = Number(outro.replace(/\./g, '').replace(',', '.'));
  const valorEscolhido = escolha === 'outro' ? valorOutro : pacotes.find((p) => p.nome === escolha)?.valor ?? NaN;
  const pacoteEscolhido = escolha === 'outro' ? null : escolha;

  async function aprovar(valor: number, pacote: string | null) {
    if (!compra) return;
    setOcupado(true);
    try {
      const r = await chamar<{ status: string; erro_meta?: string | null; demo?: boolean }>(senha, { acao: 'aprovar', id: compra.id, valor, pacote }, CONVERSOES_URL);
      setCompra(null);
      setAviso(r.status === 'enviado'
        ? { tipo: 'ok', texto: `Compra de ${reais(valor)} enviada para a Meta.${r.demo ? ' (demonstração)' : ''}` }
        : r.status === 'erro'
          ? { tipo: 'erro', texto: `A Meta recusou: ${r.erro_meta ?? 'erro'}. A compra ficou registrada para reenviar.` }
          : { tipo: 'ok', texto: `Compra de ${reais(valor)} aprovada. Vai para a Meta assim que a conexão estiver ativa.` });
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e);
      else setAviso({ tipo: 'erro', texto: err.message });
    } finally {
      setOcupado(false);
    }
  }
  async function descartar() {
    if (!compra) return;
    setOcupado(true);
    try {
      await chamar(senha, { acao: 'descartar', id: compra.id }, CONVERSOES_URL);
      setCompra(null);
      setAviso({ tipo: 'ok', texto: 'Ok, essa compra não vai para a Meta.' });
    } catch (e) {
      onErro(e);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="wa-faixa compra-faixa">
      {!editando && compra.valor ? (
        <>
          <span className="compra-pergunta">
            <span>💰 O valor da conversão foi de <b>{reais(compra.valor)}</b>{compra.pacote ? ` (${compra.pacote})` : ''}?</span>
            {compra.sugestao?.motivo && <small>{compra.sugestao.motivo}</small>}
          </span>
          <span className="compra-botoes">
            <button className="wa-botao-pri" disabled={ocupado} onClick={() => aprovar(compra.valor!, compra.pacote)}>Sim, enviar</button>
            <button className="wa-botao-sec" disabled={ocupado} onClick={() => setEditando(true)}>Outro valor</button>
            <button className="compra-nao" disabled={ocupado} onClick={descartar}>Não enviar</button>
          </span>
        </>
      ) : (
        <>
          <span className="compra-pergunta">
            💰 {compra.valor ? 'Qual foi o valor da conversão?' : 'Não consegui descobrir o valor pela conversa. Qual foi?'}
          </span>
          <span className="compra-botoes">
            <select value={escolha} onChange={(e) => setEscolha(e.target.value)} disabled={ocupado}>
              {pacotes.map((p) => <option key={p.nome} value={p.nome}>{p.nome} {reais(p.valor)}</option>)}
              <option value="outro">Outro valor</option>
            </select>
            {escolha === 'outro' && (
              <input className="compra-outro" inputMode="decimal" placeholder="R$ 0,00" value={outro} onChange={(e) => setOutro(e.target.value)} />
            )}
            <button className="wa-botao-pri" disabled={ocupado || !(valorEscolhido > 0)} onClick={() => aprovar(Math.round(valorEscolhido * 100) / 100, pacoteEscolhido)}>Enviar</button>
            {compra.valor && <button className="wa-botao-sec" disabled={ocupado} onClick={() => setEditando(false)}>Voltar</button>}
            <button className="compra-nao" disabled={ocupado} onClick={descartar}>Não enviar</button>
          </span>
        </>
      )}
    </div>
  );
}

/* ===== Terço Guiado: compra esperando a equipe conferir ===== */
const TERCO_URL = API.replace(/\/painel\/?$/, '/terco');
type CompraTerco = { id: number; produto: string; valor: number | string; email: string | null; motivo: string | null; comprovante: { url?: string } | null };
function FaixaTerco({ senha, tel, versao, onErro }: { senha: string; tel: string; versao: number; onErro: (e: unknown) => void }) {
  const [compra, setCompra] = useState<CompraTerco | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const carregar = useCallback(async () => {
    try { setCompra((await chamar<{ pendente: CompraTerco | null }>(senha, { acao: 'pendente', tel }, TERCO_URL)).pendente); } catch { setCompra(null); }
  }, [senha, tel]);
  useEffect(() => { setCompra(null); setAviso(null); carregar(); }, [carregar]);
  useEffect(() => { if (versao) carregar(); }, [versao, carregar]);
  if (aviso && !compra) return <div className={`wa-faixa compra-faixa ${aviso.tipo}`}>{aviso.texto}</div>;
  if (!compra) return null;
  async function resolver(acao: 'aprovar' | 'recusar') {
    if (!compra) return;
    if (acao === 'recusar' && !window.confirm('Recusar este pagamento do Terço?')) return;
    setOcupado(true);
    try {
      const r = await chamar<{ status?: string; mensagem_enviada?: boolean }>(senha, { acao, id: compra.id }, TERCO_URL);
      setCompra(null);
      setAviso(acao === 'recusar' ? { tipo: 'ok', texto: 'Pagamento recusado. Nenhum acesso foi liberado.' }
        : r.status === 'pago' ? { tipo: 'ok', texto: 'Pagamento aprovado. Pedi o e-mail ao cliente para liberar o acesso.' }
          : r.mensagem_enviada ? { tipo: 'ok', texto: 'Acesso liberado e enviado ao cliente.' }
            : r.status === 'erro' ? { tipo: 'erro', texto: 'Aprovado, mas a API recusou a liberação. A conversa ficou como prioridade.' }
              : { tipo: 'ok', texto: 'Aprovado. O acesso está sendo liberado.' });
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e); else setAviso({ tipo: 'erro', texto: err.message });
    } finally { setOcupado(false); }
  }
  return (
    <div className="wa-faixa compra-faixa">
      <span className="compra-pergunta">
        <span>🙏 Conferir pagamento do Terço: <b>{reais(Number(compra.valor))}</b> ({compra.produto}){compra.email ? ` · ${compra.email}` : ' · sem e-mail ainda'}</span>
        <small>{compra.motivo}{compra.comprovante?.url && <> <a href={compra.comprovante.url} target="_blank" rel="noreferrer">Ver comprovante</a></>}</small>
      </span>
      <span className="compra-botoes">
        <button className="wa-botao-pri" disabled={ocupado} onClick={() => resolver('aprovar')}>{ocupado ? 'Enviando…' : 'Aprovar e liberar'}</button>
        <button className="compra-nao" disabled={ocupado} onClick={() => resolver('recusar')}>Recusar</button>
      </span>
    </div>
  );
}

/* ===== Acessos (senhas de Admin e Espectador), só o dono vê ===== */

// "agora há pouco", "há 12 min", "hoje às 14:32", "ontem às 09:10" ou "03/11 às 18:05"
// No painel o dono aparece como Admin (registros antigos e as funções ainda gravam "Tales")
const nomeEquipe = (n?: string | null) => (n && /^tales$/i.test(n.trim()) ? 'Admin' : n ?? '');

function quandoAcessou(iso: string | null): string {
  if (!iso) return 'nunca entrou';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return 'nunca entrou';
  const min = Math.floor((Date.now() - d.getTime()) / 60_000);
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
  const dia = (x: Date) => x.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  if (min < 2) return 'agora há pouco (está no painel)';
  if (min < 60) return `há ${min} min (${hora})`;
  const hoje = new Date();
  if (dia(d) === dia(hoje)) return `hoje às ${hora}`;
  if (dia(d) === dia(new Date(hoje.getTime() - 86400_000))) return `ontem às ${hora}`;
  return `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' })} às ${hora}`;
}

/* Avisos no WhatsApp da equipe: pagamento recebido e número fora do ar */
const ALERTAS_URL = API.replace(/\/painel\/?$/, '/alertas');
function AvisosWhats({ senha, onErro }: { senha: string; onErro: (e: unknown) => void }) {
  const papel = usePapel();
  const [cfg, setCfg] = useState<{ numeros: string; pagamento: boolean; numero: boolean; modelos: { nome: string; status: string }[] } | null>(null);
  const [numerosTxt, setNumerosTxt] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  useEffect(() => {
    chamar<{ numeros: string; pagamento: boolean; numero: boolean; modelos: { nome: string; status: string }[] }>(senha, { acao: 'config' }, ALERTAS_URL)
      .then((r) => { setCfg(r); setNumerosTxt(r.numeros.split(',').filter(Boolean).map((t) => formatarTel(t)).join(', ')); })
      .catch(onErro);
  }, [senha, onErro]);
  async function salvar(extra: Record<string, unknown> = {}) {
    setOcupado(true); setMsg(null);
    try {
      await chamar(senha, { acao: 'config_salvar', numeros: numerosTxt, ...extra }, ALERTAS_URL);
      setCfg((c) => (c ? { ...c, ...extra } as typeof c : c));
      setMsg({ tipo: 'ok', texto: 'Salvo.' });
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e); else setMsg({ tipo: 'erro', texto: err.message });
    } finally { setOcupado(false); }
  }
  async function testar() {
    setOcupado(true); setMsg(null);
    try {
      const r = await chamar<{ ok: boolean; erro?: string; resultados?: { tel: string; como?: string; erro?: string }[] }>(senha, { acao: 'testar' }, ALERTAS_URL);
      const falhas = (r.resultados ?? []).filter((x) => x.erro && !x.como);
      setMsg(r.ok && !falhas.length ? { tipo: 'ok', texto: 'Aviso de teste enviado. Confira o WhatsApp.' } : { tipo: 'erro', texto: r.erro ?? falhas.map((f) => f.erro).join('; ') ?? 'Não foi possível enviar.' });
    } catch (e) {
      setMsg({ tipo: 'erro', texto: (e as Error).message });
    } finally { setOcupado(false); }
  }
  if (!cfg) return null;
  const aprovados = cfg.modelos.filter((m) => m.status === 'APPROVED').length;
  return (
    <section className="adm-bloco">
      <h3>Avisos no WhatsApp da equipe</h3>
      <p className="dsp-nota">O número principal avisa quando um lead paga (comprovante recebido ou pedido pago na loja) e quando algum número para de enviar mensagens.</p>
      <div className="adm-campos">
        <label><span>Quem recebe (separe por vírgula)</span>
          <input value={numerosTxt} onChange={(e) => setNumerosTxt(e.target.value)} placeholder="51 99999-0000" inputMode="tel" disabled={papel === 'espectador'} />
        </label>
      </div>
      <div className="av-opcoes">
        <label className="wa-interruptor"><input type="checkbox" checked={cfg.pagamento} disabled={ocupado} onChange={(e) => salvar({ pagamento: e.target.checked })} /><span className="wa-interruptor-trilho"><span /></span> Lead pagou</label>
        <label className="wa-interruptor"><input type="checkbox" checked={cfg.numero} disabled={ocupado} onChange={(e) => salvar({ numero: e.target.checked })} /><span className="wa-interruptor-trilho"><span /></span> Número fora do ar</label>
      </div>
      <p className="dsp-nota">
        Fora da janela de 24h o aviso usa um modelo aprovado pela Meta ({aprovados === cfg.modelos.length && aprovados ? 'aprovados' : cfg.modelos.length ? `${aprovados} de ${cfg.modelos.length} aprovados, em análise` : 'ainda não criados'}).
        Quem recebe aviso não é atendido pela IA se responder.
      </p>
      {msg && <div className={`wa-prompt-msg ${msg.tipo}`}>{msg.texto}</div>}
      <div className="wa-prompt-acoes">
        <button className="wa-botao-pri" disabled={ocupado} onClick={() => salvar()}>{ocupado ? 'Salvando…' : 'Salvar números'}</button>
        <button className="wa-botao-sec" disabled={ocupado} onClick={testar}>Enviar aviso de teste</button>
      </div>
    </section>
  );
}

function Acessos({ senha, onErro }: { senha: string; onErro: (e: unknown) => void }) {
  const papel = usePapel();
  const [form, setForm] = useState<{ admin: string; espectador: string } | null>(null);
  const [orig, setOrig] = useState<{ admin: string; espectador: string } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const [ultimos, setUltimos] = useState<{ admin: string | null; espectador: string | null }>({ admin: null, espectador: null });

  useEffect(() => {
    if (papel !== 'dono') return;
    let vivo = true;
    const ler = () => chamar<{ admin: string; espectador: string; ultimo_admin?: string | null; ultimo_espectador?: string | null }>(senha, { acao: 'acessos' })
      .then((r) => {
        if (!vivo) return;
        setUltimos({ admin: r.ultimo_admin ?? null, espectador: r.ultimo_espectador ?? null });
        setForm((f) => f ?? { admin: r.admin, espectador: r.espectador });
        setOrig((o) => o ?? { admin: r.admin, espectador: r.espectador });
      })
      .catch(onErro);
    ler();
    const t = setInterval(ler, 60_000);
    return () => { vivo = false; clearInterval(t); };
  }, [senha, papel, onErro]);

  if (papel !== 'dono') return null;

  async function salvar() {
    if (!form) return;
    setSalvando(true);
    setMsg(null);
    try {
      await chamar(senha, { acao: 'acessos_salvar', ...form });
      setOrig(form);
      setMsg({ tipo: 'ok', texto: 'Senhas salvas. Quem estiver logado com a senha antiga vai precisar entrar de novo.' });
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e);
      else setMsg({ tipo: 'erro', texto: err.message });
    } finally {
      setSalvando(false);
    }
  }

  return (
    <section className="adm-bloco">
      <h3>Acessos ao painel</h3>
      <p className="adm-nota">
        A senha define o nível de acesso. <b>Admin</b> faz tudo, menos mexer nos acessos, conectar números e marcar melhorias como feitas.
        {' '}<b>Espectador</b> vê tudo, mas não envia mensagens e nada que ele alterar é salvo.
      </p>
      {!form ? (
        <div className="wa-carregando">Carregando…</div>
      ) : (
        <>
          <div className="adm-campos">
            <label>
              <span>Senha do Admin (Leon)</span>
              <input value={form.admin} onChange={(e) => setForm({ ...form, admin: e.target.value })} autoComplete="off" spellCheck={false} />
              <small className="acesso-ultimo">Último acesso: {quandoAcessou(ultimos.admin)}</small>
            </label>
            <label>
              <span>Senha dos espectadores</span>
              <input value={form.espectador} onChange={(e) => setForm({ ...form, espectador: e.target.value })} autoComplete="off" spellCheck={false} />
              <small className="acesso-ultimo">Último acesso: {quandoAcessou(ultimos.espectador)}</small>
              <small>Deixe em branco para desligar esse acesso.</small>
            </label>
          </div>
          <div className="wa-prompt-acoes">
            <button className="wa-botao-pri" onClick={salvar}
              disabled={salvando || (form.admin === orig?.admin && form.espectador === orig?.espectador)}>
              {salvando ? 'Salvando…' : 'Salvar senhas'}
            </button>
          </div>
        </>
      )}
      {msg && <div className={`wa-prompt-msg ${msg.tipo}`}>{msg.texto}</div>}
    </section>
  );
}

/* ===== Dados do lead (nome e Instagram) ===== */

/* Pedidos do cliente (site e WhatsApp) numa faixa no topo do chat */
type PedidoCliente = { origem: 'site' | 'whatsapp'; codigo: string; descricao: string; rede: string; valor: number | null; status: string; link: string | null; criado_em: string };
const STATUS_PED_CLIENTE: Record<string, string> = {
  aguardando_pagamento: 'Pix não pago', pago: 'Pago', em_andamento: 'Em andamento', concluido: 'Concluído', cancelado: 'Cancelado',
  aguardando: 'Aguardando aprovação', enviando: 'Enviando', enviado: 'Enviado', parcial: 'Parcial', recusado: 'Recusado', erro: 'Erro no envio',
};
function FaixaPedidosCliente({ senha, tel, onAbrir }: { senha: string; tel: string; onAbrir: () => void }) {
  const [pedidos, setPedidos] = useState<PedidoCliente[] | null>(null);
  useEffect(() => {
    let vivo = true;
    setPedidos(null);
    chamar<{ pedidos: PedidoCliente[] }>(senha, { acao: 'pedidos_cliente', tel }, LOJA_URL)
      .then((r) => { if (vivo) setPedidos(r.pedidos ?? []); })
      .catch(() => { if (vivo) setPedidos([]); });
    return () => { vivo = false; };
  }, [senha, tel]);
  if (!pedidos || !pedidos.length) return null;
  const doSite = pedidos.some((p) => p.origem === 'site');
  return (
    <button type="button" className="wa-faixa-pedidos" onClick={onAbrir} title="Ver os pedidos deste cliente">
      <span className={`wa-origem ${doSite ? 'site' : 'whats'}`}>{doSite ? 'Cliente do site' : 'Cliente do WhatsApp'}</span>
      {pedidos.slice(0, 3).map((p) => (
        <span key={`${p.origem}-${p.codigo}`} className="wa-ped-chip">
          <b className={p.origem === 'site' ? 'site' : 'whats'}>{p.origem === 'site' ? 'Site' : 'WhatsApp'}</b>
          {p.origem === 'site' ? `${p.codigo} · ` : ''}{p.descricao.replace(/^Engajamento para post:\s*/, '')} · {STATUS_PED_CLIENTE[p.status] ?? p.status}
        </span>
      ))}
      {pedidos.length > 3 && <span className="wa-ped-mais">+{pedidos.length - 3}</span>}
    </button>
  );
}

function FaixaLead({
  conversa,
  onSalvar,
}: {
  conversa: Conversa;
  onSalvar: (nome: string, instagram: string) => Promise<string | null>;
}) {
  const [editando, setEditando] = useState(false);
  const [nome, setNome] = useState(conversa.nome ?? '');
  const [ig, setIg] = useState(conversa.instagram ? `@${conversa.instagram}` : '');
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    setEditando(false);
    setErro('');
  }, [conversa.tel]);

  function abrir() {
    setNome(conversa.nome ?? '');
    setIg(conversa.instagram ? `@${conversa.instagram}` : '');
    setErro('');
    setEditando(true);
  }

  async function salvar() {
    setSalvando(true);
    const e = await onSalvar(nome, ig);
    setSalvando(false);
    if (e) setErro(e);
    else setEditando(false);
  }

  if (!editando) {
    const vazio = !conversa.nome && !conversa.instagram;
    return (
      <div className="wa-faixa-lead">
        <span className="wa-faixa-etapa-rotulo">Lead</span>
        <div className="wa-lead-dados">
          {vazio ? (
            <span className="wa-lead-vazio">Sem nome e sem Instagram</span>
          ) : (
            <>
              {conversa.nome && <span className="wa-lead-nome">{conversa.nome}</span>}
              {conversa.instagram ? (
                <a className="wa-lead-ig" href={`https://instagram.com/${conversa.instagram}`} target="_blank" rel="noreferrer">
                  <IconeInsta />@{conversa.instagram}
                </a>
              ) : (
                <span className="wa-lead-vazio">sem Instagram</span>
              )}
            </>
          )}
        </div>
        <button className="wa-lead-editar" onClick={abrir}>{vazio ? 'Cadastrar' : 'Editar'}</button>
      </div>
    );
  }

  return (
    <form
      className="wa-faixa-lead editando"
      onSubmit={(e) => {
        e.preventDefault();
        salvar();
      }}
    >
      <div className="wa-lead-campos">
        <label>
          <span>Nome</span>
          <input value={nome} maxLength={80} placeholder="Nome do lead" onChange={(e) => setNome(e.target.value)} autoFocus />
        </label>
        <label>
          <span>Instagram</span>
          <input
            value={ig}
            placeholder="@perfil ou link"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            onChange={(e) => setIg(e.target.value)}
          />
        </label>
      </div>
      {erro && <div className="wa-lead-erro">{erro}</div>}
      <div className="wa-lead-acoes">
        <button type="button" className="wa-botao-sec" onClick={() => setEditando(false)} disabled={salvando}>Cancelar</button>
        <button type="submit" className="wa-botao-pri" disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</button>
      </div>
      <small className="wa-lead-dica">A IA passa a usar esses dados na conversa e não pergunta de novo.</small>
    </form>
  );
}

function IconeInsta() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

/* ===== Mídia: envio, gravação e exibição ===== */

type TipoMidia = 'image' | 'audio' | 'video' | 'document';
type Anexo = { url: string; tipo: TipoMidia; nome: string | null; previa?: string };
type RespostaRapida = {
  id: number; atalho: string; texto: string; midia_url: string | null; midia_tipo: TipoMidia | null; midia_nome: string | null;
  ia_enviar?: boolean; ia_quando?: string | null;
};

const ACEITA_ARQUIVO =
  'image/*,audio/mpeg,audio/mp4,audio/aac,audio/ogg,audio/amr,audio/x-m4a,video/mp4,video/3gpp,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.zip';
const NOME_TIPO: Record<TipoMidia, string> = { image: 'Foto', audio: 'Áudio', video: 'Vídeo', document: 'Documento' };

/* Fotos que o WhatsApp não aceita (webp, gif...) ou acima de 5 MB viram JPEG */
async function prepararImagem(arq: File): Promise<File> {
  const ok = ['image/jpeg', 'image/png'].includes(arq.type) && arq.size <= 5 * 1024 * 1024;
  if (ok) return arq;
  const url = URL.createObjectURL(arq);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('Não consegui abrir essa imagem. Envie em JPG ou PNG.'));
      i.src = url;
    });
    const escala = Math.min(1, 2560 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * escala);
    c.height = Math.round(img.naturalHeight * escala);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/jpeg', 0.85));
    if (!blob) throw new Error('Não consegui converter a imagem.');
    return new File([blob], arq.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function subirArquivo(senha: string, arquivo: File): Promise<Anexo> {
  let arq = arquivo;
  if (arq.type.startsWith('image/')) arq = await prepararImagem(arq);
  else if (arq.type === 'audio/x-m4a') arq = new File([arq], arq.name, { type: 'audio/mp4' });
  const fd = new FormData();
  fd.append('arquivo', arq, arq.name || 'arquivo');
  const r = await fetch(API, { method: 'POST', headers: { 'x-painel-senha': senha }, body: fd });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(j?.erro ?? 'Falha ao enviar o arquivo') as Error & { status?: number };
    e.status = r.status;
    throw e;
  }
  return { url: j.url, tipo: j.tipo, nome: j.nome ?? null };
}

/* Formato de gravação que o WhatsApp aceita (Chrome novo e Safari: MP4/AAC; Firefox: OGG/Opus) */
function formatoGravacao(): { mime: string; base: string; ext: string } | null {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) return null;
  const opcoes = [
    { mime: 'audio/ogg;codecs=opus', base: 'audio/ogg', ext: 'ogg' },
    { mime: 'audio/mp4;codecs=mp4a.40.2', base: 'audio/mp4', ext: 'm4a' },
    { mime: 'audio/mp4', base: 'audio/mp4', ext: 'm4a' },
  ];
  return opcoes.find((o) => MediaRecorder.isTypeSupported(o.mime)) ?? null;
}

/* Lê a marcação [midia:tipo|url|nome] gravada no histórico */
function separarMidia(conteudo: string): { midia: Anexo | null; resto: string } {
  const m = conteudo.match(/^\[midia:(image|audio|video|document)\|([^|\]]+)\|([^\]]*)\]\n?/);
  if (!m) return { midia: null, resto: conteudo };
  return { midia: { tipo: m[1] as TipoMidia, url: m[2], nome: m[3].trim() || null }, resto: conteudo.slice(m[0].length) };
}

/* Áudio do WhatsApp (ogg/opus): o Safari (iPhone e Mac) não toca esse formato direto.
   Nesse caso o áudio é baixado e convertido no próprio navegador para WAV, que toca em qualquer lugar. */
const OPUS_DECODER_URL = 'https://cdn.jsdelivr.net/npm/ogg-opus-decoder@1.7.5/+esm';
const cacheAudioConvertido: Record<string, Promise<string>> = {};
function tocaOggNativo() {
  try {
    const a = document.createElement('audio');
    return Boolean(a.canPlayType('audio/ogg; codecs="opus"'));
  } catch { return false; }
}
function wavDe(canais: Float32Array[], taxa: number) {
  const n = canais[0]?.length ?? 0;
  const nc = canais.length || 1;
  const buf = new ArrayBuffer(44 + n * nc * 2);
  const dv = new DataView(buf);
  const txt = (o: number, s: string) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  txt(0, 'RIFF'); dv.setUint32(4, 36 + n * nc * 2, true); txt(8, 'WAVE'); txt(12, 'fmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, nc, true); dv.setUint32(24, taxa, true);
  dv.setUint32(28, taxa * nc * 2, true); dv.setUint16(32, nc * 2, true); dv.setUint16(34, 16, true);
  txt(36, 'data'); dv.setUint32(40, n * nc * 2, true);
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < nc; c++) {
      const v = Math.max(-1, Math.min(1, canais[c][i]));
      dv.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true);
      o += 2;
    }
  }
  return new Blob([buf], { type: 'audio/wav' });
}
function converterAudio(url: string): Promise<string> {
  if (!cacheAudioConvertido[url]) {
    cacheAudioConvertido[url] = (async () => {
      const r = await fetch(url);
      if (!r.ok) throw new Error('download');
      const bytes = new Uint8Array(await r.arrayBuffer());
      const mod: any = await import(/* webpackIgnore: true */ OPUS_DECODER_URL as string);
      const dec = new mod.OggOpusDecoder();
      await dec.ready;
      const { channelData, sampleRate } = await dec.decodeFile(bytes);
      dec.free();
      return URL.createObjectURL(wavDe(channelData, sampleRate));
    })();
    cacheAudioConvertido[url].catch(() => { delete cacheAudioConvertido[url]; });
  }
  return cacheAudioConvertido[url];
}
function AudioChat({ url }: { url: string }) {
  const ogg = /\.(ogg|opus)(\?|$)/i.test(url);
  const [src, setSrc] = useState<string | null>(ogg ? null : url);
  const [estado, setEstado] = useState<'ok' | 'convertendo' | 'erro'>('ok');
  const converter = useCallback(() => {
    setEstado('convertendo');
    converterAudio(url).then((u) => { setSrc(u); setEstado('ok'); }).catch(() => setEstado('erro'));
  }, [url]);
  useEffect(() => {
    if (!ogg) return;
    if (tocaOggNativo()) setSrc(url); else converter();
  }, [url, ogg, converter]);
  if (estado === 'erro') {
    return (
      <div className="wa-midia-audio-falha">
        <span>Não consegui tocar este áudio aqui.</span>
        <button type="button" className="wa-link" onClick={converter}>Tentar de novo</button>
        <a className="wa-link" href={url} target="_blank" rel="noreferrer" download>Baixar</a>
      </div>
    );
  }
  if (!src) return <div className="wa-midia-audio-falha"><span>Carregando áudio…</span></div>;
  // Se o navegador disse que tocava mas falhou, converte
  return <audio className="wa-midia-audio" src={src} controls preload="metadata" onError={() => { if (src === url && ogg) converter(); }} />;
}

/* Foto aberta em tela cheia por cima do painel */
function VerFoto({ url, nome, onFechar }: { url: string; nome: string | null; onFechar: () => void }) {
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') onFechar(); };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [onFechar]);
  return (
    <div className="wa-foto-tela" role="dialog" aria-label="Foto" onClick={onFechar}>
      <img src={url} alt={nome ?? 'Foto'} onClick={(e) => e.stopPropagation()} />
      <div className="wa-foto-acoes" onClick={(e) => e.stopPropagation()}>
        <a href={url} target="_blank" rel="noreferrer" download>Baixar</a>
        <button type="button" onClick={onFechar}>Fechar ✕</button>
      </div>
    </div>
  );
}
function FotoChat({ url, nome }: { url: string; nome: string | null }) {
  const [aberta, setAberta] = useState(false);
  const fechar = useCallback(() => setAberta(false), []);
  return (
    <>
      <button type="button" className="wa-midia-img" onClick={() => setAberta(true)} aria-label="Ampliar foto">
        <img src={url} alt={nome ?? 'Foto'} loading="lazy" />
      </button>
      {aberta && <VerFoto url={url} nome={nome} onFechar={fechar} />}
    </>
  );
}

function MidiaNoBalao({ midia }: { midia: Anexo }) {
  if (midia.tipo === 'image') return <FotoChat url={midia.url} nome={midia.nome} />;
  if (midia.tipo === 'video') return <video className="wa-midia-video" src={midia.url} controls preload="metadata" playsInline />;
  if (midia.tipo === 'audio') return <AudioChat url={midia.url} />;
  return (
    <a className="wa-midia-doc" href={midia.url} target="_blank" rel="noreferrer">
      <IconeDoc />
      <span>{midia.nome ?? 'Documento'}</span>
    </a>
  );
}

/* Texto da resposta rápida com {nome} trocado pelo primeiro nome do lead */
function aplicarNome(texto: string, nome: string | null) {
  const primeiro = (nome ?? '').trim().split(/\s+/)[0];
  if (primeiro) return texto.replace(/\{nome\}/gi, primeiro);
  return texto.replace(/[ \t]*,?[ \t]*\{nome\}/gi, '').replace(/^\s*,\s*/, '');
}

function segundosTexto(s: number) {
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/* ===== Respostas rápidas: gerenciar ===== */

function GerenciarRespostas({
  senha, respostas, onMudou, onFechar, onErro,
}: {
  senha: string;
  respostas: RespostaRapida[];
  onMudou: () => void;
  onFechar: () => void;
  onErro: (e: unknown) => void;
}) {
  const vazio = { id: 0, atalho: '', texto: '', anexo: null as Anexo | null, ia_enviar: false, ia_quando: '' };
  const [form, setForm] = useState(vazio);
  const [editando, setEditando] = useState(false);
  const [subindo, setSubindo] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const arquivoRef = useRef<HTMLInputElement>(null);

  function novo() {
    setForm(vazio);
    setErro('');
    setEditando(true);
  }
  function editar(r: RespostaRapida) {
    setForm({
      id: r.id, atalho: r.atalho, texto: r.texto,
      anexo: r.midia_url && r.midia_tipo ? { url: r.midia_url, tipo: r.midia_tipo, nome: r.midia_nome } : null,
      ia_enviar: Boolean(r.ia_enviar), ia_quando: r.ia_quando ?? '',
    });
    setErro('');
    setEditando(true);
  }

  async function escolherArquivo(f: File | undefined) {
    if (!f) return;
    setSubindo(true);
    setErro('');
    try {
      const a = await subirArquivo(senha, f);
      setForm((x) => ({ ...x, anexo: a }));
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e);
      else setErro(err.message);
    } finally {
      setSubindo(false);
    }
  }

  async function salvar() {
    setSalvando(true);
    setErro('');
    try {
      await chamar(senha, {
        acao: 'resposta_salvar', id: form.id || undefined, atalho: form.atalho, texto: form.texto,
        midia_url: form.anexo?.url ?? null, midia_tipo: form.anexo?.tipo ?? null, midia_nome: form.anexo?.nome ?? null,
        ia_enviar: form.ia_enviar, ia_quando: form.ia_quando,
      });
      setEditando(false);
      onMudou();
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e);
      else setErro(err.message);
    } finally {
      setSalvando(false);
    }
  }

  async function apagar(r: RespostaRapida) {
    if (!window.confirm(`Apagar a resposta /${r.atalho}?`)) return;
    try {
      await chamar(senha, { acao: 'resposta_apagar', id: r.id });
      onMudou();
    } catch (e) {
      onErro(e);
    }
  }

  return (
    <div className="wa-modal-fundo" onClick={onFechar}>
      <div className="wa-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Respostas rápidas">
        <header className="wa-modal-topo">
          <b>{editando ? (form.id ? `Editar /${form.atalho}` : 'Nova resposta rápida') : 'Respostas rápidas'}</b>
          <button className="wa-modal-x" onClick={editando ? () => setEditando(false) : onFechar} aria-label="Fechar">✕</button>
        </header>

        {!editando ? (
          <div className="wa-modal-corpo">
            <p className="dsp-nota">No chat, digite <b>/</b> e o atalho (ou toque no raio) para usar. Escreva <b>{'{nome}'}</b> no texto para entrar o primeiro nome do lead.</p>
            {respostas.length === 0 && <p className="dsp-nota">Nenhuma resposta criada ainda.</p>}
            <div className="rr-lista">
              {respostas.map((r) => (
                <div key={r.id} className="rr-item">
                  <div className="rr-item-corpo">
                    <b>/{r.atalho}{r.ia_enviar && <i className="rr-ia">IA envia</i>}</b>
                    <span>
                      {r.midia_tipo && <i className="rr-midia">{NOME_TIPO[r.midia_tipo]}</i>}
                      {r.texto || (!r.midia_tipo ? 'Sem conteúdo ainda, toque em Editar' : '')}
                    </span>
                  </div>
                  <div className="rr-item-acoes">
                    <button className="wa-link" onClick={() => editar(r)}>Editar</button>
                    <button className="wa-link rr-apagar" onClick={() => apagar(r)}>Apagar</button>
                  </div>
                </div>
              ))}
            </div>
            <div className="wa-prompt-acoes">
              <button className="wa-botao-pri" onClick={novo}>Nova resposta</button>
            </div>
          </div>
        ) : (
          <form className="wa-modal-corpo" onSubmit={(e) => { e.preventDefault(); salvar(); }}>
            <div className="dsp-campos">
              <label>
                <span>Atalho</span>
                <input value={form.atalho} maxLength={40} placeholder="ex.: pix, precos, boas-vindas" autoCapitalize="none"
                  onChange={(e) => setForm((x) => ({ ...x, atalho: e.target.value }))} autoFocus />
              </label>
              <label>
                <span>Texto</span>
                <textarea className="dsp-lista" rows={5} value={form.texto} placeholder="Oi {nome}! Segue a tabela de preços..."
                  onChange={(e) => setForm((x) => ({ ...x, texto: e.target.value }))} />
                <small>Com foto, vídeo ou documento o texto vai como legenda. Com áudio, vai numa mensagem logo depois.</small>
              </label>
              <div className="rr-anexo">
                {form.anexo ? (
                  <>
                    <div className="rr-anexo-previa"><MidiaNoBalao midia={form.anexo} /></div>
                    <button type="button" className="wa-link rr-apagar" onClick={() => setForm((x) => ({ ...x, anexo: null }))}>Remover mídia</button>
                  </>
                ) : (
                  <button type="button" className="wa-botao-sec" onClick={() => arquivoRef.current?.click()} disabled={subindo}>
                    {subindo ? 'Enviando arquivo…' : 'Anexar foto, áudio, vídeo ou documento'}
                  </button>
                )}
                <input ref={arquivoRef} type="file" accept={ACEITA_ARQUIVO} hidden
                  onChange={(e) => { escolherArquivo(e.target.files?.[0]); e.target.value = ''; }} />
              </div>
              <label className="rr-ia-check">
                <input type="checkbox" checked={form.ia_enviar} onChange={(e) => setForm((x) => ({ ...x, ia_enviar: e.target.checked }))} />
                <span>A IA pode enviar este material sozinha nas conversas</span>
              </label>
              {form.ia_enviar && (
                <label>
                  <span>Quando a IA deve enviar</span>
                  <textarea className="dsp-lista" rows={3} value={form.ia_quando} maxLength={500}
                    placeholder="Ex.: quando o lead perguntar preços ou pacotes. Uma vez só por conversa."
                    onChange={(e) => setForm((x) => ({ ...x, ia_quando: e.target.value }))} />
                  <small>A IA não manda o mesmo material duas vezes para o mesmo lead em 24h.</small>
                </label>
              )}
            </div>
            {erro && <div className="wa-prompt-msg erro">{erro}</div>}
            <div className="wa-prompt-acoes">
              <button type="button" className="wa-botao-sec" onClick={() => setEditando(false)}>Voltar</button>
              <button type="submit" className="wa-botao-pri" disabled={salvando || subindo}>{salvando ? 'Salvando…' : 'Salvar'}</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

const IconeDoc = () => (
  <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
    <path fill="currentColor" d="M6 2h8l6 6v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zm7 1.5V9h5.5L13 3.5zM8 13h8v1.6H8V13zm0 3.4h8V18H8v-1.6z" />
  </svg>
);
const IconeClipe = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
    <path fill="currentColor" d="M16.5 6v11.5a4 4 0 0 1-8 0V5a2.5 2.5 0 0 1 5 0v10.5a1 1 0 0 1-2 0V6H10v9.5a2.5 2.5 0 0 0 5 0V5a4 4 0 0 0-8 0v12.5a5.5 5.5 0 0 0 11 0V6h-1.5z" />
  </svg>
);
const IconeRaio = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
    <path fill="currentColor" d="M13 2 4 14h6l-1 8 9-12h-6l1-8z" />
  </svg>
);
const IconeMic = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
    <path fill="currentColor" d="M12 15a3.5 3.5 0 0 0 3.5-3.5v-6a3.5 3.5 0 0 0-7 0v6A3.5 3.5 0 0 0 12 15zm6-3.5h-1.7a4.3 4.3 0 0 1-8.6 0H6a6 6 0 0 0 5.1 5.9V21h1.8v-3.6a6 6 0 0 0 5.1-5.9z" />
  </svg>
);
const IconeLixo = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
    <path fill="currentColor" d="M9 3h6l1 2h4v2H4V5h4l1-2zm-3 6h12l-1 12H7L6 9z" />
  </svg>
);

/* ===== Aba Financeiro ===== */

type TipoLanc = 'faturamento' | 'ads' | 'entrega';
// Imposto da Meta sobre anúncios: o gasto que a Meta mostra (ex.: R$ 87,50) é o que sobra de um depósito de R$ 100,00.
// Imposto = gasto × 12,5 / 87,5 (pedido do Tales, 03/12).
const IMPOSTO_META_ADS = 12.5 / 87.5;
const NOME_LANC: Record<TipoLanc, string> = { faturamento: 'Faturamento', ads: 'Gasto com anúncios', entrega: 'Entrega dos serviços' };
type Lancamento = { id: number; tipo: TipoLanc; inicio: string; fim: string; valor: number | string; vendas: number | null; descricao: string | null; criado_em: string };
type DadosFin = {
  hoje: string;
  lancamentos: Lancamento[];
  uso: { dia: string; openai_chamadas: number; tokens_entrada: number; tokens_cache: number; tokens_saida: number }[];
  custos_dia?: { dia: string; fornecedor: number | string; brindes: number | string; contingencia: number | string }[];
  meta: { ok: boolean; erro?: string; moeda?: string; dias: Record<string, { custo: number; pagas: number; gratis: number }> };
  config: Record<string, string>;
  ultimo: { faturamento: string | null; ads: string | null; entrega?: string | null };
};
type Periodo = 'hoje' | 'ontem' | '7' | '30' | 'mes' | 'mes_passado' | 'outro';
type DiaFin = { dia: string; fat: number; vendas: number; ads: number; imp: number; ent: number; cont: number; meta: number; ia: number; temFat: boolean; temAds: boolean; fatAuto: boolean };

const PERIODOS: { id: Periodo; nome: string }[] = [
  { id: 'hoje', nome: 'Hoje' }, { id: 'ontem', nome: 'Ontem' }, { id: '7', nome: '7 dias' }, { id: '30', nome: '30 dias' },
  { id: 'mes', nome: 'Este mês' }, { id: 'mes_passado', nome: 'Mês passado' }, { id: 'outro', nome: 'Escolher datas' },
];

const hojeLocal = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ });
function somaDias(d: string, n: number) {
  return new Date(new Date(`${d}T12:00:00Z`).getTime() + n * 86400_000).toISOString().slice(0, 10);
}
function nDias(a: string, b: string) {
  return Math.round((new Date(`${b}T12:00:00Z`).getTime() - new Date(`${a}T12:00:00Z`).getTime()) / 86400_000) + 1;
}
function listaDias(a: string, b: string) {
  const out: string[] = [];
  for (let d = a; d <= b; d = somaDias(d, 1)) out.push(d);
  return out;
}
const dataCurta = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
function diaSemanaCurto(d: string) {
  return ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][new Date(`${d}T12:00:00Z`).getUTCDay()];
}
function periodoTexto(a: string, b: string) {
  return a === b ? dataCurta(a) : `${dataCurta(a)} a ${dataCurta(b)}`;
}
function intervalo(p: Periodo, hoje: string, outro: { de: string; ate: string }): [string, string] {
  if (p === 'hoje') return [hoje, hoje];
  if (p === 'ontem') return [somaDias(hoje, -1), somaDias(hoje, -1)];
  if (p === '7') return [somaDias(hoje, -6), hoje];
  if (p === '30') return [somaDias(hoje, -29), hoje];
  if (p === 'mes') return [`${hoje.slice(0, 8)}01`, hoje];
  if (p === 'mes_passado') {
    const ini = new Date(`${hoje.slice(0, 8)}01T12:00:00Z`);
    ini.setUTCMonth(ini.getUTCMonth() - 1);
    const a = ini.toISOString().slice(0, 10);
    return [a, somaDias(`${hoje.slice(0, 8)}01`, -1)];
  }
  const de = outro.de || hoje;
  const ate = outro.ate || de;
  return de <= ate ? [de, ate] : [ate, de];
}
/* Aceita 1.234,56 / 1234,56 / 1234.56 / R$ 1.234 */
function lerValor(v: string): number | null {
  let s = v.replace(/[^\d.,]/g, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}
/* Primeiro trecho seguido de dias sem lançamento (até hoje) */
function primeiraLacuna(dias: string[], cobertos: Set<string>): [string, string] | null {
  let ini: string | null = null;
  for (const d of dias) {
    if (!cobertos.has(d)) { if (!ini) ini = d; }
    else if (ini) return [ini, somaDias(d, -1)];
  }
  return ini ? [ini, dias[dias.length - 1]] : null;
}

const din = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 2 });

/* ===== Repasse de sexta: quanto cada sócio recebe (o caixa das vendas fica na conta do Leon) ===== */
type BaseRepasse = {
  inicio: string; ate: string; reserva: number; cotacao: number; ia_usd: number; ia_limite_tales_usd: number;
  ia_tales: number; ia_leon: number; cont_tales: number; cont_leon: number; imposto_ads?: number;
  ja_distribuido: number; ja_reembolsado_tales: number; ja_reembolsado_leon: number; ja_pix_tales: number;
  historico: { id: number; sexta: string; lucro_distribuido: number; tales_lucro: number; leon_lucro: number; tales_reembolso: number; leon_reembolso: number; pix_tales: number; caixa_antes: number | null; feito_em: string; quem: string | null; avulso?: boolean }[];
};
const proximaSexta = (hoje: string) => {
  const dow = new Date(`${hoje}T12:00:00Z`).getUTCDay();
  return somaDias(hoje, (5 - dow + 7) % 7);
};
function RepasseSexta({ senha, onErro }: { senha: string; onErro: (e: unknown) => void }) {
  const papel = usePapel();
  const hoje = hojeLocal();
  const sexta = proximaSexta(hoje);
  const [base, setBase] = useState<BaseRepasse | null>(null);
  const [met, setMet] = useState<MetricasClientes | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const [avulso, setAvulso] = useState<{ aberto: boolean; valor: string; dia: string; obs: string }>({ aberto: false, valor: '', dia: hoje, obs: '' });
  const carregar = useCallback(async () => {
    try {
      const b = await chamar<BaseRepasse>(senha, { acao: 'repasse_base', ate: hoje }, CENTRAL_URL);
      setBase(b);
      setMet(await chamar<MetricasClientes>(senha, { acao: 'metricas_clientes', inicio: b.inicio, fim: hoje }, ESTRATEGIAS_URL));
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e); else setErro(err.message);
    }
  }, [senha, hoje, onErro]);
  useEffect(() => { carregar(); }, [carregar]);

  if (erro) return <div className="wa-prompt-msg erro">Repasse: {erro}</div>;
  if (!base || !met) return <section className="adm-bloco"><h3>Repasse de sexta</h3><div className="wa-carregando">Calculando…</div></section>;

  // O lucro do Comercial não conta o imposto da Meta sobre os anúncios: desconta aqui
  const impostoAds = Number(base.imposto_ads ?? 0);
  const lucroTotal = Number(met.lucro_apos_anuncios) - impostoAds;
  const lucroPend = lucroTotal - Number(base.ja_distribuido);
  const pendT = Math.max(0, Number(base.ia_tales) + Number(base.cont_tales) - Number(base.ja_reembolsado_tales));
  const pendL = Math.max(0, Number(base.ia_leon) + Number(base.cont_leon) - Number(base.ja_reembolsado_leon));
  // Dinheiro das vendas que está na conta do Leon e ainda não foi dividido
  const caixa = lucroPend + pendT + pendL;
  const reserva = Number(base.reserva);
  const disponivel = Math.max(0, caixa - reserva);
  // Primeiro devolve o que cada um pagou do bolso, depois divide o lucro 50% para cada
  const reemb = Math.min(pendT + pendL, disponivel);
  const rT = pendT + pendL > 0 ? reemb * (pendT / (pendT + pendL)) : 0;
  const rL = reemb - rT;
  const lucroDividir = Math.max(0, Math.min(disponivel - reemb, lucroPend));
  const metade = lucroDividir / 2;
  const pixTales = rT + metade;
  const leonFica = rL + metade;
  const feito = base.historico.find((h) => h.sexta === sexta);
  const r2 = (v: number) => Math.round(v * 100) / 100;

  async function marcar(fazer: boolean) {
    setOcupado(true);
    try {
      await chamar(senha, fazer
        ? { acao: 'repasse_marcar', sexta, lucro_distribuido: r2(lucroDividir), tales_lucro: r2(metade), leon_lucro: r2(metade), tales_reembolso: r2(rT), leon_reembolso: r2(rL), pix_tales: r2(pixTales), caixa_antes: r2(caixa), dados: { lucroTotal, pendT, pendL, base: { ...base, historico: undefined } } }
        : { acao: 'repasse_desmarcar', sexta }, CENTRAL_URL);
      await carregar();
    } catch (e) { setErro((e as Error).message); } finally { setOcupado(false); }
  }

  // Pagamento fora do padrão (ex.: Pix adiantado antes da sexta). Primeiro abate o que o Tales tem a receber de reembolso;
  // o que passar disso conta como lucro, e o Leon fica com a mesma parte (50% para cada).
  async function lancarAvulso() {
    const valor = r2(Number(avulso.valor.replace(/\./g, '').replace(',', '.')));
    if (!Number.isFinite(valor) || valor <= 0) { setErro('Informe o valor do Pix.'); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(avulso.dia) || avulso.dia > hoje) { setErro('Escolha uma data até hoje.'); return; }
    if (base!.historico.some((h) => h.sexta === avulso.dia)) { setErro('Já existe um repasse lançado nesse dia. Escolha outra data ou desfaça o lançamento.'); return; }
    const rT2 = Math.min(valor, pendT);
    const lucroT = r2(valor - rT2);
    setOcupado(true);
    try {
      await chamar(senha, { acao: 'repasse_marcar', sexta: avulso.dia, lucro_distribuido: r2(lucroT * 2), tales_lucro: lucroT, leon_lucro: lucroT, tales_reembolso: r2(rT2), leon_reembolso: 0, pix_tales: valor, caixa_antes: r2(caixa), dados: { avulso: true, obs: avulso.obs.trim() || null } }, CENTRAL_URL);
      setAvulso({ aberto: false, valor: '', dia: hoje, obs: '' });
      setErro('');
      await carregar();
    } catch (e) { setErro((e as Error).message); } finally { setOcupado(false); }
  }
  async function desfazer(dia: string) {
    if (!confirm(`Desfazer o lançamento de ${dataCurta(dia)}?`)) return;
    setOcupado(true);
    try { await chamar(senha, { acao: 'repasse_desmarcar', sexta: dia }, CENTRAL_URL); await carregar(); }
    catch (e) { setErro((e as Error).message); } finally { setOcupado(false); }
  }

  return (
    <section className="adm-bloco rep">
      <h3>Repasse de sexta · {dataCurta(sexta)}{sexta === hoje ? ' (hoje)' : ''}</h3>
      <p className="dsp-nota">O dinheiro das vendas cai na conta do Leon. Toda sexta, primeiro volta para cada um o que pagou do próprio bolso, depois o lucro é dividido 50% para cada. Só dá para sacar o que passar de {din(reserva)}, que fica sempre no caixa.</p>
      <div className="com2-cards">
        <div className="com2-card"><span>Lucro do projeto</span><strong className={lucroTotal >= 0 ? 'fin-pos' : 'fin-neg'}>{din(lucroTotal)}</strong><small>desde {dataCurta(base.inicio)}, depois de todos os custos · {din(Number(base.ja_distribuido))} já dividido</small></div>
        <div className="com2-card"><span>Caixa na conta do Leon</span><strong>{din(caixa)}</strong><small>ainda não repassado · reserva de {din(reserva)}</small></div>
        <div className="com2-card destaque"><span>Pix do Leon para o Tales</span><strong>{din(pixTales)}</strong><small>{din(rT)} de reembolso + {din(metade)} de lucro</small></div>
        <div className="com2-card"><span>Fica com o Leon</span><strong>{din(leonFica)}</strong><small>{din(rL)} de reembolso + {din(metade)} de lucro</small></div>
      </div>
      {caixa < reserva && <p className="dsp-nota com-aviso-gasto">Ainda não dá para sacar: o caixa tem {din(caixa)} e precisam sobrar {din(reserva)}.</p>}
      <details className="com2-mais">
        <summary>De onde vem cada valor</summary>
        <ul className="cont-lista">
          <li><span>Tales pagou: tokens da IA (primeiros US$ {String(base.ia_limite_tales_usd)}, usados US$ {String(Math.min(base.ia_usd, base.ia_limite_tales_usd)).replace('.', ',')})</span><b>{din(Number(base.ia_tales))}</b></li>
          <li><span>Tales pagou: contingência (BMs, perfis, proxies, Multilogin)</span><b>{din(Number(base.cont_tales))}</b></li>
          <li><span>Leon pagou: tokens da IA acima de US$ {String(base.ia_limite_tales_usd)}</span><b>{din(Number(base.ia_leon))}</b></li>
          {Number(base.cont_leon) > 0 && <li><span>Leon pagou: contingência</span><b>{din(Number(base.cont_leon))}</b></li>}
          <li><span>Já devolvido em sextas anteriores</span><b>Tales {din(Number(base.ja_reembolsado_tales))} · Leon {din(Number(base.ja_reembolsado_leon))}</b></li>
          <li><span>Faltam devolver</span><b>Tales {din(pendT)} · Leon {din(pendL)}</b></li>
          <li><span>Saem do caixa: fornecedor, brindes, anúncios e mensagens da Meta</span><b>{din(Number(met.custo_fornecedor) + Number(met.custo_brindes) + Number(met.anuncios) + Number(met.custo_meta))}</b></li>
          <li><span>Saem do caixa: imposto da Meta sobre os anúncios</span><b>{din(impostoAds)}</b></li>
        </ul>
      </details>
      {papel !== 'espectador' && (
        <label className={`rep-check ${feito ? 'feito' : ''}`}>
          <input type="checkbox" checked={Boolean(feito)} disabled={ocupado || (!feito && pixTales <= 0 && leonFica <= 0)} onChange={(e) => marcar(e.target.checked)} />
          {feito ? `Pix de ${dataCurta(sexta)} feito: ${din(Number(feito.pix_tales))} para o Tales` : `Marcar Pix de ${dataCurta(sexta)} como feito`}
        </label>
      )}
      {papel !== 'espectador' && !avulso.aberto && (
        <button className="wa-link" style={{ marginTop: 8 }} onClick={() => setAvulso({ ...avulso, aberto: true, dia: hoje })}>+ Lançar pagamento fora da data (outro valor)</button>
      )}
      {papel !== 'espectador' && avulso.aberto && (
        <div className="fin-form" style={{ marginTop: 10 }}>
          <p className="dsp-nota">Use quando o Leon mandar um Pix antes da sexta ou num valor diferente do calculado. O valor abate primeiro o reembolso do Tales; o resto conta como lucro dividido (o Leon fica com a mesma parte). A sexta seguinte já desconta esse valor.</p>
          <div className="dsp-campos fin-campos">
            <label><span>Valor do Pix para o Tales</span><input inputMode="decimal" placeholder="300,00" value={avulso.valor} onChange={(e) => setAvulso({ ...avulso, valor: e.target.value })} /></label>
            <label><span>Data do Pix</span><input type="date" max={hoje} value={avulso.dia} onChange={(e) => setAvulso({ ...avulso, dia: e.target.value })} /></label>
            <label className="fin-obs"><span>Observação (opcional)</span><input placeholder="Ex.: adiantamento" value={avulso.obs} onChange={(e) => setAvulso({ ...avulso, obs: e.target.value })} /></label>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button className="wa-botao" disabled={ocupado} onClick={lancarAvulso}>{ocupado ? 'Salvando…' : 'Lançar pagamento'}</button>
            <button className="wa-botao-sec" disabled={ocupado} onClick={() => setAvulso({ ...avulso, aberto: false })}>Cancelar</button>
          </div>
        </div>
      )}
      {base.historico.filter((h) => h.sexta !== sexta).length > 0 && (
        <details className="com2-mais">
          <summary>Repasses anteriores</summary>
          <ul className="cont-lista">
            {base.historico.filter((h) => h.sexta !== sexta).map((h) => (
              <li key={h.id}><span>✅ {dataCurta(h.sexta)}{h.avulso ? ' (fora da data)' : ''}: Pix de {din(Number(h.pix_tales))} para o Tales · Leon ficou com {din(Number(h.leon_reembolso) + Number(h.leon_lucro))}</span><b>lucro dividido {din(Number(h.lucro_distribuido))}{papel === 'dono' && <> · <button className="wa-link" disabled={ocupado} onClick={() => desfazer(h.sexta)}>desfazer</button></>}</b></li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

/* ===================== Ads: visão no estilo do Gerenciador de Anúncios (só leitura) ===================== */
const ADS_URL = API.replace(/\/painel\/?$/, '/ads-gerenciador');
type AdsMetricas = {
  gasto: number; impressoes: number; alcance: number; frequencia: number; cliques: number; ctr: number; cpm: number;
  conversas: number; custo_conversa: number | null; respostas: number; compras: number; valor_compras: number; custo_compra: number | null;
  leads_reais: number; vendas_reais: number; faturamento_real: number; custo_venda_real: number | null; retorno_real: number | null;
};
type AdsLinha = AdsMetricas & {
  id: string; nome: string; status: string; entrega: string; orcamento_dia: number | null; orcamento_total: number | null;
  campanha_id?: string; conjunto_id?: string; objetivo?: string; otimizacao?: string; miniatura?: string | null;
  numero?: { id: string | null; rotulo: string | null; final: string } | null;
};
type AdsNumero = {
  numero_id: string | null; rotulo: string; campanhas: number; gasto: number; gasto_com_imposto: number; conversas: number;
  vendas: number | null; faturamento: number | null; conversao: number | null; roas: number | null; custo_venda: number | null;
};
type DadosAds = { desde: string; ate: string; campanhas: AdsLinha[]; conjuntos: AdsLinha[]; anuncios: AdsLinha[]; por_numero: AdsNumero[]; imposto_pct: number };
type NivelAds = 'campanhas' | 'conjuntos' | 'anuncios';
type ColAds = { chave: string; titulo: string; valor: (l: AdsLinha) => number | null; fmt: (v: number | null, l: AdsLinha) => string; total?: (ls: AdsLinha[]) => number | null };

const ENTREGA_ADS: Record<string, [string, string]> = {
  ACTIVE: ['Ativa', 'ok'], PAUSED: ['Desativada', 'off'], CAMPAIGN_PAUSED: ['Campanha desativada', 'off'], ADSET_PAUSED: ['Conjunto desativado', 'off'],
  WITH_ISSUES: ['Com problemas', 'erro'], DISAPPROVED: ['Reprovado', 'erro'], PENDING_REVIEW: ['Em análise', 'espera'], IN_PROCESS: ['Em processamento', 'espera'],
  PREAPPROVED: ['Pré aprovado', 'espera'], ARCHIVED: ['Arquivada', 'off'], DELETED: ['Excluída', 'off'], PENDING_BILLING_INFO: ['Pagamento pendente', 'erro'],
};
const somaAds = (ls: AdsLinha[], k: keyof AdsMetricas) => ls.reduce((s, l) => s + Number(l[k] ?? 0), 0);
const n2 = (v: number | null, casas = 2) => (v == null || !Number.isFinite(v) ? '—' : v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas }));
const dinAds = (v: number | null) => (v == null || !Number.isFinite(v) ? '—' : din(v));
const intAds = (v: number | null) => (v == null || !v ? '—' : numero(v));

const COLS_ADS: ColAds[] = [
  { chave: 'gasto', titulo: 'Valor usado', valor: (l) => l.gasto, fmt: (v) => dinAds(v), total: (ls) => somaAds(ls, 'gasto') },
  { chave: 'conversas', titulo: 'Resultados', valor: (l) => l.conversas, fmt: (v) => (v ? `${numero(v)}` : '—'), total: (ls) => somaAds(ls, 'conversas') },
  { chave: 'custo_conversa', titulo: 'Custo por resultado', valor: (l) => l.custo_conversa, fmt: (v) => dinAds(v), total: (ls) => { const c = somaAds(ls, 'conversas'); return c ? somaAds(ls, 'gasto') / c : null; } },
  { chave: 'vendas_reais', titulo: 'Vendas reais', valor: (l) => l.vendas_reais, fmt: (v) => intAds(v), total: (ls) => somaAds(ls, 'vendas_reais') },
  { chave: 'faturamento_real', titulo: 'Faturamento real', valor: (l) => l.faturamento_real, fmt: (v) => (v ? din(v) : '—'), total: (ls) => somaAds(ls, 'faturamento_real') },
  { chave: 'custo_venda_real', titulo: 'Custo por venda', valor: (l) => l.custo_venda_real, fmt: (v) => dinAds(v), total: (ls) => { const n = somaAds(ls, 'vendas_reais'); return n ? (somaAds(ls, 'gasto') * (1 + 12.5 / 87.5)) / n : null; } },
  { chave: 'retorno_real', titulo: 'Retorno real', valor: (l) => l.retorno_real, fmt: (v) => (v == null ? '—' : `${n2(v)}x`), total: (ls) => { const g = somaAds(ls, 'gasto'); return g ? somaAds(ls, 'faturamento_real') / (g * (1 + 12.5 / 87.5)) : null; } },
  { chave: 'compras', titulo: 'Compras (Meta)', valor: (l) => l.compras, fmt: (v) => intAds(v), total: (ls) => somaAds(ls, 'compras') },
  { chave: 'custo_compra', titulo: 'Custo por compra', valor: (l) => l.custo_compra, fmt: (v) => dinAds(v), total: (ls) => { const c = somaAds(ls, 'compras'); return c ? somaAds(ls, 'gasto') / c : null; } },
  { chave: 'impressoes', titulo: 'Impressões', valor: (l) => l.impressoes, fmt: (v) => intAds(v), total: (ls) => somaAds(ls, 'impressoes') },
  { chave: 'alcance', titulo: 'Alcance', valor: (l) => l.alcance, fmt: (v) => intAds(v), total: () => null },
  { chave: 'frequencia', titulo: 'Frequência', valor: (l) => l.frequencia || null, fmt: (v) => n2(v), total: () => null },
  { chave: 'cpm', titulo: 'CPM', valor: (l) => l.cpm || null, fmt: (v) => dinAds(v), total: (ls) => { const i = somaAds(ls, 'impressoes'); return i ? (somaAds(ls, 'gasto') / i) * 1000 : null; } },
  { chave: 'cliques', titulo: 'Cliques no link', valor: (l) => l.cliques, fmt: (v) => intAds(v), total: (ls) => somaAds(ls, 'cliques') },
  { chave: 'ctr', titulo: 'CTR', valor: (l) => l.ctr || null, fmt: (v) => (v == null ? '—' : `${n2(v)}%`), total: (ls) => { const i = somaAds(ls, 'impressoes'); return i ? (somaAds(ls, 'cliques') / i) * 100 : null; } },
];

function periodoAds(p: string, hoje: string, outro: { de: string; ate: string }): [string, string] {
  if (p === 'hoje') return [hoje, hoje];
  if (p === 'ontem') { const o = somaDias(hoje, -1); return [o, o]; }
  if (p === '7d') return [somaDias(hoje, -7), somaDias(hoje, -1)];
  if (p === '30d') return [somaDias(hoje, -30), somaDias(hoje, -1)];
  if (p === 'mes') return [`${hoje.slice(0, 8)}01`, hoje];
  return [outro.de || hoje, outro.ate || hoje];
}

function AbaAds({ senha, onErro }: { senha: string; onErro: (e: unknown) => void }) {
  const hoje = hojeLocal();
  const [periodo, setPeriodo] = useState('hoje');
  const [outro, setOutro] = useState({ de: somaDias(hoje, -7), ate: hoje });
  const [nivel, setNivel] = useState<NivelAds>('campanhas');
  const [dados, setDados] = useState<DadosAds | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [busca, setBusca] = useState('');
  const [soComEntrega, setSoComEntrega] = useState(true);
  const [ordem, setOrdem] = useState<{ chave: string; desc: boolean }>({ chave: 'gasto', desc: true });
  const [selCamp, setSelCamp] = useState<Set<string>>(new Set());
  const [selConj, setSelConj] = useState<Set<string>>(new Set());
  const [desde, ate] = periodoAds(periodo, hoje, outro);

  const carregar = useCallback(async () => {
    setCarregando(true); setErro('');
    try { setDados(await chamar<DadosAds>(senha, { acao: 'gerenciador', desde, ate }, ADS_URL)); }
    catch (e) { const err = e as Error & { status?: number }; if (err.status === 401) onErro(e); else setErro(err.message); }
    finally { setCarregando(false); }
  }, [senha, desde, ate, onErro]);
  useEffect(() => { carregar(); }, [carregar]);

  const linhasNivel = useMemo(() => {
    if (!dados) return [] as AdsLinha[];
    let ls = nivel === 'campanhas' ? dados.campanhas : nivel === 'conjuntos' ? dados.conjuntos : dados.anuncios;
    if (nivel !== 'campanhas' && selCamp.size) ls = ls.filter((l) => selCamp.has(String(l.campanha_id)));
    if (nivel === 'anuncios' && selConj.size) ls = ls.filter((l) => selConj.has(String(l.conjunto_id)));
    if (soComEntrega) ls = ls.filter((l) => l.gasto > 0 || l.entrega === 'ACTIVE');
    const q = busca.trim().toLowerCase();
    if (q) ls = ls.filter((l) => l.nome.toLowerCase().includes(q));
    const col = COLS_ADS.find((c) => c.chave === ordem.chave);
    const val = (l: AdsLinha) => (ordem.chave === 'nome' ? 0 : col ? col.valor(l) ?? -1 : 0);
    return [...ls].sort((a, b) => ordem.chave === 'nome'
      ? (ordem.desc ? b.nome.localeCompare(a.nome) : a.nome.localeCompare(b.nome))
      : (ordem.desc ? val(b) - val(a) : val(a) - val(b)));
  }, [dados, nivel, selCamp, selConj, soComEntrega, busca, ordem]);

  const nomeCamp = useMemo(() => new Map((dados?.campanhas ?? []).map((c) => [c.id, c.nome] as [string, string])), [dados]);
  const nomeConj = useMemo(() => new Map((dados?.conjuntos ?? []).map((c) => [c.id, c.nome] as [string, string])), [dados]);
  const orcConj = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of dados?.conjuntos ?? []) if (s.campanha_id && s.orcamento_dia && s.entrega === 'ACTIVE') m.set(s.campanha_id, (m.get(s.campanha_id) ?? 0) + s.orcamento_dia);
    return m;
  }, [dados]);

  const tot = dados ? {
    gasto: somaAds(dados.campanhas, 'gasto'), conversas: somaAds(dados.campanhas, 'conversas'), compras: somaAds(dados.campanhas, 'compras'),
    vendas: dados.por_numero.reduce((s, n) => s + Number(n.vendas ?? 0), 0), fat: dados.por_numero.reduce((s, n) => s + Number(n.faturamento ?? 0), 0),
  } : null;
  const imposto = tot ? tot.gasto * (12.5 / 87.5) : 0;
  const ativas = dados?.campanhas.filter((c) => c.entrega === 'ACTIVE').length ?? 0;

  function alternar(set: Set<string>, id: string, fn: (s: Set<string>) => void) {
    const n = new Set(set); if (n.has(id)) n.delete(id); else n.add(id); fn(n);
  }
  function ordenar(chave: string) { setOrdem((o) => ({ chave, desc: o.chave === chave ? !o.desc : chave !== 'nome' })); }
  const seta = (chave: string) => (ordem.chave === chave ? (ordem.desc ? ' ▾' : ' ▴') : '');
  const selecionados = nivel === 'campanhas' ? selCamp : nivel === 'conjuntos' ? selConj : new Set<string>();

  return (
    <div className="wa-prompt">
      <div className="adm ads">
        <div className="ads-barra">
          <div className="ads-periodos">
            {[['hoje', 'Hoje'], ['ontem', 'Ontem'], ['7d', 'Últimos 7 dias'], ['30d', 'Últimos 30 dias'], ['mes', 'Este mês'], ['outro', 'Personalizado']].map(([k, t]) => (
              <button key={k} className={`wa-chip ${periodo === k ? 'ativo' : ''}`} onClick={() => setPeriodo(k)}>{t}</button>
            ))}
            {periodo === 'outro' && (
              <span className="ads-datas">
                <input type="date" value={outro.de} max={outro.ate} onChange={(e) => setOutro((o) => ({ ...o, de: e.target.value }))} />
                <input type="date" value={outro.ate} min={outro.de} max={hoje} onChange={(e) => setOutro((o) => ({ ...o, ate: e.target.value }))} />
              </span>
            )}
          </div>
          <button className="wa-botao-sec" disabled={carregando} onClick={carregar}>{carregando ? 'Atualizando…' : 'Atualizar'}</button>
        </div>
        <p className="dsp-nota">{desde === ate ? dataCurta(desde) : `${dataCurta(desde)} a ${dataCurta(ate)}`} · dados direto da conta de anúncios (só leitura). Resultado = conversas iniciadas no WhatsApp. Vendas reais = vendas confirmadas no painel de leads que clicaram naquele anúncio; custo por venda e retorno real já contam o imposto da Meta.</p>

        {erro && <div className="wa-prompt-msg erro">{erro}</div>}
        {!dados && !erro && <div className="wa-carregando">Carregando a conta de anúncios…</div>}

        {dados && tot && (
          <>
            <div className="adm-resumo fin-cards">
              <div className="adm-card"><span>Valor usado</span><strong>{din(tot.gasto)}</strong><small>+ imposto Meta {din(imposto)} = {din(tot.gasto + imposto)} · {ativas} campanhas ativas</small></div>
              <div className="adm-card"><span>Conversas iniciadas</span><strong>{numero(tot.conversas)}</strong><small>{tot.conversas ? `${din(tot.gasto / tot.conversas)} por conversa` : 'nenhuma'}</small></div>
              <div className="adm-card"><span>Vendas reais (WhatsApp)</span><strong>{numero(tot.vendas)}</strong><small>{din(tot.fat)} · {tot.conversas ? `${pct(tot.vendas / tot.conversas)} das conversas` : ''}</small></div>
              <div className="adm-card"><span>Retorno real</span><strong className={tot.fat >= tot.gasto + imposto ? 'fin-pos' : 'fin-neg'}>{tot.gasto ? `${n2(tot.fat / (tot.gasto + imposto))}x` : '—'}</strong><small>{tot.vendas ? `${din((tot.gasto + imposto) / tot.vendas)} de anúncio por venda` : 'faturamento ÷ anúncios com imposto'}</small></div>
              <div className="adm-card"><span>Compras vistas pela Meta</span><strong>{numero(tot.compras)}</strong><small>eventos de compra que chegaram na Meta</small></div>
            </div>

            <div className="ads-niveis">
              <button className={nivel === 'campanhas' ? 'ativo' : ''} onClick={() => setNivel('campanhas')}>Campanhas{selCamp.size ? <i>{selCamp.size} selecionada{selCamp.size > 1 ? 's' : ''}</i> : null}</button>
              <button className={nivel === 'conjuntos' ? 'ativo' : ''} onClick={() => setNivel('conjuntos')}>Conjuntos de anúncios{selCamp.size ? <small> de {selCamp.size} campanha{selCamp.size > 1 ? 's' : ''}</small> : null}{selConj.size ? <i>{selConj.size}</i> : null}</button>
              <button className={nivel === 'anuncios' ? 'ativo' : ''} onClick={() => setNivel('anuncios')}>Anúncios{selConj.size ? <small> de {selConj.size} conjunto{selConj.size > 1 ? 's' : ''}</small> : selCamp.size ? <small> de {selCamp.size} campanha{selCamp.size > 1 ? 's' : ''}</small> : null}</button>
            </div>
            <div className="ads-filtros">
              <input className="ads-busca" placeholder="Pesquisar por nome" value={busca} onChange={(e) => setBusca(e.target.value)} />
              <label className="ads-check"><input type="checkbox" checked={soComEntrega} onChange={(e) => setSoComEntrega(e.target.checked)} /> Só com veiculação no período</label>
              {(selCamp.size > 0 || selConj.size > 0) && <button className="wa-link" onClick={() => { setSelCamp(new Set()); setSelConj(new Set()); }}>Limpar seleção</button>}
            </div>

            <div className="fin-tabela-rolagem">
              <table className="adm-tabela ads-tabela">
                <thead>
                  <tr>
                    {nivel !== 'anuncios' && <th className="ads-sel" />}
                    <th className="ads-nome" onClick={() => ordenar('nome')}>{nivel === 'campanhas' ? 'Campanha' : nivel === 'conjuntos' ? 'Conjunto de anúncios' : 'Anúncio'}{seta('nome')}</th>
                    <th className="ads-esq">Veiculação</th>
                    {nivel !== 'anuncios' && <th>Orçamento</th>}
                    {COLS_ADS.map((c) => <th key={c.chave} onClick={() => ordenar(c.chave)}>{c.titulo}{seta(c.chave)}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {linhasNivel.map((l) => {
                    const [ent, cls] = ENTREGA_ADS[l.entrega] ?? [l.entrega, 'off'];
                    const orc = l.orcamento_dia ?? (nivel === 'campanhas' ? orcConj.get(l.id) ?? null : null);
                    return (
                      <tr key={l.id} className={selecionados.has(l.id) ? 'sel' : ''}>
                        {nivel !== 'anuncios' && (
                          <td className="ads-sel"><input type="checkbox" checked={selecionados.has(l.id)} onChange={() => (nivel === 'campanhas' ? alternar(selCamp, l.id, setSelCamp) : alternar(selConj, l.id, setSelConj))} /></td>
                        )}
                        <td className="ads-nome">
                          <span className={`ads-chave ${l.status === 'ACTIVE' ? 'on' : ''}`} title={l.status === 'ACTIVE' ? 'Ligada' : 'Desligada'} />
                          {l.miniatura && <img className="ads-mini" src={l.miniatura} alt="" />}
                          <span className="ads-nome-txt">
                            <button className="wa-link" onClick={() => {
                              if (nivel === 'campanhas') { setSelCamp(new Set([l.id])); setSelConj(new Set()); setNivel('conjuntos'); }
                              else if (nivel === 'conjuntos') { setSelConj(new Set([l.id])); setNivel('anuncios'); }
                            }}>{l.nome}</button>
                            <small>
                              {nivel === 'campanhas' ? (l.numero?.rotulo ? `${l.numero.rotulo} · ` : l.numero ? `final ${l.numero.final} (fora do painel) · ` : '') : ''}
                              {nivel !== 'campanhas' ? `${nomeCamp.get(String(l.campanha_id)) ?? ''}${nivel === 'anuncios' && l.conjunto_id ? ` › ${nomeConj.get(String(l.conjunto_id)) ?? ''}` : ''}` : ''}
                            </small>
                          </span>
                        </td>
                        <td className="ads-esq"><span className={`ads-entrega ${cls}`}>{ent}</span></td>
                        {nivel !== 'anuncios' && <td>{orc ? `${din(orc)}/dia` : l.orcamento_total ? `${din(l.orcamento_total)} total` : nivel === 'campanhas' ? 'No conjunto' : '—'}</td>}
                        {COLS_ADS.map((c) => {
                          const v = c.valor(l);
                          const cor = c.chave === 'retorno_real' && v != null ? (v >= 1 ? 'fin-pos' : 'fin-neg') : c.chave === 'vendas_reais' || c.chave === 'faturamento_real' ? 'ads-real' : '';
                          return <td key={c.chave} className={cor}>{c.fmt(v, l)}</td>;
                        })}
                      </tr>
                    );
                  })}
                  {!linhasNivel.length && <tr><td colSpan={COLS_ADS.length + 4} className="ads-vazio">Nada com veiculação neste período.</td></tr>}
                </tbody>
                {linhasNivel.length > 0 && (
                  <tfoot>
                    <tr>
                      {nivel !== 'anuncios' && <td />}
                      <td className="ads-nome">Resultados de {linhasNivel.length} {nivel === 'campanhas' ? 'campanhas' : nivel === 'conjuntos' ? 'conjuntos' : 'anúncios'}</td>
                      <td />
                      {nivel !== 'anuncios' && <td />}
                      {COLS_ADS.map((c) => <td key={c.chave}>{c.total ? c.fmt(c.total(linhasNivel), linhasNivel[0]) : ''}</td>)}
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>

            <section className="adm-bloco">
              <h3>Retorno real por número</h3>
              <p className="dsp-nota">Soma das campanhas de cada número (pelo final do número no nome da campanha) cruzada com as vendas reais desse número no período. Custo com o imposto da Meta de {String(dados.imposto_pct).replace('.', ',')}% do depósito.</p>
              <div className="fin-tabela-rolagem">
                <table className="adm-tabela fin-tabela">
                  <thead><tr><th>Número</th><th>Campanhas</th><th>Valor usado</th><th>Com imposto</th><th>Conversas</th><th>Vendas</th><th>Conversão</th><th>Faturamento</th><th>Custo por venda</th><th>Retorno</th></tr></thead>
                  <tbody>
                    {[...dados.por_numero].sort((x, y) => {
                      // Inner 1, Inner 2, ... em ordem; números fora do painel no fim
                      const nx = x.numero_id ? Number(x.rotulo.match(/\d+/)?.[0] ?? 999) : 1000;
                      const ny = y.numero_id ? Number(y.rotulo.match(/\d+/)?.[0] ?? 999) : 1000;
                      return nx - ny || x.rotulo.localeCompare(y.rotulo);
                    }).map((n) => (
                      <tr key={n.numero_id ?? n.rotulo}>
                        <td><b>{n.rotulo}</b></td><td>{n.campanhas}</td><td>{din(n.gasto)}</td><td>{din(n.gasto_com_imposto)}</td><td>{numero(n.conversas)}</td>
                        <td>{n.vendas ?? '—'}</td><td>{n.conversao != null ? pct(n.conversao) : '—'}</td><td>{n.faturamento != null ? din(n.faturamento) : '—'}</td>
                        <td>{dinAds(n.custo_venda)}</td>
                        <td className={n.roas == null ? '' : n.roas >= 1 ? 'fin-pos' : 'fin-neg'}>{n.roas != null ? `${n2(n.roas)}x` : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}

/* ===== Faturamento separado por projeto (mesma chave Pix para todos) ===== */
// Cada número pertence a um projeto, definido pela estratégia dele (aba Estratégias).
// Projeto novo: acrescente uma linha aqui. Número sem regra e loja do site contam como Inner.
const PROJETOS: { nome: string; regra: RegExp }[] = [{ nome: 'Terço Guiado', regra: /ter[cç]o/i }];
const PROJETO_PADRAO = 'Inner';
function projetoDaEstrategia(estrategia: string | null | undefined) {
  return PROJETOS.find((p) => p.regra.test(estrategia ?? ''))?.nome ?? PROJETO_PADRAO;
}
function FaturamentoProjetos({ vendas, roi }: { vendas: VendaCom[]; roi: DadosRoi | null }) {
  // Sem a lista de números não dá para saber o projeto: melhor avisar do que mostrar tudo como Inner
  if (!roi) return <section className="adm-bloco"><h3>Faturamento por projeto</h3><p className="dsp-nota">Não consegui carregar os números agora. Toque em Atualizar.</p></section>;
  const projeto = new Map(roi.numeros.map((n) => [n.numero_id, projetoDaEstrategia(n.estrategia)]));
  const linhas = new Map([PROJETO_PADRAO, ...PROJETOS.map((p) => p.nome)].map((nome) => [nome, { nome, fat: 0, vendas: 0, ads: 0 }]));
  for (const v of vendas) {
    const l = linhas.get((v.numero_id && projeto.get(v.numero_id)) || PROJETO_PADRAO)!;
    l.fat += Number(v.valor); l.vendas += Number(v.vendas);
  }
  let adsSemNumero = 0;
  for (const n of roi.numeros) {
    if (n.numero_id === '') adsSemNumero += Number(n.gasto_trafego);
    else linhas.get(projeto.get(n.numero_id)!)!.ads += Number(n.gasto_trafego);
  }
  const lista = [...linhas.values()];
  const fat = lista.reduce((a, l) => a + l.fat, 0);
  const qtd = lista.reduce((a, l) => a + l.vendas, 0);
  const ads = lista.reduce((a, l) => a + l.ads, 0) + adsSemNumero;
  return (
    <section className="adm-bloco">
      <h3>Faturamento por projeto</h3>
      <div className="fin-tabela-rolagem">
        <table className="adm-tabela">
          <thead><tr><th>Projeto</th><th>Faturamento</th><th>Vendas</th><th>Ticket médio</th><th>Anúncios</th></tr></thead>
          <tbody>
            {lista.map((l) => (
              <tr key={l.nome}><td><b>{l.nome}</b></td><td className="fin-pos">{din(l.fat)}</td><td>{numero(l.vendas)}</td><td>{l.vendas ? din(l.fat / l.vendas) : ''}</td><td>{din(l.ads)}</td></tr>
            ))}
            {adsSemNumero > 0 && <tr><td>Anúncios sem número</td><td></td><td></td><td></td><td>{din(adsSemNumero)}</td></tr>}
          </tbody>
          <tfoot><tr><td>Total</td><td>{din(fat)}</td><td>{numero(qtd)}</td><td></td><td>{din(ads)}</td></tr></tfoot>
        </table>
      </div>
      <p className="dsp-nota">
        Soma as vendas registradas no sistema (WhatsApp e loja). Faturamento lançado à mão não entra aqui, porque não tem projeto.
        {adsSemNumero > 0 ? ' Os anúncios sem número ainda não foram atribuídos a nenhum projeto.' : ''}
      </p>
    </section>
  );
}

function AbaFinanceiro({ senha, onErro }: { senha: string; onErro: (e: unknown) => void }) {
  const [periodo, setPeriodo] = useState<Periodo>('7');
  const [outro, setOutro] = useState({ de: '', ate: '' });
  const [dados, setDados] = useState<DadosFin | null>(null);
  const [vendasAuto, setVendasAuto] = useState<VendaCom[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [form, setForm] = useState<null | { tipo: TipoLanc; de: string; ate: string; valor: string; vendas: string; descricao: string; numero_id: string }>(null);
  const [roi, setRoi] = useState<DadosRoi | null>(null);
  const [sincronizando, setSincronizando] = useState(false);
  const papelFin = usePapel();
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);

  const hoje = dados?.hoje ?? hojeLocal();
  const [ini, fim] = intervalo(periodo, hoje, outro);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro('');
    try {
      const [fin, com, ro] = await Promise.all([
        chamar<DadosFin>(senha, { acao: 'financeiro', inicio: ini, fim }),
        chamar<DadosCom>(senha, { acao: 'comercial', inicio: ini, fim }).catch(() => null),
        chamar<DadosRoi>(senha, { acao: 'roi', inicio: ini, fim }, ESTRATEGIAS_URL).catch(() => null),
      ]);
      setDados(fin);
      setVendasAuto(com?.vendas ?? []);
      setRoi(ro);
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e);
      else setErro(err.message);
    } finally {
      setCarregando(false);
    }
  }, [senha, ini, fim, onErro]);
  useEffect(() => { carregar(); }, [carregar]);

  /* Monta os números dia a dia. Lançamentos de vários dias são divididos igualmente entre eles. */
  const calc = useMemo(() => {
    if (!dados) return null;
    const cot = Number(dados.config.cotacao_dolar ?? '5.5') || 5.5;
    const pe = Number(dados.config.preco_openai_entrada_usd ?? '0.25');
    const pc = Number(dados.config.preco_openai_cache_usd ?? '0.025');
    const ps = Number(dados.config.preco_openai_saida_usd ?? '2');
    const fatorMeta = (dados.meta.moeda ?? 'USD') === 'BRL' ? 1 : cot;
    const limite = fim < dados.hoje ? fim : dados.hoje;
    const dias = ini <= limite ? listaDias(ini, limite) : [];
    const mapa = new Map<string, DiaFin>(dias.map((d) => [d, { dia: d, fat: 0, vendas: 0, ads: 0, imp: 0, ent: 0, cont: 0, meta: 0, ia: 0, temFat: false, temAds: false, fatAuto: false }]));
    for (const u of dados.uso) {
      const x = mapa.get(u.dia);
      if (!x) continue;
      const semCache = Math.max(0, Number(u.tokens_entrada) - Number(u.tokens_cache));
      x.ia = ((semCache * pe + Number(u.tokens_cache) * pc + Number(u.tokens_saida) * ps) / 1e6) * cot;
    }
    // Fornecedor (pedidos enviados + brindes) e contingência vêm direto do sistema
    for (const cd of dados.custos_dia ?? []) {
      const x = mapa.get(cd.dia);
      if (!x) continue;
      x.ent = Number(cd.fornecedor ?? 0) + Number(cd.brindes ?? 0);
      x.cont = Number(cd.contingencia ?? 0);
    }
    for (const [d, m] of Object.entries(dados.meta.dias ?? {})) {
      const x = mapa.get(d);
      if (x) x.meta = Number(m.custo ?? 0) * fatorMeta;
    }
    const cobertosFat = new Set<string>();
    const cobertosAds = new Set<string>();
    for (const l of dados.lancamentos) {
      if (l.tipo === 'entrega') continue; // custo do fornecedor agora é automático
      const n = nDias(l.inicio, l.fim);
      const porDia = Number(l.valor) / n;
      const vendasDia = (l.vendas ?? 0) / n;
      for (const d of listaDias(l.inicio, l.fim)) {
        (l.tipo === 'faturamento' ? cobertosFat : cobertosAds).add(d);
        const x = mapa.get(d);
        if (!x) continue;
        if (l.tipo === 'faturamento') { x.fat += porDia; x.vendas += vendasDia; x.temFat = true; }
        else {
          x.ads += porDia; x.temAds = true;
          // Só o gasto puxado da API vem sem o imposto; lançamento à mão já é o valor depositado
          if (l.descricao === 'Meta Ads (automático)') x.imp += porDia * IMPOSTO_META_ADS;
        }
      }
    }
    // Dias sem faturamento lançado à mão usam as vendas registradas no sistema (valor da conversão + loja)
    let fatAuto = 0;
    for (const v of vendasAuto) {
      const x = mapa.get(v.dia);
      if (!x || x.temFat) continue;
      x.fat += Number(v.valor); x.vendas += v.vendas; x.fatAuto = true;
      fatAuto += Number(v.valor);
      cobertosFat.add(v.dia);
    }
    const linhas = dias.map((d) => mapa.get(d)!);
    const t = linhas.reduce((a, x) => ({
      fat: a.fat + x.fat, vendas: a.vendas + x.vendas, ads: a.ads + x.ads, imp: a.imp + x.imp, ent: a.ent + x.ent, cont: a.cont + x.cont, meta: a.meta + x.meta, ia: a.ia + x.ia,
    }), { fat: 0, vendas: 0, ads: 0, imp: 0, ent: 0, cont: 0, meta: 0, ia: 0 });
    const auto = t.meta + t.ia;
    const lucro = t.fat - t.ads - t.imp - t.ent - t.cont - auto;
    const semFat = dias.filter((d) => !cobertosFat.has(d));
    const semAds = dias.filter((d) => !cobertosAds.has(d));
    return {
      linhas: [...linhas].reverse(), t, auto, lucro, semFat, semAds, fatAuto,
      lacunaFat: primeiraLacuna(dias, cobertosFat), lacunaAds: primeiraLacuna(dias, cobertosAds),
      maiorDia: Math.max(1, ...linhas.map((x) => Math.max(x.fat, x.ads + x.imp + x.ent + x.cont + x.meta + x.ia))),
    };
  }, [dados, ini, fim, vendasAuto]);

  const numerosRoi = (roi?.numeros ?? []).filter((n) => n.numero_id !== '');
  const numeroDoGasto = new Map((roi?.gastos ?? []).map((g) => [g.id, g.numero_id] as [number, string | null]));
  async function mudarNumeroGasto(id: number, numero_id: string) {
    try { await chamar(senha, { acao: 'gasto_numero', id, numero_id }, ESTRATEGIAS_URL); carregar(); } catch (e) { setMsg({ tipo: 'erro', texto: (e as Error).message }); }
  }
  async function sincronizarCustos() {
    setSincronizando(true);
    try { await chamar(senha, { acao: 'custos_sincronizar' }, ESTRATEGIAS_URL); await carregar(); } catch (e) { setMsg({ tipo: 'erro', texto: (e as Error).message }); } finally { setSincronizando(false); }
  }

  function abrirForm(tipo: TipoLanc, de?: string, ate?: string) {
    const ult = dados?.ultimo[tipo] ?? null;
    const proximo = ult && ult < hoje ? somaDias(ult, 1) : hoje;
    setForm((f) => ({ tipo, de: de ?? proximo, ate: ate ?? hoje, valor: '', vendas: '', descricao: '', numero_id: f?.numero_id ?? numerosRoi[0]?.numero_id ?? '' }));
    setMsg(null);
  }

  const valorForm = form ? lerValor(form.valor) : null;
  const diasForm = form && form.de && form.ate && form.de <= form.ate ? nDias(form.de, form.ate) : 0;
  const sobreposto = form && dados
    ? dados.lancamentos.find((l) => l.tipo === form.tipo && l.inicio <= form.ate && l.fim >= form.de)
    : undefined;

  async function salvar() {
    if (!form) return;
    if (valorForm === null) { setMsg({ tipo: 'erro', texto: 'Digite o valor. Ex.: 1.250,90' }); return; }
    if (!diasForm) { setMsg({ tipo: 'erro', texto: 'Confira as datas.' }); return; }
    setSalvando(true);
    setMsg(null);
    try {
      if (form.tipo === 'ads') {
        // Anúncio vai com o número: é o que alimenta o retorno por número
        await chamar(senha, { acao: 'gasto_salvar', numero_id: form.numero_id, inicio: form.de, fim: form.ate, valor: valorForm, descricao: form.descricao }, ESTRATEGIAS_URL);
      } else {
        await chamar(senha, {
          acao: 'lancamento_salvar', tipo: form.tipo, inicio: form.de, fim: form.ate, valor: valorForm,
          vendas: form.tipo === 'faturamento' && form.vendas.trim() ? Number(form.vendas.replace(/\D/g, '')) : null,
          descricao: form.descricao,
        });
      }
      setMsg({ tipo: 'ok', texto: `${NOME_LANC[form.tipo]} de ${din(valorForm)} lançado (${periodoTexto(form.de, form.ate)}).` });
      setForm(null);
      carregar();
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e);
      else setMsg({ tipo: 'erro', texto: err.message });
    } finally {
      setSalvando(false);
    }
  }

  async function apagar(l: Lancamento) {
    if (!window.confirm(`Apagar o lançamento de ${din(Number(l.valor))} (${periodoTexto(l.inicio, l.fim)})?`)) return;
    try {
      await chamar(senha, { acao: 'lancamento_apagar', id: l.id });
      carregar();
    } catch (e) {
      onErro(e);
    }
  }

  const c = calc;
  const roas = c && c.t.ads > 0 ? c.t.fat / c.t.ads : null;
  const ticket = c && c.t.vendas > 0 ? c.t.fat / c.t.vendas : null;
  const cpv = c && c.t.vendas > 0 ? (c.t.ads + c.t.imp + c.t.ent + c.t.cont + c.auto) / c.t.vendas : null;
  const margem = c && c.t.fat > 0 ? c.lucro / c.t.fat : null;
  const ultFat = dados?.ultimo.faturamento;
  const ultAds = dados?.ultimo.ads;

  return (
    <div className="wa-prompt">
      <div className="adm">
        <div className="adm-topo">
          <div>
            <h2>Financeiro</h2>
            <p>Tudo que entrou e saiu. Só os anúncios (por número) são lançados aqui. Faturamento entra sozinho pelas vendas confirmadas; se você lançar à mão para conferir, o lançamento vale no lugar. Fornecedor (pedidos enviados), mensagens da Meta e IA (tokens) entram sozinhos. Contingência vem dos gastos lançados na aba Contingência. No fim, o retorno de cada número e o lucro de cada pacote.</p>
          </div>
          <button className="wa-botao-sec" onClick={carregar} disabled={carregando}>{carregando ? 'Atualizando…' : 'Atualizar'}</button>
        </div>

        <div className="fin-periodos">
          {PERIODOS.map((p) => (
            <button key={p.id} className={`wa-chip ${periodo === p.id ? 'ativo' : ''}`}
              onClick={() => { setPeriodo(p.id); if (p.id === 'outro' && !outro.de) setOutro({ de: somaDias(hoje, -4), ate: hoje }); }}>
              {p.nome}
            </button>
          ))}
        </div>
        {periodo === 'outro' && (
          <div className="fin-datas">
            <label><span>De</span><input type="date" value={outro.de} max={hoje} onChange={(e) => setOutro((o) => ({ ...o, de: e.target.value }))} /></label>
            <label><span>Até</span><input type="date" value={outro.ate} max={hoje} onChange={(e) => setOutro((o) => ({ ...o, ate: e.target.value }))} /></label>
          </div>
        )}

        {erro && <div className="wa-prompt-msg erro">{erro}</div>}

        <RepasseSexta senha={senha} onErro={onErro} />

        {/* Lançar */}
        <section className="adm-bloco">
          <div className="fin-lancar-topo">
            <h3>Lançar</h3>
            <div className="fin-ultimos">
              <span>Último faturamento: <b>{ultFat ? dataCurta(ultFat) : 'nenhum'}</b></span>
              <span>Último gasto com anúncios: <b>{ultAds ? dataCurta(ultAds) : 'nenhum'}</b></span>
            </div>
          </div>
          {!form ? (
            <div className="fin-botoes">
              <button className="wa-botao-pri" onClick={() => abrirForm('faturamento')}>+ Faturamento</button>
              <button className="wa-botao-sec" onClick={() => abrirForm('ads')}>+ Gasto com anúncios</button>
            </div>
          ) : (
            <form className="fin-form" onSubmit={(e) => { e.preventDefault(); salvar(); }}>
              <div className="fin-tipo">
                <button type="button" className={form.tipo === 'faturamento' ? 'ativo' : ''} onClick={() => abrirForm('faturamento', form.de, form.ate)}>Faturamento</button>
                <button type="button" className={form.tipo === 'ads' ? 'ativo' : ''} onClick={() => abrirForm('ads', form.de, form.ate)}>Gasto com anúncios</button>
              </div>

              <div className="fin-atalhos">
                <span>Período:</span>
                <button type="button" className="wa-chip" onClick={() => setForm({ ...form, de: hoje, ate: hoje })}>Hoje</button>
                <button type="button" className="wa-chip" onClick={() => setForm({ ...form, de: somaDias(hoje, -1), ate: somaDias(hoje, -1) })}>Ontem</button>
                {(() => {
                  const u = dados?.ultimo[form.tipo];
                  return u && u < somaDias(hoje, -1) ? (
                    <button type="button" className="wa-chip" onClick={() => setForm({ ...form, de: somaDias(u, 1), ate: hoje })}>
                      Desde o último lançamento ({dataCurta(somaDias(u, 1))} a hoje)
                    </button>
                  ) : null;
                })()}
                <button type="button" className="wa-chip" onClick={() => setForm({ ...form, de: somaDias(hoje, -4), ate: hoje })}>Últimos 5 dias</button>
              </div>

              <div className="dsp-campos fin-campos">
                <label><span>De</span><input type="date" value={form.de} max={hoje} onChange={(e) => setForm({ ...form, de: e.target.value })} /></label>
                <label><span>Até</span><input type="date" value={form.ate} max={hoje} onChange={(e) => setForm({ ...form, ate: e.target.value })} /></label>
                <label>
                  <span>{form.tipo === 'faturamento' ? 'Valor que entrou (total do período)' : form.tipo === 'ads' ? 'Valor gasto em anúncios (total do período)' : 'Custo para entregar os serviços (total do período)'}</span>
                  <input inputMode="decimal" placeholder="R$ 0,00" value={form.valor} onChange={(e) => setForm({ ...form, valor: e.target.value })} autoFocus />
                </label>
                {form.tipo === 'ads' && numerosRoi.length > 0 && (
                  <label>
                    <span>De qual número</span>
                    <select value={form.numero_id} onChange={(e) => setForm({ ...form, numero_id: e.target.value })}>
                      {numerosRoi.map((n) => <option key={n.numero_id} value={n.numero_id}>{n.rotulo}</option>)}
                      <option value="">Geral (sem número)</option>
                    </select>
                  </label>
                )}
                {form.tipo === 'faturamento' && (
                  <label>
                    <span>Quantidade de vendas (opcional)</span>
                    <input inputMode="numeric" placeholder="0" value={form.vendas} onChange={(e) => setForm({ ...form, vendas: e.target.value.replace(/\D/g, '') })} />
                  </label>
                )}
                <label className="fin-obs">
                  <span>Observação (opcional)</span>
                  <input maxLength={300} placeholder={form.tipo === 'ads' ? 'Ex.: campanha engajamento' : form.tipo === 'entrega' ? 'Ex.: recarga no fornecedor de seguidores' : 'Ex.: vendas pelo WhatsApp'} value={form.descricao}
                    onChange={(e) => setForm({ ...form, descricao: e.target.value })} />
                </label>
              </div>

              {diasForm > 0 && valorForm !== null && (
                <p className="dsp-nota">
                  {din(valorForm)} {diasForm > 1 ? `em ${diasForm} dias (${periodoTexto(form.de, form.ate)}). Nos números por dia entra cerca de ${din(valorForm / diasForm)} por dia.` : `em ${dataCurta(form.de)}.`}
                </p>
              )}
              {sobreposto && (
                <div className="wa-prompt-msg erro">
                  Já existe um lançamento de {NOME_LANC[form.tipo].toLowerCase()} em {periodoTexto(sobreposto.inicio, sobreposto.fim)} ({din(Number(sobreposto.valor))}). Se salvar, os dois valores vão somar.
                </div>
              )}
              {msg?.tipo === 'erro' && <div className="wa-prompt-msg erro">{msg.texto}</div>}
              <div className="wa-prompt-acoes">
                <button type="button" className="wa-botao-sec" onClick={() => setForm(null)} disabled={salvando}>Cancelar</button>
                <button type="submit" className="wa-botao-pri" disabled={salvando || valorForm === null || !diasForm}>{salvando ? 'Salvando…' : 'Salvar lançamento'}</button>
              </div>
            </form>
          )}
          {msg?.tipo === 'ok' && !form && <div className="wa-prompt-msg ok">{msg.texto}</div>}
        </section>

        {!c ? (
          <div className="wa-carregando">Calculando…</div>
        ) : (
          <>
            {(c.lacunaFat || c.lacunaAds) && (
              <div className="fin-alerta">
                {c.lacunaFat && (
                  <div>
                    <span>Sem faturamento lançado em <b>{c.semFat.length} {c.semFat.length === 1 ? 'dia' : 'dias'}</b> deste período{c.semFat.length <= 6 ? ` (${c.semFat.map(dataCurta).join(', ')})` : ''}.</span>
                    <button className="wa-link" onClick={() => abrirForm('faturamento', c.lacunaFat![0], c.lacunaFat![1])}>Lançar {periodoTexto(c.lacunaFat[0], c.lacunaFat[1])}</button>
                  </div>
                )}
                {c.lacunaAds && (
                  <div>
                    <span>Sem gasto com anúncios lançado em <b>{c.semAds.length} {c.semAds.length === 1 ? 'dia' : 'dias'}</b>.</span>
                    <button className="wa-link" onClick={() => abrirForm('ads', c.lacunaAds![0], c.lacunaAds![1])}>Lançar {periodoTexto(c.lacunaAds[0], c.lacunaAds[1])}</button>
                  </div>
                )}
              </div>
            )}

            <div className="adm-resumo fin-cards">
              <div className="adm-card">
                <span>Faturamento</span><strong className="fin-pos">{din(c.t.fat)}</strong>
                <small>{c.t.vendas > 0 ? `${numero(Math.round(c.t.vendas))} vendas · ticket ${din(ticket!)}` : 'sem vendas informadas'}{c.fatAuto > 0 ? ` · ${din(c.fatAuto)} vindo das vendas do sistema` : ''}</small>
              </div>
              <div className="adm-card">
                <span>Anúncios</span><strong>{din(c.t.ads)}</strong>
                <small>{roas !== null ? `ROAS ${roas.toFixed(2).replace('.', ',')} (cada R$ 1 voltou ${din(roas)})` : 'sem gasto lançado'}</small>
              </div>
              <div className="adm-card">
                <span>Imposto Meta</span><strong>{din(c.t.imp)}</strong>
                <small>{c.t.ads > 0 ? `12,5% de cada depósito · anúncios com imposto ${din(c.t.ads + c.t.imp)}` : 'sobre o gasto com anúncios'}</small>
              </div>
              <div className="adm-card">
                <span>Fornecedor</span><strong>{din(c.t.ent)}</strong>
                <small>{c.t.fat > 0 && c.t.ent > 0 ? `${((c.t.ent / c.t.fat) * 100).toFixed(0)}% do faturamento · automático` : 'pedidos enviados ao fornecedor, automático'}</small>
              </div>
              <div className="adm-card">
                <span>Mensagens e IA</span><strong>{din(c.auto)}</strong>
                <small>Mensagens {din(c.t.meta)} · IA {din(c.t.ia)}</small>
              </div>
              <div className="adm-card">
                <span>Contingência</span><strong>{din(c.t.cont)}</strong>
                <small>gastos lançados na aba Contingência</small>
              </div>
              <div className="adm-card">
                <span>Lucro</span><strong className={c.lucro >= 0 ? 'fin-pos' : 'fin-neg'}>{din(c.lucro)}</strong>
                <small>{margem !== null ? `margem ${(margem * 100).toFixed(0)}%` : 'faturamento menos todos os custos'}{cpv !== null ? ` · custo por venda ${din(cpv)}` : ''}</small>
              </div>
            </div>

            <FaturamentoProjetos vendas={vendasAuto} roi={roi} />

            <section className="adm-bloco">
              <h3>Dia a dia</h3>
              <div className="fin-tabela-rolagem">
                <table className="adm-tabela fin-tabela">
                  <thead>
                    <tr><th>Dia</th><th>Faturamento</th><th>Vendas</th><th>Anúncios</th><th>Imposto Meta</th><th>Fornecedor</th><th>Contingência</th><th>Mensagens</th><th>IA</th><th>Lucro</th></tr>
                  </thead>
                  <tbody>
                    {c.linhas.map((x) => {
                      const lucro = x.fat - x.ads - x.imp - x.ent - x.cont - x.meta - x.ia;
                      return (
                        <tr key={x.dia}>
                          <td><b>{dataCurta(x.dia)}</b> <span className="fin-semana">{diaSemanaCurto(x.dia)}</span></td>
                          <td>{x.temFat ? din(x.fat) : x.fatAuto ? <>{din(x.fat)} <i className="fin-auto" title="Vendas registradas no sistema (valor da conversão aprovado no chat e pedidos pagos na loja)">auto</i></> : <span className="fin-falta">não lançado</span>}
                            <i className="fin-barra" style={{ width: `${(x.fat / c.maiorDia) * 100}%` }} /></td>
                          <td>{(x.temFat || x.fatAuto) && x.vendas ? (Number.isInteger(Math.round(x.vendas * 10) / 10) ? numero(x.vendas) : `≈ ${x.vendas.toFixed(1).replace('.', ',')}`) : ''}</td>
                          <td>{x.temAds ? din(x.ads) : <span className="fin-falta">não lançado</span>}</td>
                          <td>{x.imp ? din(x.imp) : ''}</td>
                          <td>{din(x.ent)}</td>
                          <td>{din(x.cont)}</td>
                          <td>{din(x.meta)}</td>
                          <td>{din(x.ia)}</td>
                          <td className={lucro >= 0 ? 'fin-pos' : 'fin-neg'}>{din(lucro)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td>Total</td><td>{din(c.t.fat)}</td><td>{c.t.vendas ? numero(c.t.vendas) : ''}</td><td>{din(c.t.ads)}</td><td>{din(c.t.imp)}</td><td>{din(c.t.ent)}</td><td>{din(c.t.cont)}</td>
                      <td>{din(c.t.meta)}</td><td>{din(c.t.ia)}</td><td className={c.lucro >= 0 ? 'fin-pos' : 'fin-neg'}>{din(c.lucro)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <p className="dsp-nota">
                Lançamentos de vários dias são divididos igualmente entre os dias. O custo das mensagens vem da Meta e pode demorar algumas horas para aparecer.
                Valores em dólar convertidos a R$ {(Number(dados?.config.cotacao_dolar ?? '5.5')).toFixed(2).replace('.', ',')} (ajustável no Adm).
                {dados && !dados.meta.ok ? ` Não consegui ler os custos da Meta agora: ${dados.meta.erro}` : ''}
              </p>
            </section>

            <section className="adm-bloco">
              <h3>Lançamentos do período</h3>
              {dados!.lancamentos.length === 0 ? (
                <p className="dsp-nota">Nenhum lançamento neste período.</p>
              ) : (
                <div className="fin-lista">
                  {dados!.lancamentos.map((l) => (
                    <div key={l.id} className="fin-lanc">
                      <i className={`fin-tag ${l.tipo}`}>{l.tipo === 'faturamento' ? 'Faturamento' : l.tipo === 'ads' ? 'Anúncios' : 'Entrega'}</i>
                      <div className="fin-lanc-corpo">
                        <b>{din(Number(l.valor))}</b>
                        <span>
                          {periodoTexto(l.inicio, l.fim)}{l.inicio !== l.fim ? ` (${nDias(l.inicio, l.fim)} dias)` : ''}
                          {l.vendas ? ` · ${l.vendas} vendas` : ''}{l.descricao ? ` · ${l.descricao}` : ''}
                        </span>
                      </div>
                      {l.tipo === 'ads' && numerosRoi.length > 0 && (
                        papelFin === 'espectador' ? <i className="wa-tag-numero">{numerosRoi.find((n) => n.numero_id === numeroDoGasto.get(l.id))?.rotulo ?? 'Sem número'}</i> : (
                          <select className={`fin-num ${numeroDoGasto.get(l.id) ? '' : 'roi-sem-numero'}`} value={numeroDoGasto.get(l.id) ?? ''} aria-label="Número deste gasto"
                            onChange={(e) => mudarNumeroGasto(l.id, e.target.value)}>
                            <option value="">Sem número</option>
                            {numerosRoi.map((n) => <option key={n.numero_id} value={n.numero_id}>{n.rotulo}</option>)}
                          </select>
                        )
                      )}
                      <button className="wa-link rr-apagar" onClick={() => apagar(l)}>Apagar</button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {roi && <RetornoNumeros dados={roi} podeEditar={papelFin !== 'espectador'} onSincronizar={sincronizarCustos} sincronizando={sincronizando} />}
          </>
        )}
      </div>
    </div>
  );
}

/* ===== Aba Comercial ===== */

type LeadCom = { tel: string; nome: string | null; instagram: string | null; etapa: string; em: string; de_anuncio: boolean; titulo: string | null; numero_id?: string | null };
type VendaCom = { dia: string; origem: 'whatsapp' | 'loja'; numero_id: string | null; de_anuncio: boolean; vendas: number; valor: number };
type ComprasLead = Record<string, { compras: number; total: number }>;
type ParteNumeroCom = {
  leads_dia: { dia: string; leads: number; de_anuncio: number }[];
  clientes_dia: { dia: string; clientes: number }[];
  convertidos_da_safra: number;
  funil: Record<string, number>;
  clientes_hoje?: number;
  media_7d?: number | null;
  tempo_medio_horas?: number | null;
};
type MovPipeline = { total: Record<string, number>; por_numero: Record<string, Record<string, number>> };
type DadosCom = {
  hoje: string;
  leads_dia: { dia: string; leads: number; de_anuncio: number }[];
  clientes_dia: { dia: string; clientes: number }[];
  leads_hoje: LeadCom[];
  clientes_hoje: number;
  media_7d: number | null;
  novos_clientes: { tel: string; nome: string | null; instagram: string | null; etapa: string; convertido_em: string; chegou_em: string | null; de_anuncio: boolean | null; numero_id?: string | null; valor?: number | null }[];
  tempo_medio_horas: number | null;
  convertidos_da_safra: number;
  funil: Record<string, number>;
  por_numero?: Record<string, ParteNumeroCom>;
  vendas?: VendaCom[];
  compras_lead?: ComprasLead;
  leads_periodo?: (LeadCom & { comprou_total?: number | null })[];
  compradores_periodo?: Comprador[];
};
type Comprador = { tel: string; nome: string | null; instagram: string | null; numero_id: string | null; compras: number; valor: number; ultima_em: string; whatsapp: boolean; loja: boolean; chegou_no_periodo: boolean | null };

// Listas que abrem na aba Comercial: quem chegou e quem comprou no período escolhido
function quandoCurto(iso: string, umDia: boolean) {
  return umDia ? horaCurta(iso) : `${new Date(iso).toLocaleDateString('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit' })} ${horaCurta(iso)}`;
}
function ListasDoPeriodo({ chegaram, compraram, umDia, rotulo, onAbrirConversa, nomeNumero, varios }: {
  chegaram: (LeadCom & { comprou_total?: number | null })[]; compraram: Comprador[]; umDia: boolean; rotulo: string;
  onAbrirConversa: (tel: string) => void; nomeNumero: (id: string | null | undefined) => string; varios: boolean;
}) {
  const [busca, setBusca] = useState('');
  const filtra = <T extends { tel: string; nome: string | null; instagram: string | null }>(l: T[]) => {
    const q = busca.trim().toLowerCase().replace(/^@/, '');
    if (!q) return l;
    const dq = q.replace(/\D/g, '');
    return l.filter((x) => (x.nome ?? '').toLowerCase().includes(q) || (x.instagram ?? '').toLowerCase().includes(q) || (dq.length >= 3 && x.tel.includes(dq)));
  };
  const a = filtra(chegaram), b = filtra(compraram);
  const totalComprado = compraram.reduce((s, x) => s + Number(x.valor || 0), 0);
  const quem = (x: { tel: string; nome: string | null; instagram: string | null }) => (
    <span className="com-lista-quem">
      <b>{x.nome || formatarTel(x.tel)}</b>
      <small>{[x.nome ? formatarTel(x.tel) : null, x.instagram ? `@${x.instagram.replace(/^@/, '')}` : null].filter(Boolean).join(' · ')}</small>
    </span>
  );
  const campoBusca = (chegaram.length + compraram.length > 8) && (
    <input className="com-lista-busca" placeholder="Buscar nome, @ ou número" value={busca} onChange={(e) => setBusca(e.target.value)} />
  );
  return (
    <>
      <details className="com2-mais">
        <summary>Clientes que chegaram {rotulo} ({numero(chegaram.length)})</summary>
        {campoBusca}
        {!a.length ? <p className="dsp-nota">Ninguém chegou nesse período.</p> : (
          <div className="com-lista">
            {a.map((x) => {
              const et = etapaInfo(x.etapa);
              return (
                <button key={x.tel} className="com-lista-linha" onClick={() => onAbrirConversa(x.tel)} title="Abrir a conversa">
                  {quem(x)}
                  <span className="com-lista-tags">
                    {x.de_anuncio && <i className="com-tag">Anúncio</i>}
                    {varios && <i className="com-tag cinza">{nomeNumero(x.numero_id)}</i>}
                    <i className="com-tag" style={{ background: `${et.cor}1f`, color: et.cor }}>{et.curto}</i>
                    {x.comprou_total ? <i className="com-tag verde">Comprou {din(Number(x.comprou_total))}</i> : null}
                  </span>
                  <span className="com-lista-hora">{quandoCurto(x.em, umDia)}</span>
                </button>
              );
            })}
          </div>
        )}
      </details>
      <details className="com2-mais">
        <summary>Clientes que compraram {rotulo} ({numero(compraram.length)}{totalComprado ? ` · ${din(totalComprado)}` : ''})</summary>
        {campoBusca}
        {!b.length ? <p className="dsp-nota">Ninguém comprou nesse período.</p> : (
          <div className="com-lista">
            {b.map((x) => (
              <button key={x.tel} className="com-lista-linha" onClick={() => onAbrirConversa(x.tel)} title="Abrir a conversa">
                {quem(x)}
                <span className="com-lista-tags">
                  {x.whatsapp && <i className="com-tag">WhatsApp</i>}
                  {x.loja && <i className="com-tag cinza">Loja</i>}
                  {varios && x.numero_id && <i className="com-tag cinza">{nomeNumero(x.numero_id)}</i>}
                  {x.chegou_no_periodo === false && <i className="com-tag roxo">Cliente antigo</i>}
                  <i className="com-tag verde">{x.compras > 1 ? `${x.compras} compras · ` : ''}{din(Number(x.valor))}</i>
                </span>
                <span className="com-lista-hora">{quandoCurto(x.ultima_em, umDia)}</span>
              </button>
            ))}
          </div>
        )}
      </details>
    </>
  );
}

type FollowExtra = { etapa: string; numero_id: string | null; enviados: number; leads: number; responderam: number; compraram: number; vendas: number; valor: number };
type DiaExtra = {
  dia: string; numero_id: string | null; leads: number; de_anuncio: number;
  v_novos: number; val_novos: number; v_antigos: number; val_antigos: number; v_sem: number; val_sem: number;
  coorte_compradores: number; coorte_valor: number; gasto_ads: number;
};
type DadosExtra = { follows: FollowExtra[]; dias: DiaExtra[] };
type MesCliente = { mes: string; clientes: number; pedidos: number; faturamento: number; fornecedor: number; ia: number; meta: number; custo: number; lucro: number; anuncios: number; lucro_apos_anuncios: number; faturamento_por_cliente: number | null; lucro_por_cliente: number | null; lucro_por_cliente_apos_anuncios: number | null };
type MetricasClientes = {
  anuncios: number; anuncios_ultimo_dia: string | null; leads: number; leads_anuncio: number;
  custo_por_lead: number | null; custo_por_lead_anuncio: number | null; clientes_novos: number; cac: number | null; cac_com_brindes: number | null;
  conversao_lead_cliente: number | null; compradores: number; pedidos: number; faturamento: number; custo_fornecedor: number; custo_brindes: number; brindes: number;
  custo_ia: number; custo_meta: number; custo_contingencia?: number; custo_total: number; lucro_por_cliente_periodo: number | null; meta_erros: string[] | null;
  lucro: number; lucro_apos_anuncios: number; ticket_medio: number | null; gasto_medio_cliente_periodo: number | null;
  vida: { clientes: number; pedidos: number; faturamento: number; gasto_medio_cliente: number | null; pedidos_por_cliente: number | null; lucro_medio_cliente: number | null; lucro_medio_cliente_apos_anuncios: number | null };
  por_mes: MesCliente[]; media_mensal_cliente: { faturamento: number | null; lucro: number | null; lucro_apos_anuncios: number | null; meses: number };
};
const NOMES_FOLLOW: [string, string][] = [['1', 'Follow 1'], ['2', 'Follow 2'], ['3', 'Follow 3, prova social'], ['4', 'Follow 4, lembrete da loja'], ['loja', 'Follow da loja']];
const vezes = (v: number) => `${v.toFixed(v >= 10 ? 0 : 1).replace('.', ',')}x`;

const pct = (v: number) => `${(v * 100).toFixed(v > 0 && v < 0.1 ? 1 : 0).replace('.', ',')}%`;
function duracaoTexto(h: number) {
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min`;
  if (h < 48) return `${h.toFixed(h < 10 ? 1 : 0).replace('.', ',')} h`;
  return `${(h / 24).toFixed(1).replace('.', ',')} dias`;
}

function AbaComercial({ senha, onErro, onAbrirConversa, numeros }: {
  senha: string; onErro: (e: unknown) => void; onAbrirConversa: (tel: string) => void; numeros: NumeroConta[];
}) {
  const [periodo, setPeriodo] = useState<Periodo>('7');
  // Filtro por número: com "Todos" soma tudo; com um número, todas as métricas da aba passam a ser só dele.
  const [numeroSel, setNumeroSel] = useState<string | null>(null);
  const variosNumeros = numeros.length > 1;
  const numeroPadrao = numeros[0]?.phone_number_id ?? '';
  const nomeDoNumero = (id: string | null | undefined) => nomeNumero(numeros.find((n) => n.phone_number_id === (id ?? numeroPadrao)));
  const [outro, setOutro] = useState({ de: '', ate: '' });
  const [dados, setDados] = useState<DadosCom | null>(null);
  const [mov, setMov] = useState<MovPipeline | null>(null);
  const [roiC, setRoiC] = useState<DadosRoi | null>(null);
  const [extra, setExtra] = useState<DadosExtra | null>(null);
  const [met, setMet] = useState<MetricasClientes | null>(null);
  // Vendas de hoje para o card "Hoje" quando o período escolhido não inclui hoje (ex.: Ontem)
  const [vendasHojeFora, setVendasHojeFora] = useState<VendaCom[] | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');

  const hoje = dados?.hoje ?? hojeLocal();
  const [ini, fim] = intervalo(periodo, hoje, outro);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro('');
    try {
      const hojeD = hojeLocal();
      const [com, mv, ro, ex, mc, so] = await Promise.all([
        chamar<DadosCom>(senha, { acao: 'comercial', inicio: ini, fim }),
        chamar<MovPipeline>(senha, { acao: 'pipeline_mov', inicio: ini, fim }, ESTRATEGIAS_URL).catch(() => null),
        chamar<DadosRoi>(senha, { acao: 'roi', inicio: ini, fim }, ESTRATEGIAS_URL).catch(() => null),
        chamar<DadosExtra>(senha, { acao: 'comercial_extra', inicio: ini, fim }, ESTRATEGIAS_URL).catch(() => null),
        chamar<MetricasClientes>(senha, { acao: 'metricas_clientes', inicio: ini, fim }, ESTRATEGIAS_URL).catch(() => null),
        fim >= hojeD ? Promise.resolve(null) : chamar<DadosCom>(senha, { acao: 'comercial', inicio: hojeD, fim: hojeD }).catch(() => null),
      ]);
      setVendasHojeFora(so ? so.vendas ?? [] : null);
      setMet(mc);
      setDados(com);
      setMov(mv);
      setRoiC(ro);
      setExtra(ex);
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e);
      else setErro(err.message);
    } finally {
      setCarregando(false);
    }
  }, [senha, ini, fim, onErro]);
  useEffect(() => { carregar(); }, [carregar]);
  // Atualiza sozinho a cada minuto (para acompanhar o dia de hoje)
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) carregar(); }, 60_000);
    return () => clearInterval(t);
  }, [carregar]);

  // Partes que podem ser filtradas por número (null = todos os números)
  const parte = useMemo<ParteNumeroCom | null>(() => {
    if (!dados || !numeroSel || !variosNumeros) return null;
    const pn = dados.por_numero ?? {};
    const vazio: ParteNumeroCom = { leads_dia: [], clientes_dia: [], convertidos_da_safra: 0, funil: {} };
    const base = pn[numeroSel] ?? vazio;
    // Leads antigos sem número gravado contam no número principal
    if (numeroSel !== numeroPadrao || !pn['']) return base;
    const extra = pn[''];
    const soma = <T extends { dia: string }>(a: T[], b: T[], campos: (keyof T)[]) => {
      const m = new Map<string, T>();
      for (const x of [...a, ...b]) {
        const atual = m.get(x.dia);
        if (!atual) { m.set(x.dia, { ...x }); continue; }
        for (const c of campos) (atual[c] as unknown as number) = Number(atual[c]) + Number(x[c]);
      }
      return Array.from(m.values());
    };
    const funil: Record<string, number> = { ...base.funil };
    for (const [k, v] of Object.entries(extra.funil)) funil[k] = (funil[k] ?? 0) + v;
    return {
      leads_dia: soma(base.leads_dia, extra.leads_dia, ['leads', 'de_anuncio']),
      clientes_dia: soma(base.clientes_dia, extra.clientes_dia, ['clientes']),
      convertidos_da_safra: base.convertidos_da_safra + extra.convertidos_da_safra,
      funil,
      clientes_hoje: (base.clientes_hoje ?? 0) + (extra.clientes_hoje ?? 0),
      media_7d: Math.round(((Number(base.media_7d) || 0) + (Number(extra.media_7d) || 0)) * 10) / 10,
      tempo_medio_horas: base.tempo_medio_horas ?? extra.tempo_medio_horas ?? null,
    };
  }, [dados, numeroSel, variosNumeros, numeroPadrao]);

  const montar = useCallback((fonte: { leads_dia: DadosCom['leads_dia']; clientes_dia: DadosCom['clientes_dia'] }, hojeD: string) => {
    const limite = fim < hojeD ? fim : hojeD;
    const dias = ini <= limite ? listaDias(ini, limite) : [];
    const ld = new Map(fonte.leads_dia.map((x) => [x.dia, x]));
    const cd = new Map(fonte.clientes_dia.map((x) => [x.dia, x.clientes]));
    const linhas = dias.map((d) => ({ dia: d, leads: ld.get(d)?.leads ?? 0, anuncio: ld.get(d)?.de_anuncio ?? 0, clientes: cd.get(d) ?? 0 }));
    const leads = linhas.reduce((s, x) => s + x.leads, 0);
    const anuncio = linhas.reduce((s, x) => s + x.anuncio, 0);
    const clientes = linhas.reduce((s, x) => s + x.clientes, 0);
    return { linhas: [...linhas].reverse(), leads, anuncio, clientes, maior: Math.max(1, ...linhas.map((x) => x.leads)) };
  }, [ini, fim]);
  // Cartões principais: sempre gerais, somando todos os números
  const calc = useMemo(() => (dados ? montar(dados, dados.hoje) : null), [dados, montar]);
  // Dia a dia: segue o filtro de número
  const calcN = useMemo(() => (dados ? (parte ? montar(parte, dados.hoje) : calc) : null), [dados, parte, calc, montar]);
  // Vendas com valor: geral (cartões) e do número escolhido (dia a dia). Loja não tem número.
  const vendasGeral = useMemo(() => {
    const porDia = new Map<string, { vendas: number; valor: number }>();
    let total = 0, qtd = 0, loja = 0, anuncio = 0;
    for (const v of dados?.vendas ?? []) {
      const x = porDia.get(v.dia) ?? { vendas: 0, valor: 0 };
      x.vendas += v.vendas; x.valor += Number(v.valor); porDia.set(v.dia, x);
      total += Number(v.valor); qtd += v.vendas;
      if (v.origem === 'loja') loja += Number(v.valor);
      if (v.de_anuncio) anuncio += Number(v.valor);
    }
    return { porDia, total, qtd, loja, anuncio };
  }, [dados]);
  const vendasDia = useMemo(() => {
    if (!parte) return vendasGeral.porDia;
    const m = new Map<string, { vendas: number; valor: number }>();
    for (const v of dados?.vendas ?? []) {
      if (v.origem !== 'whatsapp' || (v.numero_id ?? numeroPadrao) !== numeroSel) continue;
      const x = m.get(v.dia) ?? { vendas: 0, valor: 0 };
      x.vendas += v.vendas; x.valor += Number(v.valor); m.set(v.dia, x);
    }
    return m;
  }, [dados, parte, vendasGeral, numeroSel, numeroPadrao]);
  const faturadoN = calcN ? calcN.linhas.reduce((s, x) => s + (vendasDia.get(x.dia)?.valor ?? 0), 0) : 0;
  // Faturamento de hoje: das vendas do período, ou da busca só de hoje quando o período não inclui hoje
  const faturadoHoje = useMemo(() => {
    if (!dados) return 0;
    if (!vendasHojeFora) return vendasDia.get(dados.hoje)?.valor ?? 0;
    return vendasHojeFora.filter((v) => v.dia === dados.hoje && (!parte || (v.origem === 'whatsapp' && (v.numero_id ?? numeroPadrao) === numeroSel)))
      .reduce((t, v) => t + Number(v.valor), 0);
  }, [dados, vendasHojeFora, vendasDia, parte, numeroSel, numeroPadrao]);
  // Faturamento do período (do número escolhido ou de todos)
  const fatN = useMemo(() => {
    let total = 0, qtd = 0, loja = 0;
    for (const v of dados?.vendas ?? []) {
      if (parte && (v.origem !== 'whatsapp' || (v.numero_id ?? numeroPadrao) !== numeroSel)) continue;
      total += Number(v.valor); qtd += v.vendas;
      if (v.origem === 'loja') loja += Number(v.valor);
    }
    return { total, qtd, loja };
  }, [dados, parte, numeroSel, numeroPadrao]);
  const funilN = parte ? parte.funil : dados?.funil ?? {};
  // Quantos entraram em cada etapa no período (leads antigos sem número contam no número principal)
  const movN = useMemo<Record<string, number>>(() => {
    if (!mov) return {};
    if (!parte || !numeroSel) return mov.total ?? {};
    const base: Record<string, number> = { ...(mov.por_numero?.[numeroSel] ?? {}) };
    if (numeroSel === numeroPadrao) for (const [k, v] of Object.entries(mov.por_numero?.[''] ?? {})) base[k] = (base[k] ?? 0) + v;
    return base;
  }, [mov, parte, numeroSel, numeroPadrao]);
  const roiNumeros = (roiC?.numeros ?? []).filter((n) => n.numero_id !== '' && (!parte || n.numero_id === numeroSel));

  const hojeLista = (dados?.leads_hoje ?? []).filter((l) => !parte || (l.numero_id ?? numeroPadrao) === numeroSel);
  const leadsHoje = hojeLista.length;
  const anuncioHoje = hojeLista.filter((l) => l.de_anuncio).length;
  const clientesHoje = parte ? parte.clientes_hoje ?? 0 : dados?.clientes_hoje ?? 0;
  const media = parte ? (parte.media_7d ?? null) : dados?.media_7d ?? null;
  const convertidos = parte ? parte.convertidos_da_safra : dados?.convertidos_da_safra ?? 0;
  const tempoMedio = parte ? parte.tempo_medio_horas ?? null : dados?.tempo_medio_horas ?? null;
  const seletorNumero = variosNumeros ? (
    <div className="com-numeros" role="group" aria-label="Filtrar por número de WhatsApp">
      <span>Número</span>
      <button className={`wa-chip ${!numeroSel ? 'ativo' : ''}`} onClick={() => setNumeroSel(null)}>Todos</button>
      {numeros.map((n) => (
        <button key={n.phone_number_id} className={`wa-chip ${numeroSel === n.phone_number_id ? 'ativo' : ''}`} title={n.display_phone_number ?? undefined}
          onClick={() => setNumeroSel(numeroSel === n.phone_number_id ? null : n.phone_number_id)}>{nomeNumero(n)}</button>
      ))}
      {numeroSel && <small>Mostrando só o {nomeDoNumero(numeroSel)}. Vendas da loja ficam de fora porque não têm número.</small>}
    </div>
  ) : null;
  // Vendas de cada dia separadas: leads que chegaram no próprio dia x leads de dias anteriores (segue o filtro de número)
  const doFiltro = (id: string | null) => !parte || (id !== 'loja' && (id ?? numeroPadrao) === numeroSel);
  const diasEx = useMemo(() => {
    const m = new Map<string, Omit<DiaExtra, 'dia' | 'numero_id'>>();
    for (const d of extra?.dias ?? []) {
      if (!doFiltro(d.numero_id)) continue;
      const x = m.get(d.dia) ?? { leads: 0, de_anuncio: 0, v_novos: 0, val_novos: 0, v_antigos: 0, val_antigos: 0, v_sem: 0, val_sem: 0, coorte_compradores: 0, coorte_valor: 0, gasto_ads: 0 };
      for (const k of Object.keys(x) as (keyof typeof x)[]) x[k] += Number(d[k]) || 0;
      m.set(d.dia, x);
    }
    return m;
  }, [extra, parte, numeroSel, numeroPadrao]); // eslint-disable-line react-hooks/exhaustive-deps
  const totEx = useMemo(() => {
    const t = { leads: 0, v_novos: 0, val_novos: 0, v_antigos: 0, val_antigos: 0, v_sem: 0, val_sem: 0, coorte_compradores: 0, coorte_valor: 0, gasto_ads: 0 };
    Array.from(diasEx.values()).forEach((x) => { for (const k of Object.keys(t) as (keyof typeof t)[]) t[k] += x[k]; });
    return t;
  }, [diasEx]);
  const hojeEx = dados ? diasEx.get(dados.hoje) : undefined;
  const follows = useMemo(() => NOMES_FOLLOW.map(([id, nome]) => {
    const t = { id, nome, enviados: 0, leads: 0, responderam: 0, compraram: 0, vendas: 0, valor: 0 };
    for (const f of extra?.follows ?? []) {
      if (f.etapa !== id || !doFiltro(f.numero_id)) continue;
      t.enviados += f.enviados; t.leads += f.leads; t.responderam += f.responderam; t.compraram += f.compraram; t.vendas += f.vendas; t.valor += Number(f.valor);
    }
    return t;
  }).filter((f) => f.enviados > 0), [extra, parte, numeroSel, numeroPadrao]); // eslint-disable-line react-hooks/exhaustive-deps
  const variacao = media && media > 0 ? leadsHoje / media - 1 : null;
  const totalFunil = Object.values(funilN).reduce((s, n) => s + n, 0);

  // ===== Números para os gráficos =====
  const serieFat: PontoGrafico[] = calcN ? [...calcN.linhas].reverse().map((x) => ({
    rotulo: x.dia === hoje ? 'Hoje' : dataCurta(x.dia), valor: vendasDia.get(x.dia)?.valor ?? 0, destaque: x.dia === hoje,
    dica: `${vendasDia.get(x.dia)?.vendas ?? 0} vendas`,
  })) : [];
  const serieLeads: PontoGrafico[] = calcN ? [...calcN.linhas].reverse().map((x) => ({
    rotulo: x.dia === hoje ? 'Hoje' : dataCurta(x.dia), valor: x.leads, destaque: x.dia === hoje,
    dica: `${x.anuncio} de anúncio · ${x.clientes} viraram clientes`,
  })) : [];
  const porNumero = roiNumeros.filter((n) => n.leads > 0 || n.vendas > 0);
  const nomeMesCurto = (s: string) => {
    const [a, mm] = s.split('-').map(Number);
    return new Date(a, mm - 1, 1).toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }).replace('.', '');
  };
  const v = (x: number | null | undefined) => (x == null ? '–' : din(Number(x)));
  const faltaGasto = met ? (met.anuncios_ultimo_dia == null || met.anuncios_ultimo_dia < somaDias(fim < hoje ? fim : hoje, -1)) : false;
  const ticket = fatN.qtd ? fatN.total / fatN.qtd : null;

  return (
    <div className="wa-prompt">
      <div className="adm com2">
        <div className="adm-topo">
          <div>
            <h2>Comercial</h2>
            <p>Os números do período em cartões e gráficos. Toque numa barra para ver o valor.</p>
          </div>
          <button className="wa-botao-sec" onClick={carregar} disabled={carregando}>{carregando ? 'Atualizando…' : 'Atualizar'}</button>
        </div>

        {erro && <div className="wa-prompt-msg erro">{erro}</div>}

        {/* Hoje, em uma linha */}
        {dados && (
          <section className="com2-hoje">
            <span className="com2-hoje-rot">Hoje{parte ? ` · ${nomeDoNumero(numeroSel)}` : ''}</span>
            <div><b>{leadsHoje}</b><small>leads</small></div>
            <div><b>{anuncioHoje}</b><small>de anúncio</small></div>
            <div><b>{clientesHoje}</b><small>clientes</small></div>
            <div><b className="fin-pos">{din(faturadoHoje)}</b><small>faturado</small></div>
            {media !== null && variacao !== null && (
              <div className={`com2-var ${variacao >= 0 ? 'pos' : 'neg'}`}><b>{variacao >= 0 ? '▲' : '▼'} {pct(Math.abs(variacao))}</b><small>leads vs média de 7 dias</small></div>
            )}
          </section>
        )}

        <div className="com2-filtros">
          <div className="fin-periodos">
            {PERIODOS.map((p) => (
              <button key={p.id} className={`wa-chip ${periodo === p.id ? 'ativo' : ''}`}
                onClick={() => { setPeriodo(p.id); if (p.id === 'outro' && !outro.de) setOutro({ de: somaDias(hoje, -4), ate: hoje }); }}>
                {p.nome}
              </button>
            ))}
          </div>
          {periodo === 'outro' && (
            <div className="fin-datas">
              <label><span>De</span><input type="date" value={outro.de} max={hoje} onChange={(e) => setOutro((o) => ({ ...o, de: e.target.value }))} /></label>
              <label><span>Até</span><input type="date" value={outro.ate} max={hoje} onChange={(e) => setOutro((o) => ({ ...o, ate: e.target.value }))} /></label>
            </div>
          )}
          {seletorNumero}
        </div>

        {!calcN || !dados ? (
          <div className="wa-carregando">Carregando…</div>
        ) : (
          <>
            <h3 className="com2-titulo">Vendas {periodoTexto(ini, fim)}{parte ? ` · ${nomeDoNumero(numeroSel)}` : ''}</h3>
            <div className="com2-cards">
              <div className="com2-card destaque"><span>Faturamento</span><strong>{din(fatN.total)}</strong><small>{fatN.loja ? `loja ${din(fatN.loja)}` : 'WhatsApp e loja'}</small></div>
              <div className="com2-card"><span>Vendas</span><strong>{numero(fatN.qtd)}</strong><small>ticket {ticket ? din(ticket) : '–'}</small></div>
              <div className="com2-card"><span>Leads</span><strong>{numero(calcN.leads)}</strong><small>{calcN.leads ? `${pct(calcN.anuncio / calcN.leads)} de anúncio` : 'nenhum'}</small></div>
              <div className="com2-card"><span>Conversão</span><strong>{calcN.leads ? pct(convertidos / calcN.leads) : '–'}</strong><small>{convertidos} de {calcN.leads} leads compraram</small></div>
              <div className="com2-card"><span>Novos clientes</span><strong>{numero(calcN.clientes)}</strong><small>{tempoMedio !== null ? `em ${duracaoTexto(Number(tempoMedio))} em média` : 'no período'}</small></div>
            </div>

            <div className="com2-graficos">
              <section className="adm-bloco com2-graf"><h4>Faturamento por dia</h4><GraficoColunas pontos={serieFat} formato={din} /></section>
              <section className="adm-bloco com2-graf"><h4>Leads por dia</h4><GraficoColunas pontos={serieLeads} formato={(x) => numero(x)} cor="var(--gr-cor2)" /></section>
            </div>

            <ListasDoPeriodo
              chegaram={(dados.leads_periodo ?? dados.leads_hoje).filter((l) => !parte || (l.numero_id ?? numeroPadrao) === numeroSel)}
              compraram={(dados.compradores_periodo ?? []).filter((c) => !parte || (c.whatsapp && (c.numero_id ?? numeroPadrao) === numeroSel))}
              umDia={ini === fim}
              rotulo={ini === fim ? (ini === dados.hoje ? 'hoje' : `em ${dataCurta(ini)}`) : 'no período'}
              onAbrirConversa={onAbrirConversa}
              nomeNumero={nomeDoNumero}
              varios={variosNumeros && !parte}
            />

            {met && (
              <>
                <h3 className="com2-titulo">Custos e retorno · toda a operação</h3>
                {faltaGasto && (
                  <p className="dsp-nota com-aviso-gasto">
                    {met.anuncios_ultimo_dia
                      ? `O gasto com anúncios está lançado só até ${dataCurta(met.anuncios_ultimo_dia)}, então CAC e custo por lead estão menores que o real. Conecte a conta de anúncios em Adm para isso ficar automático.`
                      : 'Nenhum gasto com anúncios no período. Conecte a conta de anúncios em Adm para o CAC e o custo por lead ficarem certos.'}
                  </p>
                )}
                <div className="com2-cards">
                  <div className="com2-card"><span>Anúncios</span><strong>{din(Number(met.anuncios))}</strong><small>gasto no período</small></div>
                  <div className="com2-card"><span>Custo por lead</span><strong>{v(met.custo_por_lead)}</strong><small>{numero(met.leads)} leads</small></div>
                  <div className="com2-card"><span>CAC</span><strong>{v(met.cac)}</strong><small>{numero(met.clientes_novos)} clientes novos</small></div>
                  <div className={`com2-card ${met.lucro_apos_anuncios >= 0 ? 'bom' : 'ruim'}`}><span>Lucro depois dos anúncios</span><strong>{din(Number(met.lucro_apos_anuncios))}</strong><small>custos {din(Number(met.custo_total) + Number(met.anuncios))}</small></div>
                  <div className="com2-card"><span>Lucro por cliente no mês</span><strong>{v(met.media_mensal_cliente.lucro)}</strong><small>faturamento {v(met.media_mensal_cliente.faturamento)}</small></div>
                  <div className="com2-card"><span>Gasto médio por cliente</span><strong>{v(met.vida.gasto_medio_cliente)}</strong><small>{String(met.vida.pedidos_por_cliente ?? '–').replace('.', ',')} pedidos por cliente</small></div>
                </div>
                <section className="adm-bloco">
                  <h4>Para onde vai o dinheiro no período</h4>
                  <BarrasHorizontais formato={din} itens={[
                    { nome: 'Fornecedor', valor: Number(met.custo_fornecedor), cor: 'var(--gr-c1)' },
                    { nome: 'Anúncios', valor: Number(met.anuncios), cor: 'var(--gr-c2)' },
                    { nome: 'Brindes', valor: Number(met.custo_brindes), extra: `${met.brindes}`, cor: 'var(--gr-c3)' },
                    { nome: 'Mensagens Meta', valor: Number(met.custo_meta), cor: 'var(--gr-c4)' },
                    { nome: 'Tokens da IA', valor: Number(met.custo_ia), cor: 'var(--gr-c5)' },
                    { nome: 'Contingência', valor: Number(met.custo_contingencia ?? 0), cor: 'var(--gr-c6)' },
                  ]} />
                </section>
                {met.por_mes.length > 1 && (
                  <div className="com2-graficos">
                    <section className="adm-bloco com2-graf"><h4>Faturamento por mês</h4>
                      <GraficoColunas pontos={met.por_mes.map((r) => ({ rotulo: nomeMesCurto(r.mes), valor: Number(r.faturamento), dica: `${r.clientes} clientes · ${r.pedidos} pedidos` }))} formato={din} />
                    </section>
                    <section className="adm-bloco com2-graf"><h4>Lucro depois dos anúncios por mês</h4>
                      <GraficoColunas pontos={met.por_mes.map((r) => ({ rotulo: nomeMesCurto(r.mes), valor: Math.max(0, Number(r.lucro_apos_anuncios)), dica: `lucro por cliente ${v(r.lucro_por_cliente_apos_anuncios)}` }))} formato={din} cor="var(--gr-cor2)" />
                    </section>
                  </div>
                )}
              </>
            )}

            {porNumero.length > 0 && (
              <>
                <h3 className="com2-titulo">Conversão por número</h3>
                <div className="com2-graficos">
                  <section className="adm-bloco com2-graf"><h4>Faturamento</h4>
                    <BarrasHorizontais formato={din} itens={[...porNumero].sort((a, b) => b.receita - a.receita).map((n) => ({ nome: n.rotulo, valor: Number(n.receita), extra: `${n.vendas} vendas` }))} />
                  </section>
                  <section className="adm-bloco com2-graf"><h4>Conversão de lead em venda</h4>
                    <BarrasHorizontais formato={(x) => `${x.toFixed(x < 10 ? 1 : 0).replace('.', ',')}%`} itens={[...porNumero].sort((a, b) => (b.leads ? b.vendas / b.leads : 0) - (a.leads ? a.vendas / a.leads : 0)).map((n) => ({ nome: n.rotulo, valor: n.leads ? (n.vendas / n.leads) * 100 : 0, extra: `${numero(n.leads)} leads`, cor: 'var(--gr-cor2)' }))} />
                  </section>
                </div>
                <p className="dsp-nota">Pedidos feitos pelo WhatsApp de cada número (a loja não tem número). {porNumero.some((n) => n.estrategia) ? `Estratégias: ${porNumero.filter((n) => n.estrategia).map((n) => `${n.rotulo} ${n.estrategia}`).join(' · ')}.` : ''}</p>
              </>
            )}

            <h3 className="com2-titulo">Funil do período</h3>
            <section className="adm-bloco">
              <BarrasHorizontais formato={(x) => numero(x)} itens={ETAPAS.map((e) => {
                const m = e.id === 'entrada' ? calcN.leads : (movN[e.id] ?? 0);
                return { nome: e.nome, valor: m, extra: calcN.leads ? `${Math.round((m / calcN.leads) * 100)}%` : '', cor: e.cor };
              })} />
              <p className="dsp-nota">Quantas pessoas entraram em cada etapa do Pipeline no período. Agora há {numero(totalFunil)} contatos no Pipeline.</p>
            </section>

            {follows.length > 0 && (
              <>
                <h3 className="com2-titulo">Follow ups</h3>
                <section className="adm-bloco">
                  <BarrasHorizontais formato={din} itens={follows.map((f) => ({ nome: f.nome, valor: f.valor, extra: `${numero(f.enviados)} enviados · ${pct(f.responderam / f.enviados)} responderam · ${f.compraram} compraram` }))} />
                  <p className="dsp-nota">Valor vendido depois de cada follow (a compra fica com o último follow recebido, em até 7 dias).</p>
                </section>
              </>
            )}

            <details className="com2-mais">
              <summary>Tabela dia a dia</summary>
              <div className="fin-tabela-rolagem">
                <table className="adm-tabela com-tabela">
                  <thead><tr><th>Dia</th><th>Leads</th><th>De anúncio</th><th>Clientes</th><th>Faturado</th><th>Leads do dia</th><th>Leads antigos</th><th>Anúncios</th><th>ROI direto</th></tr></thead>
                  <tbody>
                    {calcN.linhas.map((x) => {
                      const e = diasEx.get(x.dia);
                      return (
                        <tr key={x.dia} className={x.dia === dados.hoje ? 'com-linha-hoje' : ''}>
                          <td><b>{x.dia === dados.hoje ? 'Hoje' : dataCurta(x.dia)}</b> <span className="fin-semana">{diaSemanaCurto(x.dia)}</span></td>
                          <td>{x.leads}</td><td>{x.anuncio || ''}</td><td>{x.clientes || ''}</td>
                          <td>{vendasDia.get(x.dia)?.valor ? din(vendasDia.get(x.dia)!.valor) : ''}</td>
                          <td>{e?.val_novos ? din(e.val_novos) : ''}</td><td>{e?.val_antigos ? din(e.val_antigos) : ''}</td>
                          <td>{e?.gasto_ads ? din(e.gasto_ads) : ''}</td><td>{e?.gasto_ads ? vezes(e.val_novos / e.gasto_ads) : ''}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot><tr><td>Total</td><td>{calcN.leads}</td><td>{calcN.anuncio}</td><td>{calcN.clientes}</td><td>{faturadoN ? din(faturadoN) : ''}</td><td>{totEx.val_novos ? din(totEx.val_novos) : ''}</td><td>{totEx.val_antigos ? din(totEx.val_antigos) : ''}</td><td>{totEx.gasto_ads ? din(totEx.gasto_ads) : ''}</td><td>{totEx.gasto_ads ? vezes(totEx.val_novos / totEx.gasto_ads) : ''}</td></tr></tfoot>
                </table>
              </div>
            </details>

            <details className="com2-mais">
              <summary>Configurar follow ups</summary>
              <FollowupConfig senha={senha} onErro={onErro} inicio={ini} fim={fim} />
              <FollowsEspeciais senha={senha} onErro={onErro} />
              <FollowEntregue senha={senha} onErro={onErro} />
            </details>
          </>
        )}
      </div>
    </div>
  );
}

/* ===== Follow up automático (fica na aba Comercial) ===== */

const FOLLOW_URL = API.replace(/\/painel\/?$/, '/followup');
type CfgFollow = {
  ativo: boolean;
  min_minutos: number;
  max_minutos: number;
  max_por_lead: number;
  prompt?: string;
  prompt_padrao?: string;
  follows?: { f1: CfgUmFollow; f2: CfgUmFollow };
  resumo?: { enviados: number; responderam: number; viraram_cliente: number; por_etapa?: Record<string, ResumoFollow> } | null;
};
// Instruções padrão da mensagem de follow up (iguais às do servidor)
const FOLLOW_PROMPT_PADRAO = `A conversa parou. Nossa última pergunta ficou sem resposta há quase 24 horas.
Escreva UMA única pergunta simples e curta (no máximo 15 palavras) para reabrir a conversa, retomando o ponto em que ela parou.
Não repita a última pergunta com as mesmas palavras. Sem pressão, sem urgência ou escassez, sem cobrar resposta, sem pedir desculpas pelo incômodo.
Prefira uma pergunta leve e fácil de responder (exemplo de tom: "Conseguiu dar uma olhada nos pacotes?").
Se o catálogo ou a tabela já foi enviado (aparece como imagem enviada no histórico), não ofereça enviar de novo.
Não mande preço, Pix, catálogo nem lista. No máximo um emoji.`;

// Editor das instruções do follow up, com teste num lead recente (não envia nada)
function EditorPromptFollow({ senha, valor, onMudar, padrao, desativado }: { senha: string; valor: string; onMudar: (v: string) => void; padrao: string; desativado?: boolean }) {
  const [testando, setTestando] = useState(false);
  const [previa, setPrevia] = useState<{ texto: string | null; nome: string | null; erro?: string } | null>(null);
  async function testar() {
    setTestando(true);
    setPrevia(null);
    try {
      const r = await chamar<{ texto: string | null; nome: string | null }>(senha, { acao: 'previa_prompt', prompt: valor }, FOLLOW_URL);
      setPrevia(r);
    } catch (e) {
      setPrevia({ texto: null, nome: null, erro: (e as Error).message });
    } finally {
      setTestando(false);
    }
  }
  return (
    <div className="fup-editor">
      <textarea value={valor} disabled={desativado} spellCheck={false} rows={8} onChange={(e) => onMudar(e.target.value)} />
      <div className="fup-acoes">
        <small>A IA também segue o prompt de atendimento (tom, pacotes, regras). Aqui vai só o que ela deve fazer no follow up.</small>
        {!desativado && valor.trim() !== padrao.trim() && <button className="wa-link" onClick={() => onMudar(padrao)}>Voltar ao padrão</button>}
        {!desativado && <button className="wa-botao-sec" onClick={testar} disabled={testando || !valor.trim()}>{testando ? 'Gerando…' : 'Testar'}</button>}
      </div>
      {previa && (
        <div className={`fup-previa ${previa.erro ? 'erro' : ''}`}>
          {previa.erro ? previa.erro : (
            <>
              <small>Exemplo para a conversa mais recente{previa.nome ? ` (${previa.nome})` : ''}, sem enviar:</small>
              <p>{previa.texto ?? 'A IA não gerou texto. Tente de novo ou ajuste as instruções.'}</p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
const minParaHora = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const horaParaMin = (h: string) => {
  const [a, b] = h.split(':').map(Number);
  return (a || 0) * 60 + (b || 0);
};
const duracaoFalada = (m: number) => `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}`;

// Duração em horas e minutos (ex.: 21 h 00 min), guardada como "HH:MM"
function CampoDuracao({ valor, onMudar }: { valor: string; onMudar: (v: string) => void }) {
  const [h, m] = valor.split(':');
  const montar = (hh: string, mm: string) => `${hh.replace(/\D/g, '').slice(0, 2)}:${mm.replace(/\D/g, '').slice(0, 2)}`;
  return (
    <div className="fu-duracao">
      <input type="number" min={0} max={23} inputMode="numeric" value={Number(h) || 0} onChange={(e) => onMudar(montar(e.target.value, m))} aria-label="horas" />
      <span>h</span>
      <input type="number" min={0} max={59} step={5} inputMode="numeric" value={Number(m) || 0} onChange={(e) => onMudar(montar(h, e.target.value))} aria-label="minutos" />
      <span>min</span>
    </div>
  );
}

/* ===== Áudio de follow: grava ou recebe um arquivo e converte para ogg/opus mono (formato do áudio gravado do WhatsApp) ===== */

const CRC_OGG = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let r = i << 24;
    for (let k = 0; k < 8; k++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
    t[i] = r >>> 0;
  }
  return t;
})();
function crcOgg(b: Uint8Array) {
  let c = 0;
  for (let i = 0; i < b.length; i++) c = ((c << 8) ^ CRC_OGG[((c >>> 24) & 0xff) ^ b[i]]) >>> 0;
  return c >>> 0;
}
// Quantas amostras (48 kHz) tem um pacote opus, pelo primeiro byte
function amostrasOpus(p: Uint8Array) {
  if (!p.length) return 0;
  const cfg = p[0] >> 3;
  const ms = cfg < 12 ? [10, 20, 40, 60][cfg % 4] : cfg < 16 ? [10, 20][cfg % 2] : [2.5, 5, 10, 20][cfg % 4];
  const c = p[0] & 3;
  const quadros = c === 0 ? 1 : c === 3 ? (p.length > 1 ? p[1] & 0x3f : 1) : 2;
  return Math.round(ms * 48 * quadros);
}
function paginaOgg(tipo: number, granulo: number, serie: number, seq: number, pacotes: Uint8Array[]) {
  const segs: number[] = [];
  let tam = 0;
  for (const p of pacotes) {
    let n = p.length;
    while (n >= 255) { segs.push(255); n -= 255; }
    segs.push(n);
    tam += p.length;
  }
  const pg = new Uint8Array(27 + segs.length + tam);
  const dv = new DataView(pg.buffer);
  pg.set([0x4f, 0x67, 0x67, 0x53], 0);
  pg[5] = tipo;
  dv.setUint32(6, granulo % 0x100000000, true);
  dv.setUint32(10, Math.floor(granulo / 0x100000000), true);
  dv.setUint32(14, serie, true);
  dv.setUint32(18, seq, true);
  pg[26] = segs.length;
  pg.set(segs, 27);
  let pos = 27 + segs.length;
  for (const p of pacotes) { pg.set(p, pos); pos += p.length; }
  dv.setUint32(22, crcOgg(pg), true);
  return pg;
}
function montarOggOpus(pacotes: Uint8Array[], preSkip: number) {
  const serie = Math.floor(Math.random() * 0x7fffffff);
  const head = new Uint8Array(19);
  head.set([0x4f, 0x70, 0x75, 0x73, 0x48, 0x65, 0x61, 0x64], 0); // OpusHead
  const hv = new DataView(head.buffer);
  head[8] = 1; head[9] = 1; // versão 1, mono
  hv.setUint16(10, preSkip, true);
  hv.setUint32(12, 48000, true);
  const vendor = new TextEncoder().encode('Inner');
  const tags = new Uint8Array(8 + 4 + vendor.length + 4);
  tags.set([0x4f, 0x70, 0x75, 0x73, 0x54, 0x61, 0x67, 0x73], 0); // OpusTags
  new DataView(tags.buffer).setUint32(8, vendor.length, true);
  tags.set(vendor, 12);
  const partes: Uint8Array[] = [paginaOgg(2, 0, serie, 0, [head]), paginaOgg(0, 0, serie, 1, [tags])];
  let granulo = 0;
  let seq = 2;
  for (let i = 0; i < pacotes.length; i += 50) {
    const grupo = pacotes.slice(i, i + 50);
    for (const p of grupo) granulo += amostrasOpus(p);
    partes.push(paginaOgg(i + 50 >= pacotes.length ? 4 : 0, granulo, serie, seq++, grupo));
  }
  const total = partes.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of partes) { out.set(p, pos); pos += p.length; }
  return out;
}
function oggOpusMono(b: Uint8Array) {
  const s = String.fromCharCode.apply(null, Array.prototype.slice.call(b.subarray(0, 80)) as number[]);
  const i = s.indexOf('OpusHead');
  return s.indexOf('OggS') === 0 && i >= 0 && b[i + 9] === 1;
}
// Qualquer áudio que o navegador abre (gravação, mp3, m4a, ogg) vira ogg/opus mono 48 kHz
async function paraOggOpus(arquivo: Blob): Promise<Uint8Array> {
  const bruto = new Uint8Array(await arquivo.arrayBuffer());
  if (oggOpusMono(bruto)) return bruto;
  const w = window as unknown as { AudioEncoder?: any; AudioData?: any; AudioContext?: any; webkitAudioContext?: any; OfflineAudioContext?: any };
  if (!w.AudioEncoder || !w.AudioData) throw new Error('Este navegador não consegue converter o áudio. Use o Chrome ou o Edge, ou envie o arquivo de áudio do próprio WhatsApp (.ogg).');
  const Ctx = w.AudioContext || w.webkitAudioContext;
  const ctx = new Ctx();
  const dec: AudioBuffer = await ctx.decodeAudioData(bruto.buffer.slice(0));
  ctx.close?.();
  const n = Math.ceil(dec.duration * 48000);
  const off = new w.OfflineAudioContext(1, n, 48000);
  const fonte = off.createBufferSource();
  fonte.buffer = dec;
  fonte.connect(off.destination);
  fonte.start();
  const mono: Float32Array = (await off.startRendering()).getChannelData(0);
  const pacotes: Uint8Array[] = [];
  let erroEnc: Error | null = null;
  const enc = new w.AudioEncoder({
    output: (chunk: any) => { const d = new Uint8Array(chunk.byteLength); chunk.copyTo(d); pacotes.push(d); },
    error: (e: Error) => { erroEnc = e; },
  });
  enc.configure({ codec: 'opus', sampleRate: 48000, numberOfChannels: 1, bitrate: 32000 });
  const passo = 48000;
  for (let i = 0; i < mono.length; i += passo) {
    const parte = mono.slice(i, Math.min(mono.length, i + passo));
    enc.encode(new w.AudioData({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: parte.length, numberOfChannels: 1, timestamp: Math.round((i / 48000) * 1e6), data: parte }));
  }
  await enc.flush();
  enc.close();
  if (erroEnc) throw erroEnc;
  if (!pacotes.length) throw new Error('Não consegui converter o áudio.');
  return montarOggOpus(pacotes, 312);
}
function paraBase64(b: Uint8Array) {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, Array.prototype.slice.call(b.subarray(i, i + 0x8000)) as number[]);
  return btoa(s);
}

// Grava pelo microfone ou recebe um arquivo, converte e sobe; devolve o endereço do áudio
function GravadorAudio({ senha, etapa, url, onMudar, desativado }: { senha: string; etapa: number; url: string | null; onMudar: (url: string) => void; desativado?: boolean }) {
  const [gravando, setGravando] = useState(false);
  const [segundos, setSegundos] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const rec = useRef<MediaRecorder | null>(null);
  const partes = useRef<Blob[]>([]);
  const relogio = useRef<ReturnType<typeof setInterval> | null>(null);

  async function subir(b: Blob) {
    setOcupado(true);
    setErro('');
    try {
      const ogg = await paraOggOpus(b);
      if (ogg.length > 512 * 1024) throw new Error('Áudio longo demais: o WhatsApp só mostra como áudio gravado até uns 2 minutos.');
      const r = await chamar<{ url: string }>(senha, { acao: 'audio_salvar', etapa, audio_b64: paraBase64(ogg) }, FOLLOW_URL);
      onMudar(r.url);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setOcupado(false);
    }
  }
  async function comecar() {
    setErro('');
    try {
      const fluxo = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
      const m = new MediaRecorder(fluxo);
      partes.current = [];
      m.ondataavailable = (e) => { if (e.data.size) partes.current.push(e.data); };
      m.onstop = () => {
        fluxo.getTracks().forEach((t) => t.stop());
        if (relogio.current) clearInterval(relogio.current);
        setGravando(false);
        subir(new Blob(partes.current, { type: m.mimeType }));
      };
      rec.current = m;
      m.start();
      setSegundos(0);
      setGravando(true);
      relogio.current = setInterval(() => setSegundos((s) => s + 1), 1000);
    } catch {
      setErro('Não consegui usar o microfone. Libere o acesso no navegador ou envie um arquivo.');
    }
  }
  return (
    <div className="fu-audio">
      {url && !gravando && <audio controls src={url} preload="none" />}
      {!url && !gravando && <small className="apr-falta">Nenhum áudio ainda. Enquanto não tiver, este follow é pulado.</small>}
      {!desativado && (
        <div className="fu-audio-botoes">
          {!gravando ? (
            <button type="button" className="wa-botao-sec" disabled={ocupado} onClick={comecar}>● {url ? 'Gravar de novo' : 'Gravar áudio'}</button>
          ) : (
            <button type="button" className="wa-botao-pri fu-gravando" onClick={() => rec.current?.stop()}>■ Parar ({Math.floor(segundos / 60)}:{String(segundos % 60).padStart(2, '0')})</button>
          )}
          <label className={`wa-botao-sec fu-arquivo ${ocupado || gravando ? 'desativado' : ''}`}>
            Enviar arquivo
            <input type="file" accept="audio/*,.ogg,.opus" disabled={ocupado || gravando} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) subir(f); }} />
          </label>
          {ocupado && <small>Convertendo e salvando…</small>}
        </div>
      )}
      {erro && <div className="wa-prompt-msg erro">{erro}</div>}
    </div>
  );
}

type TipoFollow = 'audio' | 'texto' | 'ia';
type CfgUmFollow = { ativo: boolean; de: number; ate: number; tipo: TipoFollow; audio_url: string | null; texto: string; prompt: string };
type ResumoFollow = { enviados: number; responderam: number; viraram_cliente: number };

const NOME_TIPO_FOLLOW: Record<TipoFollow, string> = { audio: 'Áudio gravado', texto: 'Texto fixo', ia: 'A IA escreve' };
const prontoFollow = (f: CfgUmFollow) => f.tipo === 'audio' ? Boolean(f.audio_url) : f.tipo === 'texto' ? Boolean(f.texto.trim()) : true;

function CartaoFollow({ n, f, senha, padraoPrompt, onMudar, resumo, desativado }: {
  n: 1 | 2; f: CfgUmFollow; senha: string; padraoPrompt: string; onMudar: (f: CfgUmFollow) => void; resumo?: ResumoFollow; desativado?: boolean;
}) {
  const [telTeste, setTelTeste] = useState('');
  const [testando, setTestando] = useState(false);
  const [msgTeste, setMsgTeste] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const muda = (p: Partial<CfgUmFollow>) => onMudar({ ...f, ...p });
  async function testar() {
    setTestando(true);
    setMsgTeste(null);
    try {
      await chamar(senha, { acao: 'testar_envio', etapa: n, tel: telTeste, follow: f }, FOLLOW_URL);
      setMsgTeste({ tipo: 'ok', texto: 'Enviado. Confira no WhatsApp.' });
    } catch (e) {
      setMsgTeste({ tipo: 'erro', texto: (e as Error).message });
    } finally {
      setTestando(false);
    }
  }
  return (
    <div className={`fu-cartao ${f.ativo ? '' : 'desligado'}`}>
      <div className="fu-cartao-topo">
        <div>
          <b>Follow {n}</b>
          <small>{f.ativo ? (prontoFollow(f) ? `${NOME_TIPO_FOLLOW[f.tipo]}, de ${duracaoFalada(f.de)} a ${duracaoFalada(f.ate)} depois da última mensagem do lead` : 'Ligado, mas falta o conteúdo: enquanto isso ele é pulado') : 'Desligado'}</small>
        </div>
        <label className="wa-interruptor compacto">
          <input type="checkbox" checked={f.ativo} disabled={desativado} onChange={(e) => muda({ ativo: e.target.checked })} />
          <span className="wa-interruptor-trilho"><span /></span>
        </label>
      </div>

      <div className="fu-tipos" role="group" aria-label={`Tipo do follow ${n}`}>
        {(['audio', 'texto', 'ia'] as TipoFollow[]).map((t) => (
          <button key={t} type="button" className={`wa-chip ${f.tipo === t ? 'ativo' : ''}`} disabled={desativado} onClick={() => muda({ tipo: t })}>{NOME_TIPO_FOLLOW[t]}</button>
        ))}
      </div>

      <div className="adm-campos fu-tempos">
        <label>
          <span>Enviar a partir de</span>
          <CampoDuracao valor={minParaHora(f.de)} onMudar={(v) => muda({ de: horaParaMin(v) })} />
        </label>
        <label>
          <span>Até no máximo</span>
          <CampoDuracao valor={minParaHora(f.ate)} onMudar={(v) => muda({ ate: horaParaMin(v) })} />
        </label>
      </div>
      <small className="est-dica">Contado a partir da última mensagem do lead. Se ele passar da janela sem receber (por exemplo, respondeu e parou de novo), este follow é pulado. Precisa ser antes de 24h.</small>

      {f.tipo === 'audio' && (
        <div className="fup-bloco">
          <b>Áudio</b>
          <GravadorAudio senha={senha} etapa={n} url={f.audio_url} desativado={desativado} onMudar={(url) => muda({ audio_url: url })} />
          <small className="est-dica">Chega para o lead como áudio gravado na hora (com a bolinha de voz), não como arquivo encaminhado.</small>
        </div>
      )}
      {f.tipo === 'texto' && (
        <div className="fup-bloco">
          <b>Mensagem</b>
          <textarea className="fu-texto" rows={4} value={f.texto} disabled={desativado} placeholder="Oi {nome}, ficou alguma dúvida? 😊" onChange={(e) => muda({ texto: e.target.value })} />
          <small className="est-dica">Use {'{nome}'} para colocar o primeiro nome do lead.</small>
        </div>
      )}
      {f.tipo === 'ia' && (
        <div className="fup-bloco">
          <b>Instruções para a IA</b>
          <EditorPromptFollow senha={senha} valor={f.prompt || padraoPrompt} onMudar={(v) => muda({ prompt: v.trim() === padraoPrompt.trim() ? '' : v })} padrao={padraoPrompt} desativado={desativado} />
          {n === 2 && <small className="est-dica">Um número com instruções próprias (Estratégias, Por número) usa as dele no follow 2.</small>}
        </div>
      )}

      {!desativado && (
        <div className="fu-teste">
          <input value={telTeste} inputMode="tel" placeholder="Seu WhatsApp para teste (5551...)" onChange={(e) => setTelTeste(e.target.value.replace(/[^\d]/g, ''))} />
          <button type="button" className="wa-botao-sec" disabled={testando || telTeste.length < 12 || !prontoFollow(f)} onClick={testar}>{testando ? 'Enviando…' : 'Enviar teste'}</button>
          <small>O número precisa ter mandado mensagem para a empresa nas últimas 24h.</small>
        </div>
      )}
      {msgTeste && <div className={`wa-prompt-msg ${msgTeste.tipo}`}>{msgTeste.texto}</div>}

      {resumo && resumo.enviados > 0 && (
        <div className="adm-grade fu-resumo">
          <div><span>Enviados no período</span><b>{resumo.enviados}</b></div>
          <div><span>Responderam</span><b>{resumo.responderam} ({Math.round((resumo.responderam / resumo.enviados) * 100)}%)</b></div>
          <div><span>Viraram cliente</span><b>{resumo.viraram_cliente}</b></div>
        </div>
      )}
    </div>
  );
}

function FollowupConfig({ senha, onErro, inicio, fim }: { senha: string; onErro: (e: unknown) => void; inicio: string; fim: string }) {
  const [cfg, setCfg] = useState<CfgFollow | null>(null);
  const [f1, setF1] = useState<CfgUmFollow | null>(null);
  const [f2, setF2] = useState<CfgUmFollow | null>(null);
  const papelFollow = usePapel();
  const so = papelFollow === 'espectador';
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);

  const carregar = useCallback(async () => {
    try {
      const r = await chamar<CfgFollow>(senha, { acao: 'config_ler', inicio, fim }, FOLLOW_URL);
      setCfg(r);
      if (r.follows) { setF1(r.follows.f1); setF2(r.follows.f2); }
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e);
      else setMsg({ tipo: 'erro', texto: err.message });
    }
  }, [senha, inicio, fim, onErro]);
  useEffect(() => { carregar(); }, [carregar]);

  async function salvar(extra: Partial<{ ativo: boolean }> = {}) {
    setSalvando(true);
    setMsg(null);
    try {
      const r = await chamar<CfgFollow>(senha, { acao: 'follows_salvar', f1, f2, ...extra }, FOLLOW_URL);
      setCfg((c) => ({ ...r, resumo: c?.resumo ?? null }));
      if (r.follows) { setF1(r.follows.f1); setF2(r.follows.f2); }
      setMsg({ tipo: 'ok', texto: extra.ativo === undefined ? 'Follow ups salvos.' : extra.ativo ? 'Follow up ligado.' : 'Follow up desligado.' });
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e);
      else setMsg({ tipo: 'erro', texto: err.message });
    } finally {
      setSalvando(false);
    }
  }

  const mudou = Boolean(cfg?.follows && f1 && f2 && JSON.stringify({ f1, f2 }) !== JSON.stringify(cfg.follows));
  const pe = cfg?.resumo?.por_etapa ?? {};

  return (
    <section className="adm-bloco">
      <h3>Follow up automático</h3>
      {!cfg || !f1 || !f2 ? (
        <div className="wa-carregando">Carregando…</div>
      ) : (
        <>
          <label className="wa-interruptor">
            <input type="checkbox" checked={cfg.ativo} disabled={salvando || so} onChange={(e) => salvar({ ativo: e.target.checked })} />
            <span className="wa-interruptor-trilho"><span /></span>
            <span className="wa-interruptor-texto">
              <strong>{cfg.ativo ? 'Ligado' : 'Desligado'}</strong>
              <small>{cfg.ativo ? 'Quando a conversa para numa pergunta nossa, o lead recebe o follow 1 e depois o follow 2, uma vez cada. Quem já virou cliente não recebe.' : 'Nenhum follow up será enviado.'}</small>
            </span>
          </label>
          <div className="fu-grade">
            <CartaoFollow n={1} f={f1} senha={senha} padraoPrompt={cfg.prompt_padrao ?? FOLLOW_PROMPT_PADRAO} onMudar={setF1} resumo={pe['1']} desativado={so} />
            <CartaoFollow n={2} f={f2} senha={senha} padraoPrompt={cfg.prompt_padrao ?? FOLLOW_PROMPT_PADRAO} onMudar={setF2} resumo={pe['2']} desativado={so} />
          </div>
          {!so && (
            <div className="wa-prompt-acoes">
              {mudou && <button className="wa-botao-sec" disabled={salvando} onClick={() => { setF1(cfg.follows!.f1); setF2(cfg.follows!.f2); }}>Desfazer</button>}
              <button className="wa-botao-pri" onClick={() => salvar()} disabled={salvando || !mudou}>{salvando ? 'Salvando…' : 'Salvar follow ups'}</button>
            </div>
          )}
        </>
      )}
      {msg && <div className={`wa-prompt-msg ${msg.tipo}`}>{msg.texto}</div>}
    </section>
  );
}

/* ===== Follows específicos: loja (depois do link), prova social (follow 3) e lembrete da loja (follow 4) ===== */
type CfgLoja = { ativo: boolean; minutos: number; ate: number; texto: string };
type CfgF3 = { ativo: boolean; de: number; ate: number; intervalo: number; numeros: string[]; imagem_url: string | null; texto: string };
type CfgF4 = { ativo: boolean; de: number; ate: number; intervalo: number; texto: string; video_url?: string | null };
const VIDEO_F4_PADRAO = 'https://innersocial.com.br/inner/como-funciona.mp4';
type DadosEspeciais = { loja: CfgLoja; f3: CfgF3; f4: CfgF4; numeros: { phone_number_id: string; rotulo: string }[] };

function TesteEspecial({ senha, corpo, pronto, url }: { senha: string; corpo: (tel: string) => Record<string, unknown>; pronto: boolean; url?: string }) {
  const [tel, setTel] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  async function testar() {
    setEnviando(true); setMsg(null);
    try {
      await chamar(senha, corpo(tel), url ?? FOLLOW_URL);
      setMsg({ tipo: 'ok', texto: 'Enviado. Confira no WhatsApp.' });
    } catch (e) { setMsg({ tipo: 'erro', texto: (e as Error).message }); } finally { setEnviando(false); }
  }
  return (
    <>
      <div className="fu-teste">
        <input value={tel} inputMode="tel" placeholder="Seu WhatsApp para teste (5551...)" onChange={(e) => setTel(e.target.value.replace(/[^\d]/g, ''))} />
        <button type="button" className="wa-botao-sec" disabled={enviando || tel.length < 12 || !pronto} onClick={testar}>{enviando ? 'Enviando…' : 'Enviar teste'}</button>
        <small>Envia o que está salvo. O número precisa ter falado com a empresa nas últimas 24h.</small>
      </div>
      {msg && <div className={`wa-prompt-msg ${msg.tipo}`}>{msg.texto}</div>}
    </>
  );
}

function FollowsEspeciais({ senha, onErro }: { senha: string; onErro: (e: unknown) => void }) {
  const so = usePapel() === 'espectador';
  const [salvo, setSalvo] = useState<DadosEspeciais | null>(null);
  const [loja, setLoja] = useState<CfgLoja | null>(null);
  const [f3, setF3] = useState<CfgF3 | null>(null);
  const [f4, setF4] = useState<CfgF4 | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [subindo, setSubindo] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);

  const carregar = useCallback(async () => {
    try {
      const r = await chamar<DadosEspeciais>(senha, { acao: 'especiais_ler' }, FOLLOW_URL);
      setSalvo(r); setLoja(r.loja); setF3(r.f3); setF4(r.f4);
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e); else setMsg({ tipo: 'erro', texto: err.message });
    }
  }, [senha, onErro]);
  useEffect(() => { carregar(); }, [carregar]);

  const mudou = Boolean(salvo && JSON.stringify({ loja, f3, f4 }) !== JSON.stringify({ loja: salvo.loja, f3: salvo.f3, f4: salvo.f4 }));

  async function salvar() {
    setSalvando(true); setMsg(null);
    try {
      const r = await chamar<DadosEspeciais>(senha, { acao: 'especiais_salvar', loja, f3, f4 }, FOLLOW_URL);
      const novo = { ...salvo!, loja: r.loja, f3: r.f3, f4: r.f4 };
      setSalvo(novo); setLoja(r.loja); setF3(r.f3); setF4(r.f4);
      setMsg({ tipo: 'ok', texto: 'Follows específicos salvos.' });
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e); else setMsg({ tipo: 'erro', texto: err.message });
    } finally { setSalvando(false); }
  }

  async function subirImagem(arq: File | undefined) {
    if (!arq || !f3) return;
    setSubindo(true); setMsg(null);
    try {
      const b64 = await new Promise<string>((ok, falha) => {
        const fr = new FileReader();
        fr.onload = () => ok(String(fr.result).replace(/^data:[^,]+,/, ''));
        fr.onerror = () => falha(new Error('Não consegui ler a imagem.'));
        fr.readAsDataURL(arq);
      });
      const r = await chamar<{ url: string }>(senha, { acao: 'imagem_f3', imagem_b64: b64, tipo: arq.type || 'image/jpeg' }, FOLLOW_URL);
      setF3({ ...f3, imagem_url: r.url });
    } catch (e) { setMsg({ tipo: 'erro', texto: (e as Error).message }); } finally { setSubindo(false); }
  }

  return (
    <section className="adm-bloco">
      <h3>Follows específicos</h3>
      <p className="est-dica">Mensagens para situações certas, além dos follows 1 e 2. Todas saem dentro das 24h da última mensagem do lead (regra da Meta).</p>
      {!loja || !f3 || !f4 || !salvo ? (
        <div className="wa-carregando">Carregando…</div>
      ) : (
        <>
          <div className="fu-grade">
            <div className={`fu-cartao ${loja.ativo ? '' : 'desligado'}`}>
              <div className="fu-cartao-topo">
                <div>
                  <b>Follow da loja</b>
                  <small>Quando a IA manda o link da loja e o lead não responde: sai {loja.minutos} min depois do link. Quem já pagou na loja não recebe.</small>
                </div>
                <label className="wa-interruptor compacto">
                  <input type="checkbox" checked={loja.ativo} disabled={so} onChange={(e) => setLoja({ ...loja, ativo: e.target.checked })} />
                  <span className="wa-interruptor-trilho"><span /></span>
                </label>
              </div>
              <div className="adm-campos fu-tempos">
                <label><span>Enviar depois do link</span><CampoDuracao valor={minParaHora(loja.minutos)} onMudar={(v) => setLoja({ ...loja, minutos: horaParaMin(v) })} /></label>
                <label><span>Só até</span><CampoDuracao valor={minParaHora(loja.ate)} onMudar={(v) => setLoja({ ...loja, ate: horaParaMin(v) })} /></label>
              </div>
              <div className="fup-bloco">
                <b>Mensagem</b>
                <textarea className="fu-texto" rows={4} value={loja.texto} disabled={so} onChange={(e) => setLoja({ ...loja, texto: e.target.value })} />
                <small className="est-dica">Use {'{nome}'} para o primeiro nome do lead. Depois deste follow, o lead não recebe os follows 1 e 2.</small>
              </div>
              {!so && <TesteEspecial senha={senha} pronto={!!salvo.loja.texto.trim()} corpo={(tel) => ({ acao: 'testar_loja', qual: 'loja', tel })} />}
            </div>

            <div className={`fu-cartao ${f3.ativo ? '' : 'desligado'}`}>
              <div className="fu-cartao-topo">
                <div>
                  <b>Follow 3, prova social</b>
                  <small>Imagem com legenda, depois do follow 2, a partir de {duracaoFalada(f3.de)} da última mensagem do lead e pelo menos {duracaoFalada(f3.intervalo)} depois do follow anterior.</small>
                </div>
                <label className="wa-interruptor compacto">
                  <input type="checkbox" checked={f3.ativo} disabled={so} onChange={(e) => setF3({ ...f3, ativo: e.target.checked })} />
                  <span className="wa-interruptor-trilho"><span /></span>
                </label>
              </div>
              <div className="adm-campos fu-tempos">
                <label><span>Enviar a partir de</span><CampoDuracao valor={minParaHora(f3.de)} onMudar={(v) => setF3({ ...f3, de: horaParaMin(v) })} /></label>
                <label><span>Intervalo do follow anterior</span><CampoDuracao valor={minParaHora(f3.intervalo)} onMudar={(v) => setF3({ ...f3, intervalo: horaParaMin(v) })} /></label>
              </div>
              <div className="fup-bloco">
                <b>Números</b>
                <div className="fu-tipos">
                  {salvo.numeros.map((n) => {
                    const on = f3.numeros.includes(n.phone_number_id);
                    return <button key={n.phone_number_id} type="button" disabled={so} className={`wa-chip ${on ? 'ativo' : ''}`}
                      onClick={() => setF3({ ...f3, numeros: on ? f3.numeros.filter((x) => x !== n.phone_number_id) : [...f3.numeros, n.phone_number_id] })}>{n.rotulo}</button>;
                  })}
                </div>
              </div>
              <div className="fup-bloco">
                <b>Imagem</b>
                {f3.imagem_url && <img src={f3.imagem_url} alt="Imagem da prova social" style={{ maxWidth: 180, borderRadius: 8, border: '1px solid var(--wa-borda)' }} />}
                {!so && <label className="wa-botao-sec" style={{ width: 'fit-content', cursor: 'pointer' }}>
                  {subindo ? 'Enviando imagem…' : f3.imagem_url ? 'Trocar imagem' : 'Escolher imagem'}
                  <input type="file" accept="image/*" hidden disabled={subindo} onChange={(e) => subirImagem(e.target.files?.[0])} />
                </label>}
              </div>
              <div className="fup-bloco">
                <b>Legenda</b>
                <textarea className="fu-texto" rows={5} value={f3.texto} disabled={so} onChange={(e) => setF3({ ...f3, texto: e.target.value })} />
              </div>
              {!so && <TesteEspecial senha={senha} pronto={!!salvo.f3.imagem_url && !!salvo.f3.texto.trim()} corpo={(tel) => ({ acao: 'testar_f3', tel })} />}
            </div>

            <div className={`fu-cartao ${f4.ativo ? '' : 'desligado'}`}>
              <div className="fu-cartao-topo">
                <div>
                  <b>Follow 4, lembrete da loja</b>
                  <small>Último follow, antes de fechar as 24h: de {duracaoFalada(f4.de)} a {duracaoFalada(f4.ate)} depois da última mensagem do lead, para quem já recebeu o follow 2 ou 3. Vale para todos os números com follow ligado.</small>
                </div>
                <label className="wa-interruptor compacto">
                  <input type="checkbox" checked={f4.ativo} disabled={so} onChange={(e) => setF4({ ...f4, ativo: e.target.checked })} />
                  <span className="wa-interruptor-trilho"><span /></span>
                </label>
              </div>
              <div className="adm-campos fu-tempos">
                <label><span>Enviar a partir de</span><CampoDuracao valor={minParaHora(f4.de)} onMudar={(v) => setF4({ ...f4, de: horaParaMin(v) })} /></label>
                <label><span>Até no máximo</span><CampoDuracao valor={minParaHora(f4.ate)} onMudar={(v) => setF4({ ...f4, ate: horaParaMin(v) })} /></label>
              </div>
              <div className="fup-bloco">
                <b>Mensagem</b>
                <textarea className="fu-texto" rows={6} value={f4.texto} disabled={so} onChange={(e) => setF4({ ...f4, texto: e.target.value })} />
                <small className="est-dica">Use {'{nome}'} para o primeiro nome do lead. Precisa terminar antes de 23h50 da última mensagem dele.</small>
              </div>
              <div className="fup-bloco">
                <b>Vídeo</b>
                <div className="fu-tipos">
                  <button type="button" disabled={so} className={`wa-chip ${f4.video_url ? 'ativo' : ''}`} onClick={() => setF4({ ...f4, video_url: VIDEO_F4_PADRAO })}>Com o vídeo da loja</button>
                  <button type="button" disabled={so} className={`wa-chip ${!f4.video_url ? 'ativo' : ''}`} onClick={() => setF4({ ...f4, video_url: null })}>Só texto</button>
                </div>
                {f4.video_url && <video src={f4.video_url} controls preload="metadata" playsInline style={{ width: '100%', maxWidth: 320, borderRadius: 8, border: '1px solid var(--wa-borda)' }} />}
                <small className="est-dica">{f4.video_url ? 'O vídeo sai com a mensagem acima como legenda. Se o vídeo falhar, a mensagem vai só em texto.' : 'Sai só a mensagem em texto.'}</small>
              </div>
              {!so && <TesteEspecial senha={senha} pronto={!!salvo.f4.texto.trim()} corpo={(tel) => ({ acao: 'testar_loja', qual: 'f4', tel })} />}
            </div>
          </div>
          {!so && (
            <div className="wa-prompt-acoes">
              {mudou && <button className="wa-botao-sec" disabled={salvando} onClick={() => { setLoja(salvo.loja); setF3(salvo.f3); setF4(salvo.f4); }}>Desfazer</button>}
              <button className="wa-botao-pri" onClick={salvar} disabled={salvando || !mudou}>{salvando ? 'Salvando…' : 'Salvar follows específicos'}</button>
            </div>
          )}
        </>
      )}
      {msg && <div className={`wa-prompt-msg ${msg.tipo}`}>{msg.texto}</div>}
    </section>
  );
}


/* ===== Follow do pedido entregue: sai quando um pedido de engajamento de post é concluído ===== */
const ENTREGUE_URL = API.replace(/\/painel\/?$/, '/followup-entregue');
type CfgEntregue = { ativo: boolean; texto: string; padrao?: string; resumo?: { enviados: number; fora_janela: number } };

function FollowEntregue({ senha, onErro }: { senha: string; onErro: (e: unknown) => void }) {
  const so = usePapel() === 'espectador';
  const [salvo, setSalvo] = useState<CfgEntregue | null>(null);
  const [cfg, setCfg] = useState<CfgEntregue | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);

  const carregar = useCallback(async () => {
    try {
      const r = await chamar<CfgEntregue>(senha, { acao: 'ler' }, ENTREGUE_URL);
      setSalvo(r); setCfg(r);
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e); else setMsg({ tipo: 'erro', texto: err.message });
    }
  }, [senha, onErro]);
  useEffect(() => { carregar(); }, [carregar]);

  const mudou = Boolean(salvo && cfg && (salvo.ativo !== cfg.ativo || salvo.texto !== cfg.texto));

  async function salvar() {
    if (!cfg) return;
    setSalvando(true); setMsg(null);
    try {
      const r = await chamar<CfgEntregue>(senha, { acao: 'salvar', ativo: cfg.ativo, texto: cfg.texto }, ENTREGUE_URL);
      setSalvo(r); setCfg(r);
      setMsg({ tipo: 'ok', texto: 'Follow do pedido entregue salvo.' });
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e); else setMsg({ tipo: 'erro', texto: err.message });
    } finally { setSalvando(false); }
  }

  return (
    <section className="adm-bloco">
      <h3>Follow do pedido entregue</h3>
      <p className="est-dica">Sai na hora em que um pedido de engajamento de post fica concluído, pelo número que atendeu o cliente. Não sai em pedido só de seguidores, quando o cliente ainda tem outro pedido em andamento, com a IA pausada, ou fora das 24h da última mensagem dele (regra da Meta). No máximo um a cada 6h por cliente.</p>
      {!cfg || !salvo ? (
        <div className="wa-carregando">Carregando…</div>
      ) : (
        <>
          <div className="fu-grade">
            <div className={`fu-cartao ${cfg.ativo ? '' : 'desligado'}`}>
              <div className="fu-cartao-topo">
                <div>
                  <b>Pedido entregue</b>
                  <small>{salvo.resumo ? `Últimos 7 dias: ${salvo.resumo.enviados} enviados, ${salvo.resumo.fora_janela} fora da janela de 24h` : 'Agradece e oferece impulsionar outro post.'}</small>
                </div>
                <label className="wa-interruptor compacto">
                  <input type="checkbox" checked={cfg.ativo} disabled={so} onChange={(e) => setCfg({ ...cfg, ativo: e.target.checked })} />
                  <span className="wa-interruptor-trilho"><span /></span>
                </label>
              </div>
              <div className="fup-bloco">
                <b>Mensagem</b>
                <textarea className="fu-texto" rows={6} value={cfg.texto} disabled={so} onChange={(e) => setCfg({ ...cfg, texto: e.target.value })} />
                <small className="est-dica">Use {'{nome}'} para o primeiro nome do cliente.</small>
              </div>
              {!so && <TesteEspecial senha={senha} pronto={!!salvo.texto.trim()} url={ENTREGUE_URL} corpo={(tel) => ({ acao: 'testar', tel })} />}
            </div>
          </div>
          {!so && (
            <div className="wa-prompt-acoes">
              {mudou && <button className="wa-botao-sec" disabled={salvando} onClick={() => setCfg(salvo)}>Desfazer</button>}
              <button className="wa-botao-pri" onClick={salvar} disabled={salvando || !mudou}>{salvando ? 'Salvando…' : 'Salvar follow do pedido entregue'}</button>
            </div>
          )}
        </>
      )}
      {msg && <div className={`wa-prompt-msg ${msg.tipo}`}>{msg.texto}</div>}
    </section>
  );
}

/* ===== Aba Insights: avisos do comercial gerados 1x por dia ===== */

const INSIGHTS_URL = API.replace(/\/painel\/?$/, '/insights');
type ItemInsight = { tipo: 'oportunidade' | 'alerta' | 'positivo'; titulo: string; destaque: string; texto: string; acao: string };
type LoteInsights = { id: number; criado_em: string; itens: ItemInsight[] };
const TIPO_INSIGHT: Record<ItemInsight['tipo'], { nome: string; icone: string }> = {
  oportunidade: { nome: 'Oportunidade', icone: '💡' },
  alerta: { nome: 'Atenção', icone: '⚠️' },
  positivo: { nome: 'Funcionando', icone: '✅' },
};

function AbaInsights({ senha, onErro }: { senha: string; onErro: (e: unknown) => void }) {
  const papel = usePapel();
  const [atual, setAtual] = useState<LoteInsights | null>(null);
  const [anteriores, setAnteriores] = useState<LoteInsights[]>([]);
  const [carregado, setCarregado] = useState(false);
  const [gerando, setGerando] = useState(false);
  const [erro, setErro] = useState('');
  const [verAntigo, setVerAntigo] = useState<number | null>(null);

  const carregar = useCallback(async () => {
    try {
      const r = await chamar<{ atual: LoteInsights | null; anteriores: LoteInsights[] }>(senha, { acao: 'ler' }, INSIGHTS_URL);
      setAtual(r.atual);
      setAnteriores(r.anteriores ?? []);
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e); else setErro(err.message);
    } finally {
      setCarregado(true);
    }
  }, [senha, onErro]);
  useEffect(() => { carregar(); }, [carregar]);

  async function gerar() {
    setGerando(true);
    setErro('');
    try {
      await chamar(senha, { acao: 'gerar' }, INSIGHTS_URL);
      await carregar();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setGerando(false);
    }
  }

  const mostrado = verAntigo ? anteriores.find((a) => a.id === verAntigo) ?? atual : atual;
  const quandoTxt = (iso: string) => `${dataCurta(new Date(iso).toLocaleDateString('en-CA', { timeZone: TZ }))} às ${horaCurta(iso)}`;

  return (
    <div className="wa-prompt">
      <div className="adm">
        <div className="adm-topo">
          <div>
            <h2>Insights</h2>
            <p>Todo dia de manhã a IA olha os números do comercial dos últimos 30 e 7 dias e aponta o que está funcionando, o que merece atenção e o que testar.</p>
          </div>
          {papel !== 'espectador' && <button className="wa-botao-sec" onClick={gerar} disabled={gerando}>{gerando ? 'Analisando…' : 'Gerar agora'}</button>}
        </div>
        {erro && <div className="wa-prompt-msg erro">{erro}</div>}
        {!carregado ? <div className="wa-carregando">Carregando…</div> : !mostrado ? (
          <p className="dsp-nota">Ainda não há insights. Eles são gerados todo dia de manhã{papel !== 'espectador' ? ', ou clique em Gerar agora' : ''}.</p>
        ) : (
          <>
            <div className="ins-quando">
              <span>{verAntigo ? 'Análise anterior de' : 'Análise de'} {quandoTxt(mostrado.criado_em)}</span>
              {verAntigo && <button className="wa-link" onClick={() => setVerAntigo(null)}>Voltar para a mais recente</button>}
            </div>
            <div className="ins-grade">
              {mostrado.itens.map((i, k) => {
                const t = TIPO_INSIGHT[i.tipo] ?? TIPO_INSIGHT.oportunidade;
                return (
                  <article key={k} className={`ins-cartao ${i.tipo}`}>
                    <div className="ins-topo">
                      <span className="ins-tipo">{t.icone} {t.nome}</span>
                      {i.destaque && <strong className="ins-destaque">{i.destaque}</strong>}
                    </div>
                    <h3>{i.titulo}</h3>
                    <p>{i.texto}</p>
                    {i.acao && <p className="ins-acao"><b>O que fazer:</b> {i.acao}</p>}
                  </article>
                );
              })}
            </div>
            {anteriores.length > 0 && (
              <div className="ins-anteriores">
                <span>Análises anteriores:</span>
                {anteriores.map((a) => (
                  <button key={a.id} className={`wa-chip ${verAntigo === a.id ? 'ativo' : ''}`} onClick={() => setVerAntigo(a.id)}>{quandoTxt(a.criado_em)}</button>
                ))}
              </div>
            )}
            <p className="dsp-nota">Comparações com poucos casos aparecem marcadas como amostra pequena. Os números vêm das conversas, do Pipeline, dos pedidos e dos follow ups.</p>
          </>
        )}
      </div>
    </div>
  );
}

/* ===== Aba Loja (inner.kitek.com.br) ===== */

const LOJA_URL = API.replace(/\/painel\/?$/, '/loja');
const FORN_IDS_URL = API.replace(/\/painel\/?$/, '/fornecedor-ids');
type IdsForn = Record<string, { interno: number; status: string; fornecedor: string[] }>;
const PRIORIDADE_URL = API.replace(/\/painel\/?$/, '/prioridade');

// Chat prioridade: a IA marcou que algo parece errado ou faltando. A equipe resolve com um dos 3 botões.
function FaixaPrioridade({ senha, conversa, onResolvido, onErro }: {
  senha: string; conversa: Conversa; onResolvido: (tel: string, resultado: 'resolvido' | 'nao_problema' | 'pendente') => void; onErro: (e: unknown) => void;
}) {
  const [enviando, setEnviando] = useState<string | null>(null);
  const [nota, setNota] = useState('');
  const [explicar, setExplicar] = useState(false);
  if (!conversa.prioridade) return null;
  const resolver = async (resultado: 'resolvido' | 'nao_problema' | 'pendente') => {
    setEnviando(resultado);
    try {
      await chamar(senha, { acao: 'resolver', tel: conversa.tel, resultado, nota: resultado === 'nao_problema' ? nota : '' }, PRIORIDADE_URL);
      onResolvido(conversa.tel, resultado);
      setExplicar(false); setNota('');
    } catch (e) { onErro(e); } finally { setEnviando(null); }
  };
  return (
    <div className={`wa-faixa-prioridade ${conversa.prioridade === 'pendente' ? 'pendente' : ''}`}>
      <div className="wa-prio-topo">
        <b>{conversa.prioridade === 'pendente' ? '⏳ Prioridade pendente' : '⚠️ Prioridade'}</b>
        {conversa.prioridade_em && <small>{quando(conversa.prioridade_em)}</small>}
      </div>
      <p>{conversa.prioridade_motivo || 'A IA achou algo estranho nesta conversa.'}</p>
      {explicar && (
        <input className="wa-prio-nota" placeholder="Por que não era um problema? (opcional, a IA aprende com isso)" value={nota}
          onChange={(e) => setNota(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') resolver('nao_problema'); }} autoFocus />
      )}
      <div className="wa-prio-botoes">
        <button className="wa-prio-ok" disabled={Boolean(enviando)} onClick={() => resolver('resolvido')}>{enviando === 'resolvido' ? 'Salvando…' : '✅ Problema resolvido'}</button>
        <button className="wa-prio-nao" disabled={Boolean(enviando)} onClick={() => (explicar ? resolver('nao_problema') : setExplicar(true))}>
          {enviando === 'nao_problema' ? 'Salvando…' : explicar ? 'Confirmar: não era um problema' : '🙅 Não era um problema'}
        </button>
        {conversa.prioridade !== 'pendente' && (
          <button className="wa-prio-pend" disabled={Boolean(enviando)} onClick={() => resolver('pendente')}>{enviando === 'pendente' ? 'Salvando…' : '⏳ Pendente'}</button>
        )}
      </div>
    </div>
  );
}
type PedidoLoja = {
  id: number; codigo: string; rede: string; categoria: string; quantidade: number | null; descricao: string; link: string;
  whatsapp: string; email: string | null; valor: number; status: string; pagamento: string; obs: string | null;
  criado_em: string; pago_em: string | null; concluido_em: string | null; teste?: boolean;
};
type PacoteLoja = {
  id?: number; rede: string; categoria: string; quantidade: number | null; descricao: string | null; itens: string[] | null;
  preco: number; badge: string | null; alvo: 'perfil' | 'post'; ativo: boolean; ordem: number;
};
const STATUS_LOJA: { id: string; nome: string; cor: string }[] = [
  { id: 'aguardando_pagamento', nome: 'Aguardando Pix', cor: '#b7791f' },
  { id: 'pago', nome: 'Pago, lançar', cor: '#2f6fd6' },
  { id: 'em_andamento', nome: 'Em andamento', cor: '#7b2ff7' },
  { id: 'concluido', nome: 'Concluído', cor: '#00a884' },
  { id: 'cancelado', nome: 'Cancelado', cor: '#8696a0' },
];
const REDES_LOJA = ['instagram', 'tiktok', 'kwai', 'facebook', 'youtube', 'whatsapp', 'x'];
const NOME_REDE: Record<string, string> = { instagram: 'Instagram', tiktok: 'TikTok', kwai: 'Kwai', facebook: 'Facebook', youtube: 'YouTube', whatsapp: 'WhatsApp', x: 'X (Twitter)' };
const SITE_LOJA = 'https://innersocial.com.br';

/* ===== Loja > Disparos: lembrete no WhatsApp para Pix gerado e não pago ===== */
type CfgLembrete = { ativo: boolean; valor_minimo: number; minutos: number; ate_horas: number; template: string };
type DadosLembrete = {
  config: CfgLembrete; numero: string; modelo: { name: string; status: string; category: string; rejected_reason?: string } | null;
  resumo: { enviados: number; pagaram: number; recuperado: number };
  ultimos: { codigo: string; whatsapp: string; descricao: string; valor: number; status: string; criado_em: string; lembrete_pix_em: string; pago_em: string | null; lembrete_pix_erro: string | null }[];
};
const STATUS_MODELO: Record<string, string> = { APPROVED: 'Aprovado', PENDING: 'Em análise na Meta', REJECTED: 'Reprovado', PAUSED: 'Pausado pela Meta', DISABLED: 'Desativado' };
function LojaDisparos({ senha, onErro }: { senha: string; onErro: (e: unknown) => void }) {
  const papel = usePapel();
  const [d, setD] = useState<DadosLembrete | null>(null);
  const [form, setForm] = useState({ ativo: true, valor_minimo: '14,90', minutos: '5', ate_horas: '6' });
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const carregar = useCallback(async () => {
    try {
      const r = await chamar<DadosLembrete>(senha, { acao: 'lembrete_pix_config' }, CENTRAL_URL);
      setD(r);
      setForm({ ativo: r.config.ativo, valor_minimo: r.config.valor_minimo.toFixed(2).replace('.', ','), minutos: String(r.config.minutos), ate_horas: String(r.config.ate_horas).replace('.', ',') });
    } catch (e) { onErro(e); }
  }, [senha, onErro]);
  useEffect(() => { carregar(); }, [carregar]);
  async function salvar(extra?: Partial<typeof form>) {
    const f = { ...form, ...extra };
    setOcupado(true); setMsg(null);
    try {
      await chamar(senha, { acao: 'lembrete_pix_salvar', ativo: f.ativo, valor_minimo: f.valor_minimo, minutos: f.minutos, ate_horas: f.ate_horas }, CENTRAL_URL);
      setMsg({ tipo: 'ok', texto: 'Salvo. Já vale para os próximos pedidos.' });
      await carregar();
    } catch (e) { setMsg({ tipo: 'erro', texto: (e as Error).message }); } finally { setOcupado(false); }
  }
  if (!d) return <div className="wa-carregando">Carregando…</div>;
  const so = papel === 'espectador';
  const st = d.modelo?.status ?? '';
  const taxa = d.resumo.enviados ? Math.round((d.resumo.pagaram / d.resumo.enviados) * 100) : 0;
  return (
    <>
      <section className="adm-bloco">
        <h3>Lembrete de Pix não pago</h3>
        <p className="dsp-nota">Quando um cliente gera o Pix na loja e não paga, ele recebe uma mensagem no WhatsApp com o botão <b>Pagar agora</b>, que abre a página do pedido com o Pix. Vai uma vez só por pedido, pelo {d.numero}. Quem pagou outro pedido nesse meio tempo não recebe.</p>
        <p className={`dsp-nota ${st === 'APPROVED' ? '' : 'com-aviso-gasto'}`}>
          Mensagem na Meta ({d.modelo?.name ?? d.config.template}): <b>{STATUS_MODELO[st] ?? (st || 'não encontrada')}</b>
          {st === 'PENDING' && ' · os disparos começam sozinhos quando for aprovada.'}
          {st === 'REJECTED' && ` · motivo: ${d.modelo?.rejected_reason ?? 'não informado'}. Me peça para ajustar o texto.`}
        </p>
        <div className="adm-campos disp-campos">
          <label className="rep-check disp-ativo">
            <input type="checkbox" checked={form.ativo} disabled={so || ocupado} onChange={(e) => { setForm((f) => ({ ...f, ativo: e.target.checked })); salvar({ ativo: e.target.checked }); }} />
            {form.ativo ? 'Disparos ligados' : 'Disparos desligados'}
          </label>
          <label><span>Valor mínimo do pedido (R$)</span><input value={form.valor_minimo} disabled={so} inputMode="decimal" onChange={(e) => setForm((f) => ({ ...f, valor_minimo: e.target.value.replace(/[^\d,.]/g, '') }))} /></label>
          <label><span>Mandar depois de quantos minutos sem pagar</span><input value={form.minutos} disabled={so} inputMode="numeric" onChange={(e) => setForm((f) => ({ ...f, minutos: e.target.value.replace(/\D/g, '') }))} /></label>
          <label><span>Não mandar para Pix gerado há mais de (horas)</span><input value={form.ate_horas} disabled={so} inputMode="decimal" onChange={(e) => setForm((f) => ({ ...f, ate_horas: e.target.value.replace(/[^\d,.]/g, '') }))} /></label>
        </div>
        {msg && <div className={`wa-prompt-msg ${msg.tipo}`}>{msg.texto}</div>}
        {!so && <div className="wa-prompt-acoes"><button className="wa-botao-pri" disabled={ocupado} onClick={() => salvar()}>{ocupado ? 'Salvando…' : 'Salvar'}</button></div>}
        <small className="est-dica">O sistema confere a cada minuto, então a mensagem sai até 1 minuto depois do tempo escolhido.</small>
      </section>

      <h3 className="com2-titulo">Resultado · últimos 30 dias</h3>
      <div className="com2-cards">
        <div className="com2-card"><span>Lembretes enviados</span><strong>{d.resumo.enviados}</strong><small>pedidos com Pix pendente</small></div>
        <div className="com2-card bom"><span>Pagaram depois</span><strong>{d.resumo.pagaram}</strong><small>{taxa}% dos lembretes</small></div>
        <div className="com2-card destaque"><span>Recuperado</span><strong>{din(d.resumo.recuperado)}</strong><small>vendas que estavam paradas</small></div>
      </div>
      {d.ultimos.length > 0 && (
        <div className="fin-tabela-rolagem">
          <table className="adm-tabela">
            <thead><tr><th>Pedido</th><th>Serviço</th><th>Valor</th><th>Lembrete</th><th>Situação</th></tr></thead>
            <tbody>
              {d.ultimos.map((p) => (
                <tr key={p.codigo}>
                  <td><b>{p.codigo}</b><br /><small>{formatarTel(p.whatsapp)}</small></td>
                  <td>{String(p.descricao).replace(/^Engajamento para post:\s*/, '')}</td>
                  <td>{din(Number(p.valor))}</td>
                  <td>{quando(p.lembrete_pix_em)}</td>
                  <td>{p.pago_em && p.pago_em > p.lembrete_pix_em ? '✅ Pagou' : p.lembrete_pix_erro ? `⚠️ ${p.lembrete_pix_erro.slice(0, 60)}` : p.status === 'cancelado' ? 'Pix vencido' : 'Ainda não pagou'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function AbaLoja({ senha, onErro }: { senha: string; onErro: (e: unknown) => void }) {
  const [parte, setParte] = useState<'pedidos' | 'clientes' | 'pacotes' | 'pagamento' | 'disparos'>('pedidos');
  const papel = usePapel();
  return (
    <div className="wa-prompt">
      <div className="adm">
        <div className="adm-topo">
          <div>
            <h2>Loja</h2>
            <p>Pedidos do site <a href={SITE_LOJA} target="_blank" rel="noreferrer">innersocial.com.br</a>, clientes, pacotes e pagamento.</p>
          </div>
        </div>
        <div className="mel-filtros">
          <button className={`wa-chip ${parte === 'pedidos' ? 'ativo' : ''}`} onClick={() => setParte('pedidos')}>Pedidos</button>
          <button className={`wa-chip ${parte === 'clientes' ? 'ativo' : ''}`} onClick={() => setParte('clientes')}>Clientes</button>
          <button className={`wa-chip ${parte === 'pacotes' ? 'ativo' : ''}`} onClick={() => setParte('pacotes')}>Pacotes e preços</button>
          <button className={`wa-chip ${parte === 'disparos' ? 'ativo' : ''}`} onClick={() => setParte('disparos')}>Disparos loja</button>
          {papel === 'dono' && <button className={`wa-chip ${parte === 'pagamento' ? 'ativo' : ''}`} onClick={() => setParte('pagamento')}>Pagamento</button>}
        </div>
        {parte === 'pedidos' && <LojaPedidos senha={senha} onErro={onErro} />}
        {parte === 'clientes' && <LojaClientes senha={senha} onErro={onErro} />}
        {parte === 'pacotes' && <LojaPacotes senha={senha} onErro={onErro} />}
        {parte === 'pagamento' && <LojaPagamento senha={senha} onErro={onErro} />}
        {parte === 'disparos' && <LojaDisparos senha={senha} onErro={onErro} />}
      </div>
    </div>
  );
}

function LojaPedidos({ senha, onErro }: { senha: string; onErro: (e: unknown) => void }) {
  const [filtro, setFiltro] = useState<string>('acao');
  const [busca, setBusca] = useState('');
  const [dados, setDados] = useState<{ pedidos: PedidoLoja[]; contagem: Record<string, number>; faturado: number } | null>(null);
  const [ocupado, setOcupado] = useState<number | null>(null);
  const [erro, setErro] = useState('');
  const [idsForn, setIdsForn] = useState<IdsForn>({});
  // Código que não é da loja: procura nos pedidos do WhatsApp para avisar
  const [doZap, setDoZap] = useState<NonNullable<ResultadoBusca['pedidos']>>([]);
  useEffect(() => {
    const q = busca.trim().replace(/^#/, '');
    setDoZap([]);
    if (q.length < 4) return;
    let vivo = true;
    const t = setTimeout(() => {
      chamar<ResultadoBusca>(senha, { acao: 'busca', q }, CENTRAL_URL)
        .then((r) => { if (vivo) setDoZap((r.pedidos ?? []).filter((p) => p.codigo && !(r.loja ?? []).some((l) => l.codigo === p.codigo))); })
        .catch(() => null);
    }, 400);
    return () => { vivo = false; clearTimeout(t); };
  }, [busca, senha]);

  const carregar = useCallback(async () => {
    try {
      const r = await chamar<{ pedidos: PedidoLoja[]; contagem: Record<string, number>; faturado: number }>(senha, { acao: 'admin_pedidos' }, LOJA_URL);
      setDados({ ...r, pedidos: r.pedidos.map((p) => ({ ...p, valor: Number(p.valor) })) });
      // ID do pedido no fornecedor, para pesquisar no painel dele
      chamar<{ ids: IdsForn }>(senha, { loja_ids: r.pedidos.map((p) => p.id) }, FORN_IDS_URL).then((x) => setIdsForn(x.ids)).catch(() => {});
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e); else setErro(err.message);
    }
  }, [senha, onErro]);
  useEffect(() => { carregar(); }, [carregar]);
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) carregar(); }, 30_000);
    return () => clearInterval(t);
  }, [carregar]);

  async function mudar(p: PedidoLoja, status: string) {
    setOcupado(p.id);
    try {
      await chamar(senha, { acao: 'admin_pedido_status', id: p.id, status }, LOJA_URL);
      setDados((d) => d && { ...d, pedidos: d.pedidos.map((x) => (x.id === p.id ? { ...x, status } : x)) });
      carregar();
    } catch (e) {
      onErro(e);
    } finally {
      setOcupado(null);
    }
  }

  if (!dados) return erro ? <div className="wa-prompt-msg erro">{erro}</div> : <div className="wa-carregando">Carregando…</div>;
  const c = dados.contagem;
  // Busca pelo código que o cliente passa (IN...), pelo WhatsApp ou por um pedaço do link; com busca, ignora o filtro de status
  const termo = busca.trim().toLowerCase();
  const soDigitos = termo.replace(/\D/g, '');
  const achou = (p: PedidoLoja) => p.codigo.toLowerCase().includes(termo.replace(/^#/, ''))
    || (soDigitos.length >= 3 && (idsForn[String(p.id)]?.fornecedor ?? []).some((f) => f.includes(soDigitos)))
    || (soDigitos.length >= 4 && String(p.whatsapp ?? '').includes(soDigitos))
    || (termo.length >= 4 && String(p.link ?? '').toLowerCase().includes(termo));
  const lista = termo
    ? dados.pedidos.filter(achou)
    : dados.pedidos.filter((p) =>
      filtro === 'todos' ? true : filtro === 'acao' ? p.status === 'aguardando_pagamento' || p.status === 'pago' : p.status === filtro);
  const proximo: Record<string, { status: string; rotulo: string }> = {
    aguardando_pagamento: { status: 'pago', rotulo: 'Confirmar Pix' },
    pago: { status: 'em_andamento', rotulo: 'Lançado no fornecedor' },
    em_andamento: { status: 'concluido', rotulo: 'Marcar concluído' },
  };

  return (
    <>
      <div className="adm-grade">
        <div><span>Precisam de ação</span><b>{(c.aguardando_pagamento ?? 0) + (c.pago ?? 0)}</b></div>
        <div><span>Em andamento</span><b>{c.em_andamento ?? 0}</b></div>
        <div><span>Faturado (pagos)</span><b>{dados.faturado.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</b></div>
      </div>
      <div className="mel-filtros">
        <button className={`wa-chip ${filtro === 'acao' ? 'ativo' : ''}`} onClick={() => setFiltro('acao')}>Precisam de ação <b>{(c.aguardando_pagamento ?? 0) + (c.pago ?? 0)}</b></button>
        {STATUS_LOJA.map((s) => (
          <button key={s.id} className={`wa-chip ${filtro === s.id ? 'ativo' : ''}`} onClick={() => setFiltro(s.id)}>{s.nome} <b>{c[s.id] ?? 0}</b></button>
        ))}
        <button className={`wa-chip ${filtro === 'todos' ? 'ativo' : ''}`} onClick={() => setFiltro('todos')}>Todos</button>
      </div>
      <div className="loja-busca">
        <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar pelo código do pedido (IN...), ID no fornecedor, WhatsApp ou link" aria-label="Buscar pedido da loja" />
        {busca && <button className="wa-link" onClick={() => setBusca('')}>Limpar</button>}
      </div>
      {termo && !lista.length && doZap.length > 0 && (
        <div className="apr-aviso loja-do-zap">
          <b>{doZap.length === 1 ? 'Esse pedido foi feito pelo WhatsApp' : `${doZap.length} pedidos feitos pelo WhatsApp`}</b>, não pela loja. Ele fica na aba <b>Aprovar</b>:
          <ul>
            {doZap.slice(0, 5).map((p) => (
              <li key={p.id}><b>{p.codigo}</b> · #{p.id} · {p.pacote ?? 'Pedido'}{p.valor ? ` · R$ ${Number(p.valor).toFixed(2).replace('.', ',')}` : ''} · {STATUS_FORN[p.status]?.nome ?? p.status} · {new Date(p.criado_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</li>
            ))}
          </ul>
        </div>
      )}
      {!lista.length ? (
        <div className="mel-vazio">{termo
          ? (doZap.length ? 'Nenhum pedido da loja com esse código.' : 'Nenhum pedido da loja nem do WhatsApp com esse código, WhatsApp ou link.')
          : filtro === 'acao' ? 'Nenhum pedido esperando ação.' : 'Nenhum pedido aqui.'}</div>
      ) : (
        <ul className="mel-lista">
          {lista.map((p) => {
            const st = STATUS_LOJA.find((s) => s.id === p.status);
            const prox = proximo[p.status];
            const linkAbrir = /^https?:\/\//.test(p.link) ? p.link : null;
            return (
              <li key={p.id} className="mel-item loja-pedido">
                <div className="loja-linha">
                  <b className="loja-codigo">{p.codigo}</b>{p.teste && <span className="loja-teste">TESTE</span>}
                  <span className="loja-status" style={{ color: st?.cor, borderColor: st?.cor }}>{st?.nome ?? p.status}</span>
                  <span className="loja-valor">{p.valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</span>
                </div>
                <div className="loja-desc">{NOME_REDE[p.rede] ?? p.rede} · {p.descricao}</div>
                <div className="loja-dados">
                  <span>Para: {linkAbrir ? <a href={linkAbrir} target="_blank" rel="noreferrer">{p.link}</a> : <b>{p.link}</b>}</span>
                  <span>WhatsApp: <a href={`https://wa.me/${p.whatsapp}`} target="_blank" rel="noreferrer">{formatarTel(p.whatsapp)}</a></span>
                  {p.email && <span>E-mail: {p.email}</span>}
                  <span>{p.pagamento === 'teste' ? 'Pedido de teste (sem pagamento)' : p.pagamento === 'mercadopago' || p.pagamento === 'pushinpay' ? 'Pix automático' : 'Pix manual'} · {quando(p.criado_em)}</span>
                  {p.obs && <span>Obs.: {p.obs}</span>}
                  {idsForn[String(p.id)] && (
                    <span>Fornecedor: {idsForn[String(p.id)].fornecedor.length
                      ? idsForn[String(p.id)].fornecedor.map((f) => (
                        <button key={f} className="wa-link" title="Copiar ID do pedido no fornecedor" onClick={() => { try { navigator.clipboard.writeText(f); } catch { /* ignora */ } }}><b>#{f}</b></button>
                      ))
                      : <b>ainda não enviado</b>} <small>(pedido interno #{idsForn[String(p.id)].interno})</small></span>
                  )}
                </div>
                <div className="loja-acoes">
                  {prox && <button className="wa-botao-pri" disabled={ocupado === p.id} onClick={() => mudar(p, prox.status)}>{prox.rotulo}</button>}
                  <select value={p.status} disabled={ocupado === p.id} onChange={(e) => mudar(p, e.target.value)} aria-label="Mudar status">
                    {STATUS_LOJA.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
                  </select>
                  <BotaoAbrirLink url={linkAbrir ?? p.link} />
                  <button className="wa-link" onClick={() => { try { navigator.clipboard.writeText(p.link); } catch { /* ignora */ } }}>Copiar link</button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

type PedidoDoCliente = {
  id: number; codigo: string; status: string; rede: string; categoria: string; descricao: string; quantidade: number | null;
  valor: number; link: string; criado_em: string; pago_em: string | null; concluido_em: string | null; fornecedor: string | null; fornecedor_id: number | null;
};
type ClienteLoja = {
  tel: string; email: string | null; nome: string | null; pedidos: number; pagos: number; gasto: number; abertos: number;
  primeira_compra: string | null; ultima_compra: string | null; ultimo_acesso: string | null; acessos: number | null; lista: PedidoDoCliente[];
};
const FORNECEDOR_STATUS: Record<string, string> = {
  aguardando: 'Esperando aprovação', enviando: 'Enviando', enviado: 'No fornecedor', parcial: 'Parcial', erro: 'Erro no envio', concluido: 'Entregue', recusado: 'Recusado',
};

/* ===== Filtro de números em lista suspensa (abre ao tocar, marca vários) ===== */
function SeletorNumeros({ numeros, escolhidos, onMudar, qtd, total }: {
  numeros: NumeroConta[]; escolhidos: string[]; onMudar: (v: string[]) => void; qtd: Record<string, number>; total: number;
}) {
  const [aberto, setAberto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent | TouchEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setAberto(false); };
    document.addEventListener('mousedown', fora); document.addEventListener('touchstart', fora);
    return () => { document.removeEventListener('mousedown', fora); document.removeEventListener('touchstart', fora); };
  }, [aberto]);
  const nomes = numeros.filter((n) => escolhidos.includes(n.phone_number_id)).map((n) => nomeNumero(n));
  const rotulo = !escolhidos.length ? 'Todos os números' : nomes.length <= 2 ? nomes.join(', ') : `${nomes.length} números`;
  const qtdSel = escolhidos.length ? escolhidos.reduce((t, id) => t + (qtd[id] ?? 0), 0) : total;
  const alternar = (id: string) => onMudar(escolhidos.includes(id) ? escolhidos.filter((x) => x !== id) : [...escolhidos, id]);
  return (
    <div className="sn" ref={ref}>
      <button type="button" className={`sn-botao ${escolhidos.length ? 'ativo' : ''}`} onClick={() => setAberto((v) => !v)} aria-expanded={aberto}>
        <span>{rotulo}</span><b>{qtdSel}</b><i>{aberto ? '▴' : '▾'}</i>
      </button>
      {aberto && (
        <div className="sn-lista" role="listbox" aria-multiselectable="true">
          <div className="sn-acoes">
            <button type="button" onClick={() => onMudar([])}>Todos</button>
            <button type="button" onClick={() => setAberto(false)}>Pronto</button>
          </div>
          {numeros.map((n) => (
            <label key={n.phone_number_id} className="sn-item" title={n.display_phone_number ?? undefined}>
              <input type="checkbox" checked={escolhidos.includes(n.phone_number_id)} onChange={() => alternar(n.phone_number_id)} />
              <span>{nomeNumero(n)}</span>
              <b>{qtd[n.phone_number_id] ?? 0}</b>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

/* ===== Filtro por dia em que o lead chegou ===== */
function FiltroChegada({ dia, onMudar, qtd }: { dia: string | null; onMudar: (d: string | null) => void; qtd: Record<string, number> }) {
  const hoje = hojeLocal();
  const ontem = somaDias(hoje, -1);
  const outro = dia && dia !== hoje && dia !== ontem;
  const refData = useRef<HTMLInputElement>(null);
  return (
    <div className="fc" role="group" aria-label="Filtrar pelo dia em que o cliente chegou">
      <span>Chegaram</span>
      <button type="button" className={`wa-chip ${!dia ? 'ativo' : ''}`} onClick={() => onMudar(null)}>Todos</button>
      <button type="button" className={`wa-chip ${dia === hoje ? 'ativo' : ''}`} onClick={() => onMudar(dia === hoje ? null : hoje)}>Hoje <b>{qtd[hoje] ?? 0}</b></button>
      <button type="button" className={`wa-chip ${dia === ontem ? 'ativo' : ''}`} onClick={() => onMudar(dia === ontem ? null : ontem)}>Ontem <b>{qtd[ontem] ?? 0}</b></button>
      <button type="button" className={`wa-chip fc-data ${outro ? 'ativo' : ''}`} title="Escolher um dia"
        onClick={() => { const el = refData.current; if (!el) return; try { el.showPicker(); } catch { el.focus(); el.click(); } }}>
        📅 {outro ? <>{dataCurta(dia!)} <b>{qtd[dia!] ?? 0}</b></> : 'Outro dia'}
        <input ref={refData} type="date" max={hoje} value={outro ? dia! : ''} onChange={(e) => onMudar(e.target.value || null)} tabIndex={-1} aria-hidden="true" />
      </button>
    </div>
  );
}

/* ===== Aba Assistente (pedidos operacionais para a OpenAI, com confirmação antes de agir) ===== */
const ASSISTENTE_URL = API.replace(/\/painel\/?$/, '/assistente-painel');
type AcaoAssist = { id: number; ferramenta: string; resumo: string; estado?: 'pendente' | 'executada' | 'cancelada' | 'erro' | 'rodando'; retorno?: string };
type MsgAssist = { role: 'user' | 'assistant'; content: string; imagem?: string | null; acoes?: AcaoAssist[] };
const CHAVE_ASSIST_OP = 'inner_assistente_conversa';

async function imagemParaDataUrl(arq: File): Promise<string> {
  const url = URL.createObjectURL(arq);
  try {
    const img = await new Promise<HTMLImageElement>((ok, erro) => { const i = new Image(); i.onload = () => ok(i); i.onerror = erro; i.src = url; });
    const esc = Math.min(1, 1600 / Math.max(img.width, img.height));
    const cv = document.createElement('canvas');
    cv.width = Math.round(img.width * esc); cv.height = Math.round(img.height * esc);
    cv.getContext('2d')!.drawImage(img, 0, 0, cv.width, cv.height);
    return cv.toDataURL('image/jpeg', 0.85);
  } finally { URL.revokeObjectURL(url); }
}

function textoResultado(r: unknown): string {
  const x = r as Record<string, unknown> | null;
  if (!x) return 'Feito.';
  if (typeof x.codigo === 'string') {
    const itens = (x.itens as { nome: string; quantidade: number; pedido_id: string | null; erro: string | null }[] | undefined) ?? [];
    const falhas = itens.filter((i) => !i.pedido_id);
    return `Pedido ${x.codigo} criado${itens.length ? `: ${itens.map((i) => `${i.quantidade} ${i.nome}${i.pedido_id ? ` (fornecedor nº ${i.pedido_id})` : ` (erro: ${i.erro})`}`).join(', ')}` : ''}.${falhas.length ? ' Atenção: houve item com erro no fornecedor.' : ''}`;
  }
  if (x.enviado) return 'Mensagem enviada.';
  if (x.agendado) return 'Guardado. Vai ser enviado assim que o cliente responder.';
  if (typeof x.ia_pausada === 'boolean') return x.ia_pausada ? 'IA pausada para esse cliente.' : 'IA retomada para esse cliente.';
  if (x.ok) return 'Feito.';
  return JSON.stringify(x).slice(0, 300);
}

function AbaAssistenteOperacao({ senha, papel, onErro }: { senha: string; papel: string; onErro: (e: unknown) => void }) {
  const [msgs, setMsgs] = useState<MsgAssist[]>(() => {
    try { const s = localStorage.getItem(CHAVE_ASSIST_OP); return s ? JSON.parse(s) : []; } catch { return []; }
  });
  const [texto, setTexto] = useState('');
  const [imagem, setImagem] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const [arrastando, setArrastando] = useState(false);
  const fimRef = useRef<HTMLDivElement | null>(null);
  const arqRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    try { localStorage.setItem(CHAVE_ASSIST_OP, JSON.stringify(msgs.slice(-30).map((m, i, a) => (i < a.length - 2 ? { ...m, imagem: m.imagem ? 'antes' : null } : m)))); } catch { /* sem storage */ }
    fimRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [msgs]);

  const anexar = async (arq: File | null | undefined) => {
    if (!arq || !arq.type.startsWith('image/')) return;
    try { setImagem(await imagemParaDataUrl(arq)); } catch { setErro('Não consegui ler essa imagem.'); }
  };

  const enviar = async () => {
    const t = texto.trim();
    if ((!t && !imagem) || ocupado) return;
    const nova: MsgAssist = { role: 'user', content: t, imagem };
    const lista = [...msgs, nova];
    setMsgs(lista); setTexto(''); setImagem(null); setOcupado(true); setErro('');
    try {
      const corpo = lista.slice(-20).map((m) => ({ role: m.role, content: m.content + (m.acoes?.length ? `\n[Ações: ${m.acoes.map((a) => `${a.resumo} => ${a.estado ?? 'pendente'}${a.retorno ? ` (${a.retorno})` : ''}`).join('; ')}]` : ''), imagem: m.imagem && m.imagem !== "antes" ? m.imagem : null }));
      const r = await chamar<{ resposta: string; acoes: AcaoAssist[] }>(senha, { mensagens: corpo }, ASSISTENTE_URL);
      setMsgs((m) => [...m, { role: 'assistant', content: r.resposta, acoes: (r.acoes ?? []).map((a) => ({ ...a, estado: 'pendente' })) }]);
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e); else setErro(err.message);
    } finally { setOcupado(false); }
  };

  const decidir = async (iMsg: number, acao: AcaoAssist, confirmar: boolean) => {
    const marcar = (estado: AcaoAssist['estado'], retorno?: string) => setMsgs((m) => m.map((x, i) => (i !== iMsg ? x : { ...x, acoes: x.acoes?.map((a) => (a.id === acao.id ? { ...a, estado, retorno } : a)) })));
    marcar('rodando');
    try {
      const r = await chamar<{ ok: boolean; status: string; resultado?: unknown; erro?: string }>(senha, { acao: confirmar ? 'confirmar' : 'cancelar', id: acao.id }, ASSISTENTE_URL);
      if (r.status === 'cancelada') marcar('cancelada');
      else if (r.ok) marcar('executada', textoResultado(r.resultado));
      else marcar('erro', r.erro ?? 'Falhou');
    } catch (e) { marcar('erro', (e as Error).message); }
  };

  const podeAgir = papel !== 'espectador';
  return (
    <div
      className={`ast ${arrastando ? 'arrastando' : ''}`}
      onDragOver={(e) => { if (Array.from(e.dataTransfer.types).includes('Files')) { e.preventDefault(); setArrastando(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setArrastando(false); }}
      onDrop={(e) => { e.preventDefault(); setArrastando(false); anexar(Array.from(e.dataTransfer.files).find((f) => f.type.startsWith('image/'))); }}
    >
      {arrastando && <div className="ast-solte">Solte o print aqui</div>}
      <div className="ast-lista">
        {!msgs.length && (
          <div className="ast-vazio">
            <b>Assistente da equipe</b>
            <p>Peça em texto ou mande um print. Exemplos:</p>
            <ul>
              {['Como está o pedido IN5DJBYQ no fornecedor?', 'Reenvia as curtidas que faltaram desse pedido (com print)', 'Manda o link de acompanhar o pedido pro 51 99999 0000', 'Pausa a IA desse cliente', 'Quais reposições estão abertas?'].map((x) => (
                <li key={x}><button className="wa-link" onClick={() => setTexto(x)}>{x}</button></li>
              ))}
            </ul>
            <p className="ast-obs">Nada que gaste dinheiro ou fale com cliente acontece sem você tocar em Confirmar.</p>
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={`ast-msg ${m.role === 'user' ? 'eu' : 'ia'}`}>
            {m.imagem && m.imagem !== 'antes' && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={m.imagem} alt="print enviado" className="ast-print" />
            )}
            {m.imagem === 'antes' && <span className="ast-obs">[print]</span>}
            {m.content && <div className="ast-texto">{m.content}</div>}
            {m.acoes?.map((a) => (
              <div key={a.id} className={`ast-acao ${a.estado ?? 'pendente'}`}>
                <div>{a.resumo}</div>
                {a.estado === 'pendente' && podeAgir && (
                  <div className="ast-acao-botoes">
                    <button className="wa-botao-pri" onClick={() => decidir(i, a, true)}>Confirmar</button>
                    <button className="wa-link" onClick={() => decidir(i, a, false)}>Cancelar</button>
                  </div>
                )}
                {a.estado === 'rodando' && <b>Executando…</b>}
                {a.estado === 'executada' && <b>✓ {a.retorno}</b>}
                {a.estado === 'cancelada' && <b>Cancelada</b>}
                {a.estado === 'erro' && <b>Erro: {a.retorno}</b>}
              </div>
            ))}
          </div>
        ))}
        {ocupado && <div className="ast-msg ia"><div className="ast-texto ast-obs">Pensando…</div></div>}
        {erro && <div className="wa-prompt-msg erro">{erro}</div>}
        <div ref={fimRef} />
      </div>
      <div className="ast-entrada">
        {imagem && (
          <div className="ast-anexo">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={imagem} alt="print" />
            <button className="wa-link" onClick={() => setImagem(null)}>remover</button>
          </div>
        )}
        <div className="ast-linha">
          <button className="ast-clip" title="Anexar print" onClick={() => arqRef.current?.click()}>📎</button>
          <input ref={arqRef} type="file" accept="image/*" hidden onChange={(e) => { anexar(e.target.files?.[0]); e.target.value = ''; }} />
          <textarea
            value={texto}
            placeholder="Peça algo, cole (Ctrl+V) ou arraste um print"
            rows={1}
            onChange={(e) => setTexto(e.target.value)}
            onPaste={(e) => { const f = Array.from(e.clipboardData.files ?? []).find((x) => x.type.startsWith('image/')); if (f) { e.preventDefault(); anexar(f); } }}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviar(); } }}
          />
          <button className="wa-botao-pri" disabled={ocupado || (!texto.trim() && !imagem)} onClick={enviar}>Enviar</button>
        </div>
        {msgs.length > 0 && <button className="wa-link ast-nova" onClick={() => { setMsgs([]); setErro(''); }}>Nova conversa</button>}
      </div>
    </div>
  );
}

/* ===== Aba Indicação (programa Indique e ganhe da loja) ===== */
const INDICACAO_URL = API.replace(/\/painel\/?$/, '/indicacao-painel');
type IndicadorInd = { tel: string; codigo: string | null; link_em: string | null; amigos: number; vendas: number; faturado: number; cashback: number; usado: number; saldo: number };
type AmigoInd = { amigo_tel: string; indicador_tel: string; codigo: string; criado_em: string; compras: number; gasto: number };
type VendaInd = { id: number; codigo: string; whatsapp: string; categoria: string; quantidade: number | null; indicado_por: string; status: string; criado_em: string; valor: number; preco_cheio: number; desconto_indicacao: number; credito_usado: number };
type MovInd = { id: number; tel: string; valor: number; tipo: string; amigo_tel: string | null; loja_pedido_id: number | null; obs: string | null; criado_em: string; notificado_em: string | null };
type DadosInd = {
  regras: { ativo: boolean; desconto: number; cashback: number; max_compras: number; credito_max_pct: number };
  totais: { links: number; amigos: number; vendas: number; faturado: number; descontos: number; credito_usado: number; cashback: number; saldo_aberto: number };
  indicadores: IndicadorInd[]; amigos: AmigoInd[]; vendas: VendaInd[]; movimentos: MovInd[];
};
const NOME_MOV: Record<string, string> = { cashback: 'Cashback liberado', estorno_cashback: 'Cashback estornado', uso: 'Crédito usado', estorno: 'Crédito devolvido', ajuste: 'Ajuste manual' };

function AbaIndicacao({ senha, onErro, onAbrirConversa }: { senha: string; onErro: (e: unknown) => void; onAbrirConversa: (tel: string) => void }) {
  const [dados, setDados] = useState<DadosInd | null>(null);
  const [erro, setErro] = useState('');
  const [parte, setParte] = useState<'indicadores' | 'amigos' | 'vendas' | 'movimentos'>('indicadores');
  const [busca, setBusca] = useState('');
  const [aberto, setAberto] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    try { setDados(await chamar<DadosInd>(senha, {}, INDICACAO_URL)); setErro(''); }
    catch (e) { const err = e as Error & { status?: number }; if (err.status === 401) onErro(e); else setErro(err.message); }
  }, [senha, onErro]);
  useEffect(() => { carregar(); const t = setInterval(carregar, 60_000); return () => clearInterval(t); }, [carregar]);

  if (!dados) return erro ? <div className="wa-prompt-msg erro">{erro}</div> : <div className="wa-carregando">Carregando…</div>;
  const brl = (v: number) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const { totais: t, regras: r } = dados;
  const termo = busca.trim().toLowerCase();
  const soDig = termo.replace(/\D/g, '');
  const casa = (...vals: (string | null | undefined)[]) => !termo || vals.some((v) => { const x = String(v ?? '').toLowerCase(); return x.includes(termo) || (soDig.length >= 4 && x.replace(/\D/g, '').includes(soDig)); });
  const ativos = dados.indicadores.filter((i) => i.amigos > 0).length;

  return (
    <div className="wa-prompt">
      <div className="adm">
        <div className="adm-topo">
          <div>
            <h2>Indique e ganhe</h2>
            <p>
              {r.ativo ? 'Programa ativo.' : 'Programa pausado.'} Amigo indicado ganha {pct(r.desconto)} de desconto nas primeiras {r.max_compras} compras.
              Quem indicou ganha {pct(r.cashback)} de cashback em crédito na loja, usado só em engajamento e até {pct(r.credito_max_pct)} do pedido.
            </p>
          </div>
          <button className="wa-link" onClick={carregar}>Atualizar</button>
        </div>
        <div className="adm-grade">
          <div><span>Links criados</span><b>{t.links}</b></div>
          <div><span>Indicadores com amigo</span><b>{ativos}</b></div>
          <div><span>Amigos cadastrados</span><b>{t.amigos}</b></div>
          <div><span>Vendas por indicação</span><b>{t.vendas}</b></div>
          <div><span>Faturado por indicação</span><b>{brl(t.faturado)}</b></div>
          <div><span>Descontos dados</span><b>{brl(t.descontos)}</b></div>
          <div><span>Cashback liberado</span><b>{brl(t.cashback)}</b></div>
          <div><span>Crédito usado</span><b>{brl(t.credito_usado)}</b></div>
          <div><span>Saldo em aberto</span><b>{brl(t.saldo_aberto)}</b></div>
        </div>
        <div className="mel-filtros">
          <button className={`wa-chip ${parte === 'indicadores' ? 'ativo' : ''}`} onClick={() => setParte('indicadores')}>Quem indica ({dados.indicadores.length})</button>
          <button className={`wa-chip ${parte === 'amigos' ? 'ativo' : ''}`} onClick={() => setParte('amigos')}>Amigos ({dados.amigos.length})</button>
          <button className={`wa-chip ${parte === 'vendas' ? 'ativo' : ''}`} onClick={() => setParte('vendas')}>Vendas ({dados.vendas.length})</button>
          <button className={`wa-chip ${parte === 'movimentos' ? 'ativo' : ''}`} onClick={() => setParte('movimentos')}>Cashback e créditos ({dados.movimentos.length})</button>
          <input className="loja-cli-busca" placeholder="Buscar por WhatsApp ou código" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </div>

        {parte === 'indicadores' && (() => {
          const lista = dados.indicadores.filter((i) => casa(i.tel, i.codigo));
          if (!lista.length) return <div className="mel-vazio">Ninguém encontrado.</div>;
          return (
            <ul className="mel-lista">
              {lista.map((i) => {
                const amigos = dados.amigos.filter((a) => a.indicador_tel === i.tel);
                const abrir = aberto === i.tel;
                return (
                  <li key={i.tel} className="mel-item loja-pedido">
                    <div className="loja-linha">
                      <b className="loja-codigo">{formatarTel(i.tel)}</b>
                      {i.codigo && <span>Código {i.codigo}</span>}
                      <span className="loja-valor">{brl(i.faturado)}</span>
                    </div>
                    <div className="loja-dados">
                      <span>{i.amigos} {i.amigos === 1 ? 'amigo' : 'amigos'} · {i.vendas} {i.vendas === 1 ? 'venda' : 'vendas'}</span>
                      <span>Cashback ganho: {brl(i.cashback)} · usado: {brl(i.usado)} · saldo: <b>{brl(i.saldo)}</b></span>
                      {i.link_em && <span>Criou o link: {quando(i.link_em)}</span>}
                    </div>
                    <div className="loja-acoes">
                      {amigos.length > 0 && <button className="wa-botao-pri" onClick={() => setAberto(abrir ? null : i.tel)}>{abrir ? 'Fechar amigos' : 'Ver amigos'}</button>}
                      <button className="wa-link" onClick={() => onAbrirConversa(i.tel)}>Abrir conversa</button>
                    </div>
                    {abrir && (
                      <ul className="loja-cli-pedidos">
                        {amigos.map((a) => (
                          <li key={a.amigo_tel}>
                            <span>{formatarTel(a.amigo_tel)}</span>
                            <span>desde {quando(a.criado_em)}</span>
                            <span>{a.compras} {a.compras === 1 ? 'compra' : 'compras'} · {brl(a.gasto)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          );
        })()}

        {parte === 'amigos' && (() => {
          const lista = dados.amigos.filter((a) => casa(a.amigo_tel, a.indicador_tel, a.codigo));
          if (!lista.length) return <div className="mel-vazio">{dados.amigos.length ? 'Nenhum amigo encontrado.' : 'Nenhum amigo entrou por link de indicação ainda.'}</div>;
          return (
            <ul className="mel-lista">
              {lista.map((a) => (
                <li key={`${a.indicador_tel}-${a.amigo_tel}`} className="mel-item loja-pedido">
                  <div className="loja-linha">
                    <b className="loja-codigo">{formatarTel(a.amigo_tel)}</b>
                    <span>indicado por {formatarTel(a.indicador_tel)} ({a.codigo})</span>
                    <span className="loja-valor">{brl(a.gasto)}</span>
                  </div>
                  <div className="loja-dados">
                    <span>Entrou: {quando(a.criado_em)}</span>
                    <span>{a.compras} de {r.max_compras} compras com desconto usadas</span>
                  </div>
                  <div className="loja-acoes"><button className="wa-link" onClick={() => onAbrirConversa(a.amigo_tel)}>Abrir conversa</button></div>
                </li>
              ))}
            </ul>
          );
        })()}

        {parte === 'vendas' && (() => {
          const lista = dados.vendas.filter((v) => casa(v.codigo, v.whatsapp, v.indicado_por));
          if (!lista.length) return <div className="mel-vazio">{dados.vendas.length ? 'Nenhuma venda encontrada.' : 'Nenhuma venda por indicação ainda.'}</div>;
          return (
            <ul className="mel-lista">
              {lista.map((v) => (
                <li key={v.id} className="mel-item loja-pedido">
                  <div className="loja-linha">
                    <b className="loja-codigo">{v.codigo}</b>
                    <span>{v.quantidade ? `${v.quantidade.toLocaleString('pt-BR')} ` : ''}{v.categoria}</span>
                    <span className="loja-valor">{brl(v.valor)}</span>
                  </div>
                  <div className="loja-dados">
                    <span>Comprador: {formatarTel(v.whatsapp)} · indicado por {formatarTel(v.indicado_por)}</span>
                    <span>Preço cheio {brl(v.preco_cheio)} · desconto {brl(v.desconto_indicacao)}{v.credito_usado ? ` · crédito usado ${brl(v.credito_usado)}` : ''}</span>
                    <span>{quando(v.criado_em)} · {v.status === 'concluido' ? 'Concluído (cashback liberado)' : v.status === 'cancelado' ? 'Cancelado' : 'Em andamento (cashback sai ao concluir)'}</span>
                  </div>
                </li>
              ))}
            </ul>
          );
        })()}

        {parte === 'movimentos' && (() => {
          const lista = dados.movimentos.filter((m) => casa(m.tel, m.amigo_tel, m.obs));
          if (!lista.length) return <div className="mel-vazio">Nenhum movimento de crédito ainda.</div>;
          return (
            <ul className="mel-lista">
              {lista.map((m) => (
                <li key={m.id} className="mel-item loja-pedido">
                  <div className="loja-linha">
                    <b className="loja-codigo">{formatarTel(m.tel)}</b>
                    <span>{NOME_MOV[m.tipo] ?? m.tipo}</span>
                    <span className="loja-valor" style={{ color: m.valor < 0 ? 'var(--erro, #c0392b)' : undefined }}>{m.valor > 0 ? '+' : ''}{brl(m.valor)}</span>
                  </div>
                  <div className="loja-dados">
                    <span>{quando(m.criado_em)}{m.amigo_tel ? ` · compra do amigo ${formatarTel(m.amigo_tel)}` : ''}{m.loja_pedido_id ? ` · pedido #${m.loja_pedido_id}` : ''}</span>
                    {m.obs && <span>{m.obs}</span>}
                    {m.valor > 0 && <span>Aviso no WhatsApp: {m.notificado_em ? `enviado ${quando(m.notificado_em)}` : 'pendente (sai às 10h quando o template estiver aprovado)'}</span>}
                  </div>
                </li>
              ))}
            </ul>
          );
        })()}
      </div>
    </div>
  );
}

function LojaClientes({ senha, onErro }: { senha: string; onErro: (e: unknown) => void }) {
  const [lista, setLista] = useState<ClienteLoja[] | null>(null);
  const [erro, setErro] = useState('');
  const [busca, setBusca] = useState('');
  const [ordem, setOrdem] = useState<'gasto' | 'acesso' | 'compra'>('gasto');
  const [aberto, setAberto] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    try {
      const r = await chamar<{ clientes: ClienteLoja[] }>(senha, { acao: 'admin_clientes' }, LOJA_URL);
      setLista((r.clientes ?? []).map((c) => ({ ...c, gasto: Number(c.gasto), lista: (c.lista ?? []).map((p) => ({ ...p, valor: Number(p.valor) })) })));
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e); else setErro(err.message);
    }
  }, [senha, onErro]);
  useEffect(() => { carregar(); }, [carregar]);

  if (!lista) return erro ? <div className="wa-prompt-msg erro">{erro}</div> : <div className="wa-carregando">Carregando…</div>;
  const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const termo = busca.trim().toLowerCase();
  const soDig = termo.replace(/\D/g, '');
  const filtrados = lista
    .filter((c) => !termo || (soDig && c.tel.includes(soDig)) || (c.email ?? '').toLowerCase().includes(termo) || (c.nome ?? '').toLowerCase().includes(termo)
      || c.lista.some((p) => p.codigo.toLowerCase().includes(termo)))
    .sort((a, b) => ordem === 'gasto' ? b.gasto - a.gasto
      : ordem === 'acesso' ? String(b.ultimo_acesso ?? '').localeCompare(String(a.ultimo_acesso ?? ''))
      : String(b.ultima_compra ?? '').localeCompare(String(a.ultima_compra ?? '')));
  const compradores = lista.filter((c) => c.pagos > 0);
  const total = compradores.reduce((t, c) => t + c.gasto, 0);
  const recorrentes = compradores.filter((c) => c.pagos > 1).length;

  return (
    <>
      <div className="adm-grade">
        <div><span>Clientes que compraram</span><b>{compradores.length}</b></div>
        <div><span>Compraram mais de 1 vez</span><b>{recorrentes}</b></div>
        <div><span>Gasto médio por cliente</span><b>{brl(compradores.length ? total / compradores.length : 0)}</b></div>
      </div>
      <div className="mel-filtros">
        <input className="loja-cli-busca" placeholder="Buscar por WhatsApp, e-mail ou código" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <button className={`wa-chip ${ordem === 'gasto' ? 'ativo' : ''}`} onClick={() => setOrdem('gasto')}>Mais gastaram</button>
        <button className={`wa-chip ${ordem === 'compra' ? 'ativo' : ''}`} onClick={() => setOrdem('compra')}>Compra mais recente</button>
        <button className={`wa-chip ${ordem === 'acesso' ? 'ativo' : ''}`} onClick={() => setOrdem('acesso')}>Acesso mais recente</button>
      </div>
      {!filtrados.length ? (
        <div className="mel-vazio">{lista.length ? 'Nenhum cliente encontrado.' : 'Ainda não há clientes da loja.'}</div>
      ) : (
        <ul className="mel-lista">
          {filtrados.map((c) => {
            const abrir = aberto === c.tel;
            return (
              <li key={c.tel} className="mel-item loja-pedido">
                <div className="loja-linha">
                  <b className="loja-codigo">{formatarTel(c.tel)}</b>
                  {c.nome && <span>{c.nome}</span>}
                  <span className="loja-valor">{brl(c.gasto)}</span>
                </div>
                <div className="loja-dados">
                  {c.email && <span>E-mail: {c.email}</span>}
                  <span>{c.pagos} {c.pagos === 1 ? 'compra paga' : 'compras pagas'} de {c.pedidos} {c.pedidos === 1 ? 'pedido' : 'pedidos'}{c.abertos ? ` · ${c.abertos} em andamento` : ''}</span>
                  {c.ultima_compra && <span>Última compra: {quando(c.ultima_compra)}</span>}
                  <span>Último acesso na loja: {c.ultimo_acesso ? quando(c.ultimo_acesso) : 'sem registro'}{c.acessos ? ` (${c.acessos} ${c.acessos === 1 ? 'acesso' : 'acessos'})` : ''}</span>
                </div>
                <div className="loja-acoes">
                  <button className="wa-botao-pri" onClick={() => setAberto(abrir ? null : c.tel)}>{abrir ? 'Fechar pedidos' : 'Acompanhar pedidos'}</button>
                  <a className="wa-link" href={`https://wa.me/${c.tel}`} target="_blank" rel="noreferrer">Abrir WhatsApp</a>
                </div>
                {abrir && (
                  <ul className="loja-cli-pedidos">
                    {c.lista.map((p) => {
                      const st = STATUS_LOJA.find((s) => s.id === p.status);
                      return (
                        <li key={p.id}>
                          <div className="loja-linha">
                            <b className="loja-codigo">{p.codigo}</b>
                            <span className="loja-status" style={{ color: st?.cor, borderColor: st?.cor }}>{st?.nome ?? p.status}</span>
                            <span className="loja-valor">{brl(p.valor)}</span>
                          </div>
                          <div className="loja-desc">{NOME_REDE[p.rede] ?? p.rede} · {p.descricao}</div>
                          <div className="loja-dados">
                            <span>Para: {p.link}</span>
                            <span>Pedido em {quando(p.criado_em)}{p.concluido_em ? ` · concluído ${quando(p.concluido_em)}` : ''}</span>
                            {p.fornecedor && <span>Fornecedor: {FORNECEDOR_STATUS[p.fornecedor] ?? p.fornecedor}{p.fornecedor_id ? ` (pedido #${p.fornecedor_id})` : ''}</span>}
                          </div>
                          <div className="loja-acoes">
                            <a className="wa-link" href={`${SITE_LOJA}/?pedido=${p.codigo}`} target="_blank" rel="noreferrer">Ver como o cliente vê</a>
                            <BotaoAbrirLink url={p.link} compacto />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

function LojaPacotes({ senha, onErro }: { senha: string; onErro: (e: unknown) => void }) {
  const [rede, setRede] = useState('instagram');
  const [lista, setLista] = useState<PacoteLoja[] | null>(null);
  const [editando, setEditando] = useState<PacoteLoja | null>(null);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const [salvando, setSalvando] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const r = await chamar<{ pacotes: PacoteLoja[] }>(senha, { acao: 'admin_pacotes' }, LOJA_URL);
      setLista(r.pacotes.map((p) => ({ ...p, preco: Number(p.preco) })));
    } catch (e) {
      onErro(e);
    }
  }, [senha, onErro]);
  useEffect(() => { carregar(); }, [carregar]);

  async function salvar() {
    if (!editando) return;
    setSalvando(true);
    setMsg(null);
    try {
      await chamar(senha, { acao: 'admin_pacote_salvar', pacote: editando }, LOJA_URL);
      setEditando(null);
      setMsg({ tipo: 'ok', texto: 'Pacote salvo. Já aparece na loja.' });
      carregar();
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e); else setMsg({ tipo: 'erro', texto: err.message });
    } finally {
      setSalvando(false);
    }
  }
  async function alternar(p: PacoteLoja) {
    try {
      await chamar(senha, { acao: 'admin_pacote_salvar', pacote: { ...p, ativo: !p.ativo } }, LOJA_URL);
      carregar();
    } catch (e) { onErro(e); }
  }
  async function apagar(p: PacoteLoja) {
    try {
      const r = await chamar<{ desativado: boolean }>(senha, { acao: 'admin_pacote_apagar', id: p.id }, LOJA_URL);
      setEditando(null);
      setMsg({ tipo: 'ok', texto: r.desativado ? 'Esse pacote já tem pedidos, então foi só desativado.' : 'Pacote apagado.' });
      carregar();
    } catch (e) { onErro(e); }
  }

  if (!lista) return <div className="wa-carregando">Carregando…</div>;
  const daRede = lista.filter((p) => p.rede === rede);
  const categorias: string[] = [];
  for (const p of daRede) if (categorias.indexOf(p.categoria) < 0) categorias.push(p.categoria);
  const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

  return (
    <>
      <div className="mel-filtros">
        {REDES_LOJA.map((r) => (
          <button key={r} className={`wa-chip ${rede === r ? 'ativo' : ''}`} onClick={() => { setRede(r); setEditando(null); }}>
            {NOME_REDE[r]} <b>{lista.filter((p) => p.rede === r && p.ativo).length}</b>
          </button>
        ))}
      </div>
      {msg && <div className={`wa-prompt-msg ${msg.tipo}`}>{msg.texto}</div>}

      {editando ? (
        <section className="adm-bloco">
          <h3>{editando.id ? 'Editar pacote' : `Novo pacote de ${NOME_REDE[editando.rede]}`}</h3>
          <div className="adm-campos">
            <label><span>Serviço</span>
              <input className="largo" list="loja-categorias" value={editando.categoria} onChange={(e) => setEditando({ ...editando, categoria: e.target.value })} placeholder="Ex.: Seguidores brasileiros" />
              <datalist id="loja-categorias">{categorias.map((c) => <option key={c} value={c} />)}</datalist>
            </label>
            <label><span>Quantidade</span>
              <input type="number" min={1} value={editando.quantidade ?? ''} onChange={(e) => setEditando({ ...editando, quantidade: e.target.value ? Number(e.target.value) : null })} placeholder="Ex.: 1000" />
              <small>Deixe vazio para pacote combinado (com nome e itens).</small>
            </label>
            <label><span>Preço (R$)</span>
              <input inputMode="decimal" value={String(editando.preco ?? '').replace('.', ',')} onChange={(e) => setEditando({ ...editando, preco: Number(e.target.value.replace(',', '.')) || 0 })} />
            </label>
            <label><span>Selo (opcional)</span>
              <input value={editando.badge ?? ''} onChange={(e) => setEditando({ ...editando, badge: e.target.value })} placeholder="Ex.: Mais vendido, 30% off" maxLength={24} />
            </label>
            <label><span>O cliente informa</span>
              <select value={editando.alvo} onChange={(e) => setEditando({ ...editando, alvo: e.target.value as 'perfil' | 'post' })}>
                <option value="post">Link da publicação</option>
                <option value="perfil">@ do perfil</option>
              </select>
            </label>
            <label><span>Ordem</span>
              <input type="number" value={editando.ordem} onChange={(e) => setEditando({ ...editando, ordem: Number(e.target.value) || 0 })} />
              <small>Menor aparece primeiro.</small>
            </label>
            {!editando.quantidade && (
              <>
                <label><span>Nome do pacote</span>
                  <input value={editando.descricao ?? ''} onChange={(e) => setEditando({ ...editando, descricao: e.target.value })} placeholder="Ex.: Crescimento" />
                </label>
                <label><span>Itens (um por linha)</span>
                  <textarea className="loja-itens" rows={4} value={(editando.itens ?? []).join('\n')} onChange={(e) => setEditando({ ...editando, itens: e.target.value.split('\n') })} />
                </label>
              </>
            )}
          </div>
          <div className="wa-prompt-acoes">
            {editando.id && <button className="wa-link" onClick={() => apagar(editando)}>Apagar</button>}
            <button className="wa-botao-sec" onClick={() => setEditando(null)} disabled={salvando}>Cancelar</button>
            <button className="wa-botao-pri" onClick={salvar} disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</button>
          </div>
        </section>
      ) : (
        <div className="wa-prompt-acoes" style={{ justifyContent: 'flex-start' }}>
          <button className="wa-botao-sec" onClick={() => setEditando({ rede, categoria: categorias[0] ?? '', quantidade: null, descricao: null, itens: null, preco: 0, badge: null, alvo: 'post', ativo: true, ordem: 50 })}>
            Novo pacote
          </button>
        </div>
      )}

      {!daRede.length ? (
        <div className="mel-vazio">Nenhum pacote de {NOME_REDE[rede]} ainda. Na loja aparece como sob consulta, com botão para o WhatsApp.</div>
      ) : categorias.map((cat) => (
        <section key={cat} className="adm-bloco">
          <h3>{cat}</h3>
          <div className="loja-tabela">
            {daRede.filter((p) => p.categoria === cat).map((p) => (
              <div key={p.id} className={`loja-pacote ${p.ativo ? '' : 'inativo'}`}>
                <span className="loja-pac-nome">{p.quantidade ? p.quantidade.toLocaleString('pt-BR') : p.descricao}{p.badge && <i>{p.badge}</i>}</span>
                <b>{brl(p.preco)}</b>
                <label className="loja-ativo" title={p.ativo ? 'Aparece na loja' : 'Escondido da loja'}>
                  <input type="checkbox" checked={p.ativo} onChange={() => alternar(p)} /> {p.ativo ? 'Na loja' : 'Oculto'}
                </label>
                <button className="wa-link" onClick={() => { setEditando(p); setMsg(null); }}>Editar</button>
              </div>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

function LojaPagamento({ senha, onErro }: { senha: string; onErro: (e: unknown) => void }) {
  const [cfg, setCfg] = useState<{ pix_chave: string; whatsapp: string; mp_conectado: boolean } | null>(null);
  const [token, setToken] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const carregar = useCallback(async () => {
    try { setCfg(await chamar(senha, { acao: 'admin_config' }, LOJA_URL)); } catch (e) { onErro(e); }
  }, [senha, onErro]);
  useEffect(() => { carregar(); }, [carregar]);
  async function salvar(extra: Record<string, unknown> = {}) {
    if (!cfg) return;
    setSalvando(true);
    setMsg(null);
    try {
      await chamar(senha, { acao: 'admin_config_salvar', pix_chave: cfg.pix_chave, whatsapp: cfg.whatsapp, ...extra }, LOJA_URL);
      setToken('');
      setMsg({ tipo: 'ok', texto: 'Salvo.' });
      carregar();
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e); else setMsg({ tipo: 'erro', texto: err.message });
    } finally {
      setSalvando(false);
    }
  }
  if (!cfg) return <div className="wa-carregando">Carregando…</div>;
  return (
    <section className="adm-bloco">
      <h3>Pagamento da loja</h3>
      <p className="adm-nota">
        {cfg.mp_conectado
          ? 'Mercado Pago conectado: a loja gera o QR Code do Pix e confirma o pagamento sozinha.'
          : 'Sem Mercado Pago: a loja mostra a chave Pix e o valor, o cliente manda o comprovante no WhatsApp e vocês confirmam aqui no painel.'}
      </p>
      <div className="adm-campos">
        <label><span>Chave Pix (modo manual)</span>
          <input className="largo" value={cfg.pix_chave} onChange={(e) => setCfg({ ...cfg, pix_chave: e.target.value })} />
        </label>
        <label><span>WhatsApp de atendimento da loja</span>
          <input value={cfg.whatsapp} onChange={(e) => setCfg({ ...cfg, whatsapp: e.target.value })} inputMode="tel" />
          <small>Para onde vão os comprovantes e as dúvidas.</small>
        </label>
        <label><span>Access Token do Mercado Pago</span>
          <input className="largo" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder={cfg.mp_conectado ? 'Conectado (cole outro para trocar)' : 'APP_USR-...'} />
          <small>No Mercado Pago: Seu negócio, Configurações, Credenciais de produção.</small>
        </label>
      </div>
      {msg && <div className={`wa-prompt-msg ${msg.tipo}`}>{msg.texto}</div>}
      <div className="wa-prompt-acoes">
        {cfg.mp_conectado && <button className="wa-link" disabled={salvando} onClick={() => salvar({ mp_token: '' })}>Desconectar Mercado Pago</button>}
        <button className="wa-botao-pri" disabled={salvando} onClick={() => salvar(token.trim() ? { mp_token: token.trim() } : {})}>{salvando ? 'Salvando…' : 'Salvar'}</button>
      </div>
    </section>
  );
}

/* ===== Aba Melhorias (pedidos de ajuste no painel) ===== */

const MELHORIAS_URL = API.replace(/\/painel\/?$/, '/melhorias');
type ComentarioMel = { id: number; autor: string | null; texto: string; criado_em: string };
type Melhoria = {
  id: number; titulo: string; descricao: string | null; autor: string | null;
  feita: boolean; feita_em: string | null; criado_em: string; comentarios: ComentarioMel[];
};
const quando = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', ' às');

function AbaMelhorias({ senha, onErro }: { senha: string; onErro: (e: unknown) => void }) {
  const [lista, setLista] = useState<Melhoria[] | null>(null);
  const papel = usePapel();
  const autor = papel === 'dono' ? 'Admin' : papel === 'admin' ? 'Leon' : 'Visitante';
  const podeConcluir = papel === 'dono';
  const [filtro, setFiltro] = useState<'abertas' | 'feitas' | 'todas'>('abertas');
  const [novo, setNovo] = useState({ titulo: '', descricao: '' });
  const [abertos, setAbertos] = useState<Record<number, boolean>>({});
  const [rascunho, setRascunho] = useState<Record<number, string>>({});
  const [apagando, setApagando] = useState<number | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');

  const enviar = useCallback(async (corpo: Record<string, unknown>) => {
    setOcupado(true);
    setErro('');
    try {
      const r = await chamar<{ melhorias: Melhoria[] }>(senha, corpo, MELHORIAS_URL);
      setLista(r.melhorias);
      return true;
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e);
      else setErro(err.message);
      return false;
    } finally {
      setOcupado(false);
    }
  }, [senha, onErro]);

  useEffect(() => { enviar({ acao: 'listar' }); }, [enviar]);
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) enviar({ acao: 'listar' }); }, 60_000);
    return () => clearInterval(t);
  }, [enviar]);

  async function adicionar() {
    if (await enviar({ acao: 'criar', titulo: novo.titulo, descricao: novo.descricao })) setNovo({ titulo: '', descricao: '' });
  }
  async function comentar(id: number) {
    if (await enviar({ acao: 'comentar', id, texto: rascunho[id] ?? '' })) setRascunho((r) => ({ ...r, [id]: '' }));
  }

  const abertas = lista?.filter((m) => !m.feita) ?? [];
  const feitas = lista?.filter((m) => m.feita) ?? [];
  const mostrar = filtro === 'abertas' ? abertas : filtro === 'feitas' ? feitas : lista ?? [];

  return (
    <div className="wa-prompt">
      <div className="adm">
        <div className="adm-topo">
          <div>
            <h2>Melhorias do painel</h2>
            <p>Anote aqui o que precisa melhorar no painel. Quando ficar pronto, o Admin marca como feita.</p>
          </div>
        </div>


        <section className="adm-bloco">
          <h3>Nova melhoria</h3>
          <div className="mel-form">
            <input placeholder="O que precisa melhorar?" maxLength={200} value={novo.titulo}
              onChange={(e) => setNovo((n) => ({ ...n, titulo: e.target.value }))}
              onKeyDown={(e) => { if (e.key === 'Enter' && novo.titulo.trim().length >= 3 && !ocupado) adicionar(); }} />
            <textarea placeholder="Detalhes (opcional): onde fica, como deveria funcionar, exemplo…" rows={3} maxLength={3000}
              value={novo.descricao} onChange={(e) => setNovo((n) => ({ ...n, descricao: e.target.value }))} />
          </div>
          <div className="wa-prompt-acoes">
            <button className="wa-botao-pri" onClick={adicionar} disabled={ocupado || novo.titulo.trim().length < 3}>Adicionar</button>
          </div>
        </section>

        {erro && <div className="wa-prompt-msg erro">{erro}</div>}

        <div className="mel-filtros">
          <button className={`wa-chip ${filtro === 'abertas' ? 'ativo' : ''}`} onClick={() => setFiltro('abertas')}>A fazer <b>{abertas.length}</b></button>
          <button className={`wa-chip ${filtro === 'feitas' ? 'ativo' : ''}`} onClick={() => setFiltro('feitas')}>Feitas <b>{feitas.length}</b></button>
          <button className={`wa-chip ${filtro === 'todas' ? 'ativo' : ''}`} onClick={() => setFiltro('todas')}>Todas <b>{lista?.length ?? 0}</b></button>
        </div>

        {!lista ? (
          <div className="wa-carregando">Carregando…</div>
        ) : mostrar.length === 0 ? (
          <div className="mel-vazio">{filtro === 'feitas' ? 'Nenhuma melhoria concluída ainda.' : filtro === 'abertas' ? 'Nada pendente. 🎉' : 'Nenhuma melhoria anotada ainda.'}</div>
        ) : (
          <ul className="mel-lista">
            {mostrar.map((m) => (
              <li key={m.id} className={`mel-item ${m.feita ? 'feita' : ''}`}>
                <div className="mel-linha">
                  <label className={`mel-check ${podeConcluir ? '' : 'travado'}`} title={!podeConcluir ? 'Só o dono marca como feita' : m.feita ? 'Marcar como não feita' : 'Marcar como feita'}>
                    <input type="checkbox" checked={m.feita} disabled={ocupado || !podeConcluir} onChange={(e) => enviar({ acao: 'concluir', id: m.id, feita: e.target.checked })} />
                    <span />
                  </label>
                  <div className="mel-corpo">
                    <strong>{m.titulo}</strong>
                    {m.descricao && <p>{m.descricao}</p>}
                    <small>
                      {m.autor ? `${nomeEquipe(m.autor)}, ` : ''}{quando(m.criado_em)}
                      {m.feita && m.feita_em && <em> · Feita em {quando(m.feita_em)}</em>}
                    </small>
                  </div>
                </div>
                <div className="mel-acoes">
                  <button className="wa-link" onClick={() => setAbertos((a) => ({ ...a, [m.id]: !a[m.id] }))}>
                    {m.comentarios.length ? `${m.comentarios.length} comentário${m.comentarios.length > 1 ? 's' : ''}` : 'Comentar'}
                  </button>
                  {apagando === m.id ? (
                    <span className="mel-confirma">
                      Apagar?
                      <button className="wa-link perigo" onClick={() => { setApagando(null); enviar({ acao: 'apagar', id: m.id }); }}>Sim</button>
                      <button className="wa-link" onClick={() => setApagando(null)}>Não</button>
                    </span>
                  ) : (
                    <button className="wa-link mel-apagar" onClick={() => setApagando(m.id)}>Apagar</button>
                  )}
                </div>
                {abertos[m.id] && (
                  <div className="mel-comentarios">
                    {m.comentarios.map((c) => (
                      <div key={c.id} className="mel-comentario">
                        <div><b>{c.autor ? nomeEquipe(c.autor) : 'Sem nome'}</b><small>{quando(c.criado_em)}</small></div>
                        <p>{c.texto}</p>
                      </div>
                    ))}
                    <div className="mel-comentar">
                      <textarea rows={2} placeholder={`Comentar como ${autor}`} maxLength={2000}
                        value={rascunho[m.id] ?? ''} onChange={(e) => setRascunho((r) => ({ ...r, [m.id]: e.target.value }))} />
                      <button className="wa-botao-pri" disabled={ocupado || !(rascunho[m.id] ?? '').trim()} onClick={() => comentar(m.id)}>Enviar</button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/* ===== Aba Assistente (Claude) ===== */

const ASSIST_URL = API.replace(/\/painel\/?$/, '/assistente');
type Pendencia = { id: number; tipo: 'prompt' | 'config' | 'resposta' | 'etapa'; descricao: string; previa: any; status: string; erro?: string | null };
type ItemAssist =
  | { tipo: 'eu'; texto: string }
  | { tipo: 'claude'; texto: string; consultas?: string[] }
  | { tipo: 'proposta'; p: Pendencia }
  | { tipo: 'erro'; texto: string };
const CHAVE_ASSIST = 'painel_assistente_v1';
const NOME_PROPOSTA: Record<string, string> = { prompt: 'Mudança no prompt', config: 'Configuração', resposta: 'Resposta rápida', etapa: 'Pipeline' };
const NOME_CONSULTA: Record<string, string> = {
  ler_prompt: 'prompt', ler_configuracoes: 'configurações', listar_respostas_rapidas: 'respostas rápidas', consultar_comercial: 'Comercial',
  consultar_financeiro: 'Financeiro', listar_leads: 'leads', ler_conversa: 'conversa', procurar_mensagens: 'mensagens',
};
const SUGESTOES = [
  'Quantos leads chegaram hoje e quantos viraram clientes?',
  'Como a IA está respondendo quem pergunta se é golpe?',
  'Aumenta a espera da IA para 15 segundos',
  'Cria uma resposta rápida /prazo explicando o prazo de entrega',
];

/* Markdown simples: **negrito**, listas e quebras de linha */
function TextoClaude({ texto }: { texto: string }) {
  const linhas = texto.split('\n');
  const negrito = (s: string) =>
    s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith('**') && p.endsWith('**') ? <b key={i}>{p.slice(2, -2)}</b> : <span key={i}>{p}</span>));
  return (
    <div className="as-texto">
      {linhas.map((l, i) => {
        const item = l.match(/^\s*(?:[-*•]|\d+\.)\s+(.*)$/);
        if (item) return <div key={i} className="as-item">{negrito(item[1])}</div>;
        if (/^#{1,4}\s/.test(l)) return <div key={i} className="as-titulo">{negrito(l.replace(/^#+\s*/, ''))}</div>;
        return l.trim() ? <p key={i}>{negrito(l)}</p> : <div key={i} className="as-espaco" />;
      })}
    </div>
  );
}

function CartaoProposta({ p, onDecidir }: { p: Pendencia; onDecidir: (p: Pendencia, aplicar: boolean) => Promise<void> }) {
  const [ocupado, setOcupado] = useState(false);
  const v = p.previa ?? {};
  async function decidir(aplicar: boolean) {
    setOcupado(true);
    await onDecidir(p, aplicar);
    setOcupado(false);
  }
  return (
    <div className={`as-proposta status-${p.status}`}>
      <div className="as-proposta-topo">
        <i>{NOME_PROPOSTA[p.tipo] ?? 'Proposta'}</i>
        <b>{p.descricao}</b>
      </div>
      {p.tipo === 'config' && Array.isArray(v.linhas) && (
        <table className="as-tabela">
          <tbody>
            {v.linhas.map((l: any) => (
              <tr key={l.campo}><td>{l.campo}</td><td className="as-antes">{l.antes ?? 'vazio'}</td><td>→</td><td className="as-depois">{l.depois}</td></tr>
            ))}
          </tbody>
        </table>
      )}
      {p.tipo === 'etapa' && <div className="as-linha"><span className="as-antes">{v.antes}</span> → <span className="as-depois">{v.depois}</span></div>}
      {(p.tipo === 'prompt' || p.tipo === 'resposta') && (
        <div className="as-diff">
          {v.antes && <div className="as-bloco as-antes"><small>Sai</small><pre>{v.antes}</pre></div>}
          <div className="as-bloco as-depois"><small>{v.antes ? 'Entra' : p.tipo === 'prompt' ? 'Acrescenta no final do prompt' : 'Texto'}</small><pre>{v.depois}</pre></div>
          {p.tipo === 'resposta' && v.ia_enviar && <small className="as-nota">A IA poderá enviar sozinha{v.ia_quando ? `: ${v.ia_quando}` : ''}.</small>}
        </div>
      )}
      {p.status === 'pendente' ? (
        <div className="as-proposta-acoes">
          <button className="wa-botao-sec" onClick={() => decidir(false)} disabled={ocupado}>Descartar</button>
          <button className="wa-botao-pri" onClick={() => decidir(true)} disabled={ocupado}>{ocupado ? 'Aplicando…' : 'Aplicar'}</button>
        </div>
      ) : (
        <div className={`as-proposta-status ${p.status}`}>
          {p.status === 'aplicada' ? 'Aplicada ✓' : p.status === 'descartada' ? 'Descartada' : `Não aplicada: ${p.erro ?? 'erro'}`}
        </div>
      )}
    </div>
  );
}

function AbaAssistente({ senha, onErro }: { senha: string; onErro: (e: unknown) => void }) {
  const [temChave, setTemChave] = useState<boolean | null>(null);
  const [chave, setChave] = useState('');
  const [erroChave, setErroChave] = useState('');
  const [itens, setItens] = useState<ItemAssist[]>([]);
  const [historico, setHistorico] = useState<unknown[]>([]);
  const [pendentesFora, setPendentesFora] = useState<Pendencia[]>([]);
  const [texto, setTexto] = useState('');
  const [pensando, setPensando] = useState(false);
  const fimRef = useRef<HTMLDivElement>(null);
  const campoRef = useRef<HTMLTextAreaElement>(null);

  // Conversa fica salva neste navegador
  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem(CHAVE_ASSIST) ?? 'null');
      if (s?.itens) setItens(s.itens);
      if (s?.historico) setHistorico(s.historico);
    } catch { /* ignora */ }
  }, []);
  useEffect(() => {
    try { localStorage.setItem(CHAVE_ASSIST, JSON.stringify({ itens: itens.slice(-80), historico: historico.slice(-30) })); } catch { /* ignora */ }
  }, [itens, historico]);
  useEffect(() => { fimRef.current?.scrollIntoView({ block: 'end' }); }, [itens, pensando]);

  const carregarStatus = useCallback(async () => {
    try {
      const r = await chamar<{ tem_chave: boolean; pendentes: Pendencia[] }>(senha, { acao: 'status' }, ASSIST_URL);
      setTemChave(r.tem_chave);
      setPendentesFora(r.pendentes);
    } catch (e) {
      onErro(e);
    }
  }, [senha, onErro]);
  useEffect(() => { carregarStatus(); }, [carregarStatus]);

  const idsNoChat = new Set(itens.filter((i): i is { tipo: 'proposta'; p: Pendencia } => i.tipo === 'proposta').map((i) => i.p.id));
  const pendentesSoltos = pendentesFora.filter((p) => !idsNoChat.has(p.id));

  async function salvarChave() {
    setErroChave('');
    try {
      await chamar(senha, { acao: 'salvar_chave', chave }, ASSIST_URL);
      setChave('');
      setTemChave(true);
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e);
      else setErroChave(err.message);
    }
  }

  async function enviar(t?: string) {
    const msg = (t ?? texto).trim();
    if (!msg || pensando) return;
    setTexto('');
    setItens((x) => [...x, { tipo: 'eu', texto: msg }]);
    setPensando(true);
    try {
      const r = await chamar<{ resposta: string; historico: unknown[]; pendencias: Pendencia[]; consultas: string[] }>(
        senha, { acao: 'conversar', texto: msg, historico }, ASSIST_URL);
      setHistorico(r.historico);
      setItens((x) => [
        ...x,
        { tipo: 'claude', texto: r.resposta, consultas: r.consultas },
        ...r.pendencias.map((p) => ({ tipo: 'proposta' as const, p })),
      ]);
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e);
      else if (err.message === 'sem_chave') setTemChave(false);
      else setItens((x) => [...x, { tipo: 'erro', texto: err.message }]);
    } finally {
      setPensando(false);
      requestAnimationFrame(() => campoRef.current?.focus());
    }
  }

  async function decidir(p: Pendencia, aplicarProposta: boolean) {
    let novo: Pendencia;
    try {
      const r = await chamar<{ status: string }>(senha, { acao: aplicarProposta ? 'aplicar' : 'descartar', id: p.id }, ASSIST_URL);
      novo = { ...p, status: r.status };
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) { onErro(e); return; }
      novo = { ...p, status: 'falhou', erro: err.message };
    }
    setItens((x) => x.map((i) => (i.tipo === 'proposta' && i.p.id === p.id ? { tipo: 'proposta', p: novo } : i)));
    setPendentesFora((x) => x.map((q) => (q.id === p.id ? novo : q)).filter((q) => q.status === 'pendente'));
    if (novo.status === 'aplicada' || novo.status === 'descartada') {
      setHistorico((h) => [...h,
        { role: 'user', content: `(O usuário ${novo.status === 'aplicada' ? 'APLICOU' : 'DESCARTOU'} a proposta ${p.id}: ${p.descricao})` },
        { role: 'assistant', content: 'Ok, anotado.' }]);
    }
  }

  function novaConversa() {
    setItens([]);
    setHistorico([]);
  }

  if (temChave === false) {
    return (
      <div className="wa-prompt">
        <div className="adm">
          <div className="adm-topo"><div><h2>Assistente</h2><p>Tire dúvidas e peça ajustes no sistema conversando com o Claude.</p></div></div>
          <section className="adm-bloco">
            <h3>Conectar o Claude</h3>
            <p className="dsp-nota">
              Crie uma chave em <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">console.anthropic.com</a> (em API Keys,
              com um cartão cadastrado em Billing) e cole aqui. A chave fica guardada no servidor e não aparece mais no painel.
            </p>
            <div className="dsp-campos">
              <label>
                <span>Chave da API (começa com sk-ant-)</span>
                <input type="password" value={chave} autoComplete="off" onChange={(e) => setChave(e.target.value)} placeholder="sk-ant-..." />
              </label>
            </div>
            {erroChave && <div className="wa-prompt-msg erro">{erroChave}</div>}
            <div className="wa-prompt-acoes"><button className="wa-botao-pri" onClick={salvarChave} disabled={!chave.trim()}>Salvar chave</button></div>
          </section>
        </div>
      </div>
    );
  }

  return (
    <div className="as-tela">
      <div className="as-rolagem">
        <div className="as-conteudo">
          <div className="as-cabecalho">
            <div>
              <h2>Assistente</h2>
              <p>Pergunte sobre os números e o atendimento, ou peça ajustes. Mudanças só valem depois que você clica em <b>Aplicar</b>.</p>
            </div>
            {itens.length > 0 && <button className="wa-botao-sec" onClick={novaConversa}>Nova conversa</button>}
          </div>

          {pendentesSoltos.length > 0 && (
            <div className="as-soltas">
              <small>Propostas esperando decisão</small>
              {pendentesSoltos.map((p) => <CartaoProposta key={p.id} p={p} onDecidir={decidir} />)}
            </div>
          )}

          {itens.length === 0 && (
            <div className="as-sugestoes">
              {SUGESTOES.map((s) => <button key={s} className="as-sugestao" onClick={() => enviar(s)}>{s}</button>)}
            </div>
          )}

          {itens.map((i, k) => {
            if (i.tipo === 'eu') return <div key={k} className="as-msg as-eu"><div>{i.texto}</div></div>;
            if (i.tipo === 'erro') return <div key={k} className="wa-prompt-msg erro">{i.texto}</div>;
            if (i.tipo === 'proposta') return <CartaoProposta key={`p${i.p.id}`} p={i.p} onDecidir={decidir} />;
            return (
              <div key={k} className="as-msg as-claude">
                <div>
                  {i.consultas && i.consultas.length > 0 && (
                    <small className="as-consultas">Consultou: {Array.from(new Set(i.consultas.map((c) => NOME_CONSULTA[c] ?? c))).join(', ')}</small>
                  )}
                  <TextoClaude texto={i.texto} />
                </div>
              </div>
            );
          })}
          {pensando && <div className="as-msg as-claude"><div className="as-pensando"><i /><i /><i /></div></div>}
          <div ref={fimRef} />
        </div>
      </div>
      <div className="as-rodape">
        <textarea
          ref={campoRef}
          rows={1}
          value={texto}
          placeholder="Pergunte ou peça um ajuste…"
          onChange={(e) => { setTexto(e.target.value); const el = e.target; el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 160)}px`; }}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !ehCelular()) { e.preventDefault(); enviar(); } }}
        />
        <button className="wa-enviar" onClick={() => enviar()} disabled={!texto.trim() || pensando} aria-label="Enviar"><IconeEnviar /></button>
      </div>
    </div>
  );
}

/* ===== Aba Disparos (templates da API) ===== */

type TplBotao = { type: string; text: string; url?: string };
type TplComp = { type: string; format?: string; text?: string; buttons?: TplBotao[] };
type Template = { id: string; name: string; status: string; language: string; category: string; parameter_format?: string; components: TplComp[] };
type DadosTemplates = {
  templates: Template[];
  numero: { display_phone_number?: string; verified_name?: string; quality_rating?: string; messaging_limit_tier?: string } | null;
  precos: Record<string, string>;
  max_disparo: number;
  numero_id?: string;
  numeros?: NumeroConta[];
};
type Disparo = {
  id: number; criado_em: string; concluido_em: string | null; template: string; idioma: string; categoria: string | null;
  total: number; enviados: number; falhas: number; status: string; texto?: string | null;
  resultados?: { tel: string; nome: string | null; ok: boolean; erro?: string }[];
};
type ValoresTpl = { header: string; header_midia: string; body: Record<string, string>; botoes: Record<string, string>; sem_nome: string };

const VALORES_VAZIOS: ValoresTpl = { header: '', header_midia: '', body: {}, botoes: {}, sem_nome: '' };
const varsDe = (t?: string) => Array.from(new Set(Array.from(String(t ?? '').matchAll(/\{\{\s*(\w+)\s*\}\}/g), (m) => m[1])));
const NOMES_TIER: Record<string, string> = {
  TIER_50: '50', TIER_250: '250', TIER_1K: '1.000', TIER_10K: '10.000', TIER_100K: '100.000', TIER_UNLIMITED: 'ilimitado',
};
const NOMES_QUALIDADE: Record<string, { t: string; cor: string }> = {
  GREEN: { t: 'Alta', cor: '#1fa855' }, YELLOW: { t: 'Média', cor: '#e8a10c' }, RED: { t: 'Baixa', cor: '#d93025' },
};
const STATUS_TPL: Record<string, string> = { APPROVED: 'aprovado', PENDING: 'em análise', REJECTED: 'reprovado', PAUSED: 'pausado', DISABLED: 'desativado' };

function normalizarTelLocal(v: string) {
  let d = v.replace(/\D/g, '').replace(/^0+/, '');
  if (d.length === 10 || d.length === 11) d = '55' + d;
  return /^\d{12,15}$/.test(d) ? d : null;
}

/* Lê a lista colada: "número" ou "número, nome" (também aceita ; ou tab) */
function lerLista(texto: string) {
  const vistos = new Set<string>();
  const validos: { tel: string; nome: string | null }[] = [];
  const invalidos: string[] = [];
  for (const linha of texto.split(/\n+/)) {
    const l = linha.trim();
    if (!l) continue;
    const m = l.match(/^([+\d\s().-]+?)\s*(?:[,;\t]\s*(.*))?$/);
    const tel = m ? normalizarTelLocal(m[1]) : null;
    if (!tel) { invalidos.push(l); continue; }
    if (vistos.has(tel)) continue;
    vistos.add(tel);
    validos.push({ tel, nome: (m?.[2] ?? '').trim() || null });
  }
  return { validos, invalidos };
}

function previaTemplate(tpl: Template, v: ValoresTpl, nome: string | null) {
  const primeiro = (nome ?? '').split(' ')[0];
  const pre = (s: string) => s.replace(/\{nome\}/gi, primeiro || v.sem_nome || '{nome}');
  const troca = (t: string, mapa: Record<string, string>) => t.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => (mapa[k] ? pre(mapa[k]) : `{{${k}}}`));
  const out: { cabecalho?: string; midia?: string; corpo: string; rodape?: string; botoes: string[] } = { corpo: '', botoes: [] };
  for (const c of tpl.components) {
    if (c.type === 'HEADER' && c.format === 'TEXT') {
      const vs = varsDe(c.text);
      out.cabecalho = troca(c.text ?? '', vs.length ? { [vs[0]]: v.header } : {});
    }
    if (c.type === 'HEADER' && c.format && c.format !== 'TEXT') out.midia = c.format === 'IMAGE' ? 'Imagem' : c.format === 'VIDEO' ? 'Vídeo' : 'Documento';
    if (c.type === 'BODY') out.corpo = troca(c.text ?? '', v.body);
    if (c.type === 'FOOTER') out.rodape = c.text;
    if (c.type === 'BUTTONS') out.botoes = (c.buttons ?? []).map((b) => b.text);
  }
  return out;
}

function AbaDisparos({
  senha, conversas, telInicial, onErro, onAbrirConversa,
}: {
  senha: string;
  conversas: Conversa[];
  telInicial: string | null;
  onErro: (e: unknown) => void;
  onAbrirConversa: (tel: string) => void;
}) {
  const [dados, setDados] = useState<DadosTemplates | null>(null);
  const [erroCarga, setErroCarga] = useState('');
  const [escolhido, setEscolhido] = useState('');
  const [valores, setValores] = useState<ValoresTpl>(VALORES_VAZIOS);
  const [lista, setLista] = useState('');
  const [confirmando, setConfirmando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const [historico, setHistorico] = useState<Disparo[]>([]);
  const [aberto, setAberto] = useState<Disparo | null>(null);
  const [numeroSel, setNumeroSel] = useState('');

  const carregar = useCallback(async () => {
    setErroCarga('');
    try {
      const r = await chamar<DadosTemplates>(senha, { acao: 'templates', ...(numeroSel ? { numero: numeroSel } : {}) });
      setDados(r);
      const aprov = r.templates.filter((t) => t.status === 'APPROVED');
      setEscolhido((atual) =>
        atual && r.templates.some((t) => `${t.name}|${t.language}` === atual) ? atual : aprov[0] ? `${aprov[0].name}|${aprov[0].language}` : ''
      );
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e);
      else setErroCarga(err.message);
    }
  }, [senha, onErro, numeroSel]);

  const carregarHistorico = useCallback(async () => {
    try {
      const r = await chamar<{ disparos: Disparo[] }>(senha, { acao: 'disparos' });
      setHistorico(r.disparos);
    } catch (e) {
      onErro(e);
    }
  }, [senha, onErro]);

  useEffect(() => { carregar(); carregarHistorico(); }, [carregar, carregarHistorico]);

  // Número vindo de uma conversa (botão "Enviar template")
  useEffect(() => {
    if (!telInicial) return;
    const c = conversas.find((x) => x.tel === telInicial);
    setLista(c?.nome ? `${telInicial}, ${c.nome}` : telInicial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [telInicial]);

  // Acompanha disparos em andamento
  const emAndamento = historico.some((d) => d.status === 'enviando');
  useEffect(() => {
    if (!emAndamento) return;
    const t = setInterval(() => { if (!document.hidden) carregarHistorico(); }, 3000);
    return () => clearInterval(t);
  }, [emAndamento, carregarHistorico]);

  const tpl = useMemo(
    () => dados?.templates.find((t) => `${t.name}|${t.language}` === escolhido) ?? null,
    [dados, escolhido]
  );
  useEffect(() => { setValores(VALORES_VAZIOS); setConfirmando(false); }, [escolhido]);

  const { validos, invalidos } = useMemo(() => lerLista(lista), [lista]);
  const maximo = dados?.max_disparo ?? 250;
  const categoria = (tpl?.category ?? '').toLowerCase();
  const preco = Number(
    dados?.precos[categoria === 'marketing' ? 'preco_meta_marketing' : categoria === 'utility' ? 'preco_meta_utilidade' : 'preco_meta_autenticacao'] ?? 0
  );
  const custo = validos.length * preco;
  const usaNome = JSON.stringify([valores.header, valores.body, valores.botoes]).toLowerCase().includes('{nome}');

  function campos() {
    if (!tpl) return [];
    const out: { chave: string; rotulo: string; valor: string; set: (v: string) => void; dica?: string }[] = [];
    for (const c of tpl.components) {
      if (c.type === 'HEADER' && c.format === 'TEXT' && varsDe(c.text).length) {
        out.push({ chave: 'h', rotulo: `Cabeçalho {{${varsDe(c.text)[0]}}}`, valor: valores.header, set: (v) => setValores((x) => ({ ...x, header: v })) });
      }
      if (c.type === 'HEADER' && c.format && c.format !== 'TEXT') {
        out.push({
          chave: 'm', rotulo: `Link da ${c.format === 'IMAGE' ? 'imagem' : c.format === 'VIDEO' ? 'do vídeo' : 'do documento'} (https)`,
          valor: valores.header_midia, set: (v) => setValores((x) => ({ ...x, header_midia: v })), dica: 'Precisa ser um link público, começando com https.',
        });
      }
      if (c.type === 'BODY') {
        for (const k of varsDe(c.text)) {
          out.push({ chave: `b${k}`, rotulo: `Texto {{${k}}}`, valor: valores.body[k] ?? '', set: (v) => setValores((x) => ({ ...x, body: { ...x.body, [k]: v } })) });
        }
      }
      if (c.type === 'BUTTONS') {
        (c.buttons ?? []).forEach((b, i) => {
          if ((b.type === 'URL' && varsDe(b.url).length) || b.type === 'COPY_CODE') {
            out.push({
              chave: `k${i}`, rotulo: b.type === 'URL' ? `Final do link do botão "${b.text}"` : `Código do botão "${b.text}"`,
              valor: valores.botoes[String(i)] ?? '', set: (v) => setValores((x) => ({ ...x, botoes: { ...x.botoes, [String(i)]: v } })),
              dica: b.type === 'URL' ? b.url : undefined,
            });
          }
        });
      }
    }
    return out;
  }
  const listaCampos = campos();

  function adicionarEtapa(etapa: EtapaId) {
    const atuais = new Set(validos.map((v) => v.tel));
    const novos = conversas.filter((c) => c.etapa === etapa && !atuais.has(c.tel)).map((c) => (c.nome ? `${c.tel}, ${c.nome}` : c.tel));
    if (!novos.length) { setMsg({ tipo: 'erro', texto: `Nenhum lead novo em ${etapaInfo(etapa).nome}.` }); return; }
    setMsg(null);
    setLista((l) => [l.trim(), ...novos].filter(Boolean).join('\n'));
  }

  async function disparar() {
    if (!tpl) return;
    setEnviando(true);
    setMsg(null);
    try {
      const r = await chamar<{ id: number; total: number; invalidos: string[] }>(senha, {
        acao: 'disparar', template: tpl.name, idioma: tpl.language, valores, numeros: validos,
        numero: numeroSel || dados?.numero_id,
      });
      setMsg({ tipo: 'ok', texto: `Disparo iniciado para ${numero(r.total)} número(s). Acompanhe o andamento logo abaixo.` });
      setLista('');
      setConfirmando(false);
      carregarHistorico();
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e);
      else setMsg({ tipo: 'erro', texto: err.message });
      setConfirmando(false);
    } finally {
      setEnviando(false);
    }
  }

  async function abrirDetalhe(id: number) {
    if (aberto?.id === id) { setAberto(null); return; }
    try {
      const r = await chamar<{ disparo: Disparo }>(senha, { acao: 'disparos', id });
      setAberto(r.disparo);
    } catch (e) {
      onErro(e);
    }
  }

  if (!dados) {
    return (
      <div className="wa-prompt">
        <div className="adm">
          {erroCarga ? (
            <section className="adm-bloco">
              <div className="wa-prompt-msg erro">{erroCarga}</div>
              <div className="wa-prompt-acoes"><button className="wa-botao-sec" onClick={carregar}>Tentar de novo</button></div>
            </section>
          ) : (
            <div className="wa-carregando">Buscando templates na Meta…</div>
          )}
        </div>
      </div>
    );
  }

  const qual = NOMES_QUALIDADE[dados.numero?.quality_rating ?? ''];
  const exemplo = validos[0]?.nome ?? conversas.find((c) => c.nome)?.nome ?? 'Marcos';
  const previa = tpl ? previaTemplate(tpl, valores, usaNome ? exemplo : null) : null;
  const passou = validos.length > maximo;
  const podeEnviar = Boolean(tpl) && validos.length > 0 && !passou && !enviando;

  return (
    <div className="wa-prompt">
      <div className="adm">
        <div className="adm-topo">
          <div>
            <h2>Disparo de templates</h2>
            <p>Mensagens aprovadas pela Meta. São as únicas que chegam para quem não falou com você nas últimas 24h.</p>
          </div>
          <button className="wa-botao-sec" onClick={() => { carregar(); carregarHistorico(); }}>Atualizar</button>
        </div>

        {(dados.numeros?.length ?? 0) > 1 && (
          <div className="adm-campos">
            <label>
              <span>Disparar pelo número</span>
              <select value={numeroSel || dados.numero_id || ''} onChange={(e) => { setNumeroSel(e.target.value); setConfirmando(false); }}>
                {dados.numeros!.map((n) => (
                  <option key={n.phone_number_id} value={n.phone_number_id}>
                    {nomeNumero(n)}{n.display_phone_number ? ` (${n.display_phone_number})` : ''}
                  </option>
                ))}
              </select>
              <small>Cada número tem seus próprios templates aprovados na Meta.</small>
            </label>
          </div>
        )}

        {dados.numero && (
          <div className="adm-grade">
            <div><span>Número</span><b>{dados.numero.display_phone_number ?? ''}</b></div>
            <div><span>Limite da Meta (contatos novos por 24h)</span><b>{NOMES_TIER[dados.numero.messaging_limit_tier ?? ''] ?? dados.numero.messaging_limit_tier ?? '?'}</b></div>
            <div><span>Qualidade do número</span><b style={qual ? { color: qual.cor } : undefined}>{qual?.t ?? dados.numero.quality_rating ?? '?'}</b></div>
          </div>
        )}

        <section className="adm-bloco">
          <h3>1. Template</h3>
          {dados.templates.length === 0 ? (
            <div className="wa-prompt-msg erro">Nenhum template encontrado nessa conta. Crie um no Gerenciador do WhatsApp e espere a aprovação.</div>
          ) : (
            <div className="dsp-templates">
              {dados.templates.map((t) => {
                const id = `${t.name}|${t.language}`;
                const ok = t.status === 'APPROVED';
                return (
                  <button
                    key={id}
                    className={`dsp-tpl ${escolhido === id ? 'ativo' : ''}`}
                    disabled={!ok}
                    onClick={() => setEscolhido(id)}
                  >
                    <b>{t.name}</b>
                    <span>{nomeCategoria(t.category)} · {t.language.replace('_', '-')} · {STATUS_TPL[t.status] ?? t.status}</span>
                  </button>
                );
              })}
            </div>
          )}

          {tpl && (
            <div className="dsp-montagem">
              <div className="dsp-campos">
                {listaCampos.length === 0 ? (
                  <p className="dsp-nota">Esse template não tem variáveis. Vai exatamente como na prévia.</p>
                ) : (
                  <>
                    {listaCampos.map((c) => (
                      <label key={c.chave}>
                        <span>{c.rotulo}</span>
                        <input value={c.valor} onChange={(e) => c.set(e.target.value)} placeholder={c.chave === 'm' ? 'https://' : 'Texto ou {nome}'} />
                        {c.dica && <small>{c.dica}</small>}
                      </label>
                    ))}
                    <p className="dsp-nota">Escreva <b>{'{nome}'}</b> para usar o primeiro nome de cada lead.</p>
                    {usaNome && (
                      <label>
                        <span>Quando o lead não tiver nome, usar</span>
                        <input value={valores.sem_nome} onChange={(e) => setValores((x) => ({ ...x, sem_nome: e.target.value }))} placeholder="Ex.: tudo bem" />
                      </label>
                    )}
                  </>
                )}
              </div>
              {previa && (
                <div className="dsp-previa">
                  <div className="dsp-previa-rotulo">Prévia</div>
                  <div className="dsp-balao">
                    {previa.midia && <div className="dsp-midia">{previa.midia}</div>}
                    {previa.cabecalho && <div className="dsp-cab">{previa.cabecalho}</div>}
                    <div className="dsp-corpo"><TextoWhats texto={previa.corpo} /></div>
                    {previa.rodape && <div className="dsp-rodape">{previa.rodape}</div>}
                    {previa.botoes.map((b) => <div key={b} className="dsp-botao">{b}</div>)}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        <section className="adm-bloco">
          <h3>2. Para quem</h3>
          <div className="dsp-etapas">
            <span>Adicionar leads de:</span>
            {ETAPAS.map((e) => (
              <button key={e.id} className="wa-chip" onClick={() => adicionarEtapa(e.id)}>
                <i style={{ background: e.cor }} />{e.curto} <b>{conversas.filter((c) => c.etapa === e.id).length}</b>
              </button>
            ))}
          </div>
          <textarea
            className="dsp-lista"
            rows={6}
            value={lista}
            onChange={(e) => { setLista(e.target.value); setConfirmando(false); }}
            placeholder={'Um por linha. Pode colocar o nome depois da vírgula:\n51999998888, Marcos\n5534991180877'}
          />
          <div className="dsp-contagem">
            <span><b>{numero(validos.length)}</b> número(s) válido(s)</span>
            {invalidos.length > 0 && <span className="dsp-ruim">{invalidos.length} linha(s) ignorada(s): {invalidos.slice(0, 3).join(' · ')}{invalidos.length > 3 ? '…' : ''}</span>}
            {passou && <span className="dsp-ruim">Máximo de {maximo} por disparo.</span>}
          </div>
        </section>

        <section className="adm-bloco">
          <h3>3. Enviar</h3>
          <div className="adm-grade">
            <div><span>Mensagens</span><b>{numero(validos.length)}</b></div>
            <div><span>Preço por mensagem ({nomeCategoria(categoria || 'marketing')})</span><b>{reais(preco)}</b></div>
            <div><span>Custo estimado</span><b>{reais(custo)}</b></div>
          </div>
          <p className="dsp-nota">
            A Meta cobra por template entregue. Quem responder volta para a conversa normal e a IA atende. Mande só para quem pediu para receber: muitos bloqueios derrubam a qualidade do número e a Meta reduz o limite.
          </p>
          {msg && <div className={`wa-prompt-msg ${msg.tipo}`}>{msg.texto}</div>}
          <div className="wa-prompt-acoes">
            {!confirmando ? (
              <button className="wa-botao-pri" disabled={!podeEnviar} onClick={() => setConfirmando(true)}>
                Disparar para {numero(validos.length)}
              </button>
            ) : (
              <>
                <button className="wa-botao-sec" onClick={() => setConfirmando(false)} disabled={enviando}>Voltar</button>
                <button className="wa-botao-pri dsp-confirmar" onClick={disparar} disabled={enviando}>
                  {enviando ? 'Iniciando…' : `Confirmar: ${numero(validos.length)} mensagens, ${reais(custo)}`}
                </button>
              </>
            )}
          </div>
        </section>

        <section className="adm-bloco">
          <h3>Últimos disparos</h3>
          {historico.length === 0 ? (
            <p className="dsp-nota">Nenhum disparo ainda.</p>
          ) : (
            <div className="dsp-historico">
              {historico.map((d) => {
                const feitos = d.enviados + d.falhas;
                return (
                  <div key={d.id} className="dsp-item">
                    <button className="dsp-item-topo" onClick={() => abrirDetalhe(d.id)}>
                      <div>
                        <b>{d.template}</b>
                        <span>{new Date(d.criado_em).toLocaleString('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                      <div className="dsp-item-num">
                        <span className="dsp-ok">{d.enviados} enviados</span>
                        {d.falhas > 0 && <span className="dsp-ruim">{d.falhas} falhas</span>}
                        <span>{d.status === 'enviando' ? `${feitos}/${d.total}` : 'concluído'}</span>
                      </div>
                    </button>
                    {d.status === 'enviando' && <Barra valor={feitos} maximo={d.total} alerta={2} />}
                    {aberto?.id === d.id && (
                      <div className="dsp-detalhe">
                        {(aberto.resultados ?? []).length === 0 && <p className="dsp-nota">Sem resultados ainda.</p>}
                        {(aberto.resultados ?? []).map((r, i) => (
                          <div key={i} className="dsp-res">
                            <button className="wa-link" onClick={() => onAbrirConversa(r.tel)}>{r.nome ?? formatarTel(r.tel)}</button>
                            {r.ok ? <span className="dsp-ok">enviado</span> : <span className="dsp-ruim">{r.erro}</span>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

/* ===== Aprovar: pedidos para o fornecedor (SRSMM) ===== */
const FORNECEDOR_URL = API.replace(/\/painel\/?$/, '/fornecedor');

type ItemForn = { nome: string; servico: string | null; quantidade: number; pedido_id?: string | null; erro?: string | null; status?: string | null; restante?: number | null };
type PedidoForn = {
  id: number; criado_em: string; tel: string | null; pacote: string | null; link: string | null; valor: number | null; origem: string;
  motivo: string | null; status: string; itens: ItemForn[]; aprovado_por: string | null; aprovado_em: string | null; erro: string | null;
  loja_pedido_id: number | null; rede: string | null; nome: string | null; instagram: string | null; loja_codigo: string | null;
  auto?: AutoResultado | null; auto_aprovado?: boolean; comprovante?: ComprovanteLido | null; codigo?: string | null;
};
type RegraAuto = { regra: string; ok: boolean; detalhe: string };
type AutoResultado = { em: string; resultado: string; regras: RegraAuto[]; custo: number | null; simulado?: boolean };
// Só falta o link certo (comprovante e o resto ok): espera o cliente, fica na aba Esperando link e não em Para aprovar
function soFaltaLink(p: PedidoForn) {
  if (p.status !== 'aguardando') return false;
  const falhas = (p.auto?.regras ?? []).filter((r) => !r.ok);
  return falhas.length > 0 && falhas.every((r) => /^Link válido/i.test(r.regra));
}
type ComprovanteLido = {
  lido: boolean; erro?: string; url?: string; tipo?: string; valor?: number | null; data?: string | null; hora?: string | null;
  recebedor_nome?: string | null; recebedor_documento?: string | null; instituicao?: string | null; id_transacao?: string | null;
};
type OfertaAuto = { nome: string; preco: number; itens: { nome: string; quantidade: number }[] };
type RegrasAutoCfg = {
  ativo: boolean; custo_max: number; max_dia_cliente: number; max_dia_total: number; link_repetido_horas: number;
  recebedor_chave: string; recebedor_nome: string; aprovar_loja: boolean; ofertas: OfertaAuto[];
};
type PacoteItemForn = { id: number; pacote: string; nome: string; quantidade: number; servico: string | null; ordem: number };
type CategoriaForn = { rede: string; categoria: string; servico: string | null };
type ListaForn = {
  pedidos: PedidoForn[]; contagem: Record<string, number>; configurado: boolean; api_url: string;
  pacote_itens: PacoteItemForn[]; categorias: CategoriaForn[]; pacotes: string[];
};
type ServicoForn = { id: string; nome: string; categoria: string; preco: string | number | null; min: string | number | null; max: string | number | null; tipo: string | null };

const STATUS_FORN: Record<string, { nome: string; cor: string }> = {
  aguardando: { nome: 'Para aprovar', cor: '#d6249f' },
  enviando: { nome: 'Enviando…', cor: '#7b2ff7' },
  enviado: { nome: 'Enviado ao fornecedor', cor: '#7b2ff7' },
  parcial: { nome: 'Enviado em parte', cor: '#ff6a3d' },
  erro: { nome: 'Erro no envio', cor: '#c2410c' },
  concluido: { nome: 'Concluído', cor: '#16a34a' },
  recusado: { nome: 'Recusado', cor: '#8a7fa6' },
};
const ORIGEM_FORN: Record<string, string> = { ia: 'IA do WhatsApp', loja: 'Loja do site', manual: 'Criado no painel' };
const STATUS_ITEM_FORN: Record<string, string> = {
  pending: 'Na fila', 'in progress': 'Em andamento', processing: 'Processando', partial: 'Parcial', completed: 'Concluído', canceled: 'Cancelado', cancelled: 'Cancelado',
};
const reaisForn = (v: number | null) => (v == null ? 'sem valor' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));

/* ===== Abrir link em nova guia ===== */

// Aceita "instagram.com/p/..." sem https e devolve um endereço que abre
function urlAbrivel(texto: string | null | undefined): string | null {
  const t = String(texto ?? '').trim();
  if (!t) return null;
  if (/^https?:\/\/\S+\.\S+/i.test(t)) return t;
  if (/^(www\.)?[a-z0-9-]+\.[a-z]{2,}\/\S*/i.test(t)) return `https://${t}`;
  return null;
}

function BotaoAbrirLink({ url, compacto }: { url: string | null | undefined; compacto?: boolean }) {
  const href = urlAbrivel(url);
  if (!href) return null;
  return (
    <a className={`btn-abrir-link ${compacto ? 'compacto' : ''}`} href={href} target="_blank" rel="noopener noreferrer" title={href} onClick={(e) => e.stopPropagation()}>
      <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M14 3h7v7h-2V6.41l-9.29 9.3-1.42-1.42L17.59 5H14V3zM5 5h6v2H7v10h10v-4h2v6H5V5z" /></svg>
      Abrir link
    </a>
  );
}

/* ===== Pedido personalizado (quando a IA errou ou foi negociado outro pacote) ===== */

type LinhaPersonalizada = { marcado: boolean; nome: string; quantidade: string; servico: string };

// Serviço mais usado para cada tipo de item, tirado dos itens dos pacotes
function servicoPadrao(itens: PacoteItemForn[], nome: string) {
  const n = nome.toLowerCase();
  const conta = new Map<string, number>();
  for (const i of itens) if (i.servico && i.nome.toLowerCase() === n) conta.set(i.servico, (conta.get(i.servico) ?? 0) + 1);
  let melhor = '';
  let max = 0;
  conta.forEach((v, k) => { if (v > max) { max = v; melhor = k; } });
  return melhor;
}

function NovoPedidoPersonalizado({ senha, telInicial, linkInicial, onFechar, onCriado, enviarDireto }: {
  senha: string; telInicial?: string; linkInicial?: string; onFechar: () => void;
  onCriado: (r: { enviado?: boolean; status?: string; erro?: string | null }) => void; enviarDireto?: boolean;
}) {
  const [itensPacotes, setItensPacotes] = useState<PacoteItemForn[] | null>(null);
  const [pacotesEmUso, setPacotesEmUso] = useState<Set<string> | null>(null);
  const [categorias, setCategorias] = useState<CategoriaForn[]>([]);
  const [servicos, setServicos] = useState<ServicoForn[]>([]);
  const [tel, setTel] = useState(telInicial ?? '');
  const [link, setLink] = useState(linkInicial ?? '');
  const [valor, setValor] = useState('');
  const [nome, setNome] = useState('');
  const [motivo, setMotivo] = useState('');
  const [linhas, setLinhas] = useState<LinhaPersonalizada[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const r = await chamar<ListaForn>(senha, { acao: 'lista' }, FORNECEDOR_URL);
        setItensPacotes(r.pacote_itens);
        setCategorias(r.categorias ?? []);
        const segIg = (r.categorias ?? []).find((c) => c.rede === 'instagram' && /seguidores/i.test(c.categoria))?.servico ?? '';
        // Os mais comuns já vêm marcados; os outros ficam disponíveis para marcar
        setLinhas([
          { marcado: true, nome: 'Curtidas', quantidade: '200', servico: servicoPadrao(r.pacote_itens, 'Curtidas') },
          { marcado: true, nome: 'Visualizações', quantidade: '1000', servico: servicoPadrao(r.pacote_itens, 'Visualizações') },
          { marcado: true, nome: 'Compartilhamentos', quantidade: '100', servico: servicoPadrao(r.pacote_itens, 'Compartilhamentos') },
          { marcado: false, nome: 'Comentários', quantidade: '50', servico: servicoPadrao(r.pacote_itens, 'Comentários') },
          { marcado: false, nome: 'Seguidores', quantidade: '100', servico: segIg || servicoPadrao(r.pacote_itens, 'Seguidores') },
        ]);
      } catch (e) {
        setMsg((e as Error).message);
      }
      try {
        const s = await chamar<{ servicos: ServicoForn[] }>(senha, { acao: 'servicos' }, FORNECEDOR_URL);
        setServicos(s.servicos);
      } catch { /* sem a lista, o nome do serviço só não aparece */ }
      try {
        // Só os pacotes que algum número ativo vende aparecem no atalho
        const e = await chamar<DadosEstr>(senha, { acao: 'ler' }, ESTRATEGIAS_URL);
        setPacotesEmUso(new Set(e.numeros.filter((n) => n.ativo !== false).flatMap((n) => n.pacotes ?? [])));
      } catch { /* sem a lista, mostra todos */ }
    })();
  }, [senha]);

  const porId = new Map(servicos.map((s) => [s.id, s]));
  const marcadas = linhas.filter((l) => l.marcado);
  const custo = marcadas.reduce((t, l) => {
    const p = Number(porId.get(l.servico)?.preco);
    return Number.isFinite(p) ? t + (p * (Number(l.quantidade) || 0)) / 1000 : t;
  }, 0);
  const mudar = (k: number, campo: keyof LinhaPersonalizada, v: string | boolean) =>
    setLinhas((l) => l.map((x, j) => (j === k ? { ...x, [campo]: v } : x)));
  // Atalho: escolher um serviço que vendemos na loja (seguidores, stories, TikTok...) ou um pacote inteiro do WhatsApp
  const nomesPacotes = Array.from(new Set((itensPacotes ?? []).map((i) => i.pacote))).filter((pn) => !pacotesEmUso?.size || pacotesEmUso.has(pn));
  const redes = Array.from(new Set(categorias.map((c) => c.rede)));
  function escolherAtalho(v: string) {
    if (v.startsWith('pac:')) {
      const pac = v.slice(4);
      const itens = (itensPacotes ?? []).filter((i) => i.pacote === pac);
      if (!itens.length) return;
      setLinhas(itens.map((i) => ({ marcado: true, nome: i.nome, quantidade: String(i.quantidade), servico: i.servico ?? '' })));
      if (!nome) setNome(pac.slice(0, 40));
      return;
    }
    const c = categorias[Number(v.slice(4))];
    if (!c) return;
    const minimo = Number(porId.get(c.servico ?? '')?.min) || 100;
    const rotulo = c.rede === 'instagram' ? c.categoria : `${c.categoria} ${NOME_REDE[c.rede] ?? c.rede}`;
    setLinhas((l) => {
      // Reaproveita uma linha vazia ou a linha desmarcada de mesmo nome (ex.: Seguidores)
      const k = l.findIndex((x) => !x.marcado && (!x.nome || c.categoria.toLowerCase().startsWith(x.nome.toLowerCase())));
      const nova = { marcado: true, nome: rotulo, quantidade: String(Math.max(minimo, 100)), servico: c.servico ?? '' };
      return k >= 0 ? l.map((x, j) => (j === k ? nova : x)) : [...l, nova];
    });
  }

  async function criar() {
    setSalvando(true);
    setMsg('');
    try {
      const r = await chamar<{ enviado?: boolean; status?: string; erro?: string | null }>(senha, {
        acao: 'personalizado', tel, link, valor, nome, motivo, enviar: Boolean(enviarDireto),
        itens: marcadas.map((l) => ({ nome: l.nome, quantidade: Number(l.quantidade) || 0, servico: l.servico })),
      }, FORNECEDOR_URL);
      onCriado(r);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="wa-modal-fundo" onClick={onFechar}>
      <div className="wa-modal ped-modal" onClick={(e) => e.stopPropagation()}>
        <div className="wa-modal-topo">
          <b>Pedido personalizado</b>
          <button className="wa-modal-x" onClick={onFechar} aria-label="Fechar">✕</button>
        </div>
        <div className="wa-modal-corpo esq-form">
          <small className="est-dica">{enviarDireto
            ? 'Como é você quem está criando, o pedido vai direto para o fornecedor ao clicar em Criar e enviar. Ele aparece em Aprovar já como enviado.'
            : 'Para quando a IA errou o pedido ou o cliente negociou algo fora dos pacotes. O pedido entra em Aprovar, para conferir e enviar.'}</small>
          <div className="esq-duas">
            <label className="est-campo"><span>WhatsApp do cliente</span><input value={tel} inputMode="tel" placeholder="5551999999999" onChange={(e) => setTel(e.target.value)} /></label>
            <label className="est-campo"><span>Valor pago (R$)</span><input value={valor} inputMode="decimal" placeholder="0,00" onChange={(e) => setValor(e.target.value.replace(/[^\d,]/g, ''))} /></label>
          </div>
          <label className="est-campo">
            <span>Link do post</span>
            <div className="ped-link">
              <input value={link} inputMode="url" placeholder="https://www.instagram.com/p/..." onChange={(e) => setLink(e.target.value)} />
              <BotaoAbrirLink url={link} />
            </div>
          </label>
          <label className="est-campo"><span>Nome do pedido (opcional)</span><input value={nome} maxLength={40} placeholder="Ex.: Combo negociado" onChange={(e) => setNome(e.target.value)} /></label>

          <div className="esq-bloco">
            <div className="esq-bloco-topo"><b>Serviços</b><button className="wa-link" onClick={() => setLinhas([...linhas, { marcado: true, nome: '', quantidade: '', servico: '' }])}>+ Outro serviço</button></div>
            {!itensPacotes && !msg && <div className="wa-carregando">Carregando…</div>}
            {itensPacotes && (
              <select className="ped-atalho" value="" onChange={(e) => { escolherAtalho(e.target.value); e.target.value = ''; }} aria-label="Adicionar serviço ou pacote">
                <option value="">➕ Adicionar serviço que vendemos (seguidores, stories, TikTok…) ou um pacote</option>
                {redes.map((rd) => (
                  <optgroup key={rd} label={NOME_REDE[rd] ?? rd}>
                    {categorias.map((c, i) => c.rede === rd ? <option key={i} value={`cat:${i}`}>{c.categoria}{c.servico ? ` (nº ${c.servico})` : ''}</option> : null)}
                  </optgroup>
                ))}
                {nomesPacotes.length > 0 && (
                  <optgroup label="Pacotes do WhatsApp (troca todos os serviços)">
                    {nomesPacotes.map((pn) => <option key={pn} value={`pac:${pn}`}>{pn}</option>)}
                  </optgroup>
                )}
              </select>
            )}
            {linhas.map((l, k) => {
              const s = porId.get(l.servico);
              const fora = s && l.marcado && (Number(l.quantidade) < Number(s.min) || (s.max && Number(l.quantidade) > Number(s.max)));
              return (
                <div key={k} className={`ped-linha ${l.marcado ? '' : 'desmarcada'}`}>
                  <input type="checkbox" checked={l.marcado} onChange={(e) => mudar(k, 'marcado', e.target.checked)} aria-label={`Incluir ${l.nome || 'serviço'}`} />
                  <input value={l.nome} placeholder="Serviço" onChange={(e) => mudar(k, 'nome', e.target.value)} />
                  <input value={l.quantidade} inputMode="numeric" placeholder="Qtd." onChange={(e) => mudar(k, 'quantidade', e.target.value.replace(/\D/g, ''))} />
                  <input value={l.servico} inputMode="numeric" list="forn-servicos-ped" placeholder="nº forn." onChange={(e) => mudar(k, 'servico', e.target.value.replace(/\D/g, ''))} />
                  {(s || fora) && (
                    <small className={`ped-serv ${fora ? 'apr-falta' : ''}`}>
                      {fora ? `Esse serviço aceita de ${Number(s!.min).toLocaleString('pt-BR')} a ${Number(s!.max).toLocaleString('pt-BR')}.` : s!.nome}
                    </small>
                  )}
                </div>
              );
            })}
            <datalist id="forn-servicos-ped">
              {servicos.slice(0, 400).map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
            </datalist>
            {custo > 0 && <small className="est-dica">Custo estimado no fornecedor: {reaisForn(Math.round(custo * 100) / 100)}</small>}
          </div>

          <label className="est-campo"><span>Observação (opcional)</span><input value={motivo} maxLength={200} placeholder="Ex.: IA registrou o pacote errado" onChange={(e) => setMotivo(e.target.value)} /></label>
          {msg && <div className="wa-prompt-msg erro">{msg}</div>}
          <div className="wa-prompt-acoes">
            <button className="wa-botao-sec" onClick={onFechar}>Cancelar</button>
            <button className="wa-botao-pri" onClick={criar}
              disabled={salvando || !marcadas.length || (enviarDireto && (!urlAbrivel(link) || marcadas.some((l) => !l.servico)))}
              title={enviarDireto && !urlAbrivel(link) ? 'Coloque o link do post' : enviarDireto && marcadas.some((l) => !l.servico) ? 'Falta o nº do fornecedor em algum serviço' : undefined}>
              {salvando ? (enviarDireto ? 'Enviando…' : 'Criando…') : enviarDireto ? 'Criar e enviar agora' : 'Criar pedido para aprovar'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ===== Reposições: cliente pediu reposição de um pedido já entregue (a IA registra) ===== */
type Reposicao = {
  id: number; tel: string; nome: string | null; instagram: string | null; numero_id: string | null; pedido_fornecedor_id: number | null;
  codigo: string | null; pacote: string | null; link: string | null; motivo: string | null; status: 'aberta' | 'solicitada' | 'feita' | 'recusada';
  ids_fornecedor: { nome: string; quantidade: number; pedido_id: string; servico: string | null }[];
  refill: { em: string; quem: string; resultados: { pedido_id: string; nome: string; ok: boolean; refill: unknown; erro: string | null }[] } | null;
  nota: string | null; quem: string | null; criado_em: string; resolvido_em: string | null;
};
// Só curtidas e seguidores caem; visualizações, compartilhamentos e o resto não precisam de refill
const caiRefill = (nome: string) => /curtid|seguid|like|follow/i.test(nome);
const idsRefill = (r: Reposicao) => r.ids_fornecedor.filter((i) => caiRefill(i.nome));
const STATUS_REPO: Record<Reposicao['status'], string> = { aberta: 'Aberta', solicitada: 'Refill pedido', feita: 'Reposição feita', recusada: 'Não precisou' };
function Reposicoes({ senha, onErro, onAbrirConversa, onContagem }: {
  senha: string; onErro: (e: unknown) => void; onAbrirConversa: (tel: string) => void; onContagem: (n: number) => void;
}) {
  const papel = usePapel();
  const [lista, setLista] = useState<Reposicao[] | null>(null);
  const [filtro, setFiltro] = useState<'abertas' | 'fechadas'>('abertas');
  const [ocupado, setOcupado] = useState<number | null>(null);
  const [msg, setMsg] = useState<Record<number, string>>({});
  const carregar = useCallback(async () => {
    try {
      const r = await chamar<{ reposicoes: Reposicao[] }>(senha, { acao: 'reposicoes_listar' }, PRIORIDADE_URL);
      setLista(r.reposicoes);
      onContagem(r.reposicoes.filter((x) => x.status === 'aberta').length);
    } catch (e) { onErro(e); }
  }, [senha, onErro, onContagem]);
  useEffect(() => { carregar(); }, [carregar]);
  async function mudar(r: Reposicao, status: Reposicao['status']) {
    setOcupado(r.id);
    try { await chamar(senha, { acao: 'reposicao_status', id: r.id, status }, PRIORIDADE_URL); await carregar(); } catch (e) { onErro(e); } finally { setOcupado(null); }
  }
  async function refill(r: Reposicao) {
    setOcupado(r.id);
    try {
      const pedidos = idsRefill(r).map((i) => i.pedido_id);
      if (!pedidos.length) { setMsg((m) => ({ ...m, [r.id]: 'Esse pedido não tem curtidas nem seguidores, então não precisa de refill.' })); return; }
      const x = await chamar<{ resultados: { nome: string; ok: boolean; erro: string | null }[] }>(senha, { acao: 'reposicao_refill', id: r.id, pedidos }, PRIORIDADE_URL);
      const ok = x.resultados.filter((i) => i.ok).length;
      setMsg((m) => ({ ...m, [r.id]: !x.resultados.length ? 'Esse pedido não tem ID no fornecedor.' : `${ok} de ${x.resultados.length} serviços com refill pedido.${x.resultados.filter((i) => !i.ok).map((i) => ` ${i.nome}: ${i.erro}`).join('')}` }));
      await carregar();
    } catch (e) { onErro(e); } finally { setOcupado(null); }
  }
  // Copia de uma vez os números de pedido no fornecedor de todas as reposições em aberto e dá elas como resolvidas
  const [copiandoTodos, setCopiandoTodos] = useState(false);
  const [avisoTodos, setAvisoTodos] = useState('');
  async function copiarTodos(abertasAgora: Reposicao[]) {
    const comId = abertasAgora.filter((r) => idsRefill(r).length);
    const ids = comId.reduce<string[]>((t, r) => t.concat(idsRefill(r).map((i) => i.pedido_id)), []);
    if (!ids.length) return;
    try { await navigator.clipboard.writeText(ids.join(',')); } catch { setAvisoTodos('Não consegui copiar. Tente de novo.'); return; }
    setCopiandoTodos(true);
    try {
      for (const r of comId) await chamar(senha, { acao: 'reposicao_status', id: r.id, status: 'feita' }, PRIORIDADE_URL);
      setAvisoTodos(`${ids.length} ${ids.length === 1 ? 'número copiado' : 'números copiados'} (separados por vírgula) e ${comId.length} ${comId.length === 1 ? 'reposição resolvida' : 'reposições resolvidas'}. Cole no refill do fornecedor.`);
      await carregar();
    } catch (e) { onErro(e); } finally { setCopiandoTodos(false); }
  }
  if (!lista) return <div className="wa-carregando">Carregando…</div>;
  const abertas = lista.filter((r) => r.status === 'aberta' || r.status === 'solicitada');
  const fechadas = lista.filter((r) => r.status === 'feita' || r.status === 'recusada');
  const mostrar = filtro === 'abertas' ? abertas : fechadas;
  const so = papel === 'espectador';
  return (
    <>
      <div className="mel-filtros">
        <button className={`wa-chip ${filtro === 'abertas' ? 'ativo' : ''}`} onClick={() => setFiltro('abertas')}>Em aberto <b>{abertas.length}</b></button>
        <button className={`wa-chip ${filtro === 'fechadas' ? 'ativo' : ''}`} onClick={() => setFiltro('fechadas')}>Resolvidas <b>{fechadas.length}</b></button>
        <button className="wa-link" onClick={carregar}>Atualizar</button>
      </div>
      <p className="dsp-nota">A IA registra aqui quando o cliente diz que um pedido já entregue caiu. Ela avisa que vamos conferir e, se precisar, repor em até 24 horas.</p>
      {!so && filtro === 'abertas' && abertas.some((r) => idsRefill(r).length) && (
        <div className="repo-todos">
          <button className="wa-botao" disabled={copiandoTodos} onClick={() => copiarTodos(abertas)}>
            {copiandoTodos ? 'Copiando…' : `📋 Copiar todos os IDs do fornecedor (${abertas.reduce((t, r) => t + idsRefill(r).length, 0)})`}
          </button>
          <small>Copia só os números de curtidas e seguidores (os que caem) de todas as reposições em aberto e já marca cada uma como resolvida.</small>
        </div>
      )}
      {avisoTodos && <div className="wa-prompt-msg">{avisoTodos}</div>}
      {!mostrar.length ? (
        <div className="mel-vazio">{filtro === 'abertas' ? 'Nenhum pedido de reposição em aberto.' : 'Nenhuma reposição resolvida ainda.'}</div>
      ) : mostrar.map((r) => (
        <div key={r.id} className={`repo-cartao ${r.status}`}>
          <div className="repo-topo">
            <div>
              <b>{r.nome ?? formatarTel(r.tel)}</b>{r.instagram && <i className="wa-tag-ig">@{r.instagram}</i>}
              <small> · pediu {quando(r.criado_em)}</small>
            </div>
            <span className={`repo-status ${r.status}`}>{STATUS_REPO[r.status]}</span>
          </div>
          <div className="repo-linha"><span>Pedido</span><b>{r.codigo ?? (r.pedido_fornecedor_id ? `#${r.pedido_fornecedor_id}` : '–')}</b>{r.pacote && <em>{r.pacote}</em>}</div>
          {r.link && <div className="repo-linha"><span>Link</span><a href={r.link} target="_blank" rel="noreferrer">{r.link}</a></div>}
          {r.motivo && <div className="repo-linha"><span>Cliente disse</span><em>{r.motivo}</em></div>}
          <div className="repo-ids">
            <span>Pedido no fornecedor</span>
            {r.ids_fornecedor.length ? r.ids_fornecedor.map((i) => {
              const res = r.refill?.resultados.find((x) => x.pedido_id === i.pedido_id);
              return (
                <button key={i.pedido_id} className="repo-id" title="Copiar o número do pedido no fornecedor" onClick={() => { navigator.clipboard?.writeText(i.pedido_id).catch(() => null); setMsg((m) => ({ ...m, [r.id]: `Pedido ${i.pedido_id} copiado.` })); }}>
                  Pedido nº <b>{i.pedido_id}</b> · {i.nome} ({numero(i.quantidade)}){i.servico ? <small className="repo-serv"> serviço {i.servico}</small> : null}{!caiRefill(i.nome) ? <small className="repo-serv"> (não cai, sem refill)</small> : null}{res ? (res.ok ? ' ✅' : ' ⚠️') : ''}
                </button>
              );
            }) : <em>sem ID (pedido não foi para o fornecedor pela API)</em>}
          </div>
          {r.refill && <small className="repo-refill">Refill pedido por {nomeEquipe(r.refill.quem)} {quando(r.refill.em)}.{r.refill.resultados.filter((x) => !x.ok).map((x) => ` ${x.nome}: ${x.erro}`).join('')}</small>}
          {msg[r.id] && <small className="repo-refill">{msg[r.id]}</small>}
          <div className="repo-botoes">
            <button className="wa-botao-sec" onClick={() => onAbrirConversa(r.tel)}>💬 Abrir chat</button>
            {!so && (r.status === 'aberta' || r.status === 'solicitada') && (
              <>
                {idsRefill(r).length > 0 && <button className="wa-botao-sec" disabled={ocupado === r.id} onClick={() => refill(r)}>{ocupado === r.id ? 'Pedindo…' : '🔁 Pedir refill no fornecedor'}</button>}
                <button className="wa-botao" disabled={ocupado === r.id} onClick={() => mudar(r, 'feita')}>✅ Reposição feita</button>
                <button className="wa-botao-sec" disabled={ocupado === r.id} onClick={() => mudar(r, 'recusada')}>Não precisou</button>
              </>
            )}
            {!so && (r.status === 'feita' || r.status === 'recusada') && (
              <button className="wa-link" disabled={ocupado === r.id} onClick={() => mudar(r, 'aberta')}>Reabrir</button>
            )}
          </div>
        </div>
      ))}
    </>
  );
}

function AbaAprovar({ senha, onErro, onAbrirConversa, onContagem }: {
  senha: string; onErro: (e: unknown) => void; onAbrirConversa: (tel: string) => void; onContagem: (n: number) => void;
}) {
  const papel = usePapel();
  const [parte, setParte] = useState<'pedidos' | 'reposicoes' | 'travados' | 'automatico' | 'servicos' | 'conexao'>('pedidos');
  const [nTravados, setNTravados] = useState(0);
  const [autoLigado, setAutoLigado] = useState<boolean | null>(null);
  const [nReposicoes, setNReposicoes] = useState(0);
  useEffect(() => {
    const ler = () => chamar<{ reposicoes: Reposicao[] }>(senha, { acao: 'reposicoes_listar' }, PRIORIDADE_URL)
      .then((r) => setNReposicoes(r.reposicoes.filter((x) => x.status === 'aberta').length)).catch(() => null);
    ler();
    const t = setInterval(() => { if (!document.hidden) ler(); }, 60_000);
    return () => clearInterval(t);
  }, [senha]);
  useEffect(() => {
    chamar<{ regras: RegrasAutoCfg }>(senha, { acao: 'auto_ler' }, FORNECEDOR_URL).then((d) => setAutoLigado(d.regras.ativo)).catch(() => null);
  }, [senha]);
  const [filtro, setFiltro] = useState<'aprovar' | 'enviados' | 'concluido' | 'recusado' | 'todos'>('aprovar');
  const [dados, setDados] = useState<ListaForn | null>(null);
  const [erro, setErro] = useState('');
  const [saldo, setSaldo] = useState<string | null>(null);
  const [saldoNum, setSaldoNum] = useState<number | null>(null);
  const [servicos, setServicos] = useState<ServicoForn[] | null>(null);
  const [novoPersonalizado, setNovoPersonalizado] = useState(false);
  // Busca por código (IN...), número do pedido (#), ID no fornecedor ou WhatsApp: procura em TODOS os pedidos, não só nos carregados
  const [buscaApr, setBuscaApr] = useState('');
  const [achados, setAchados] = useState<PedidoForn[] | null>(null);
  const [buscando, setBuscando] = useState(false);
  useEffect(() => {
    const q = buscaApr.trim().replace(/^#/, '');
    if (q.length < 2) { setAchados(null); return; }
    let vivo = true;
    const t = setTimeout(async () => {
      setBuscando(true);
      try {
        const r = await chamar<ResultadoBusca>(senha, { acao: 'busca', q }, CENTRAL_URL);
        const ids = new Set((r.pedidos ?? []).map((x) => x.id));
        const tels = [...new Set((r.pedidos ?? []).map((x) => x.tel).filter(Boolean))].slice(0, 5);
        const listas = await Promise.all(tels.map((tel) => chamar<ListaForn>(senha, { acao: 'lista', tel }, FORNECEDOR_URL).catch(() => null)));
        const todos = new Map<number, PedidoForn>();
        for (const p of [...(dados?.pedidos ?? []), ...listas.flatMap((l) => l?.pedidos ?? [])]) todos.set(p.id, p);
        if (vivo) setAchados([...todos.values()].filter((p) => ids.has(p.id)).sort((a, b) => b.id - a.id));
      } catch (e) {
        if (vivo) setErro((e as Error).message);
      } finally {
        if (vivo) setBuscando(false);
      }
    }, 400);
    return () => { vivo = false; clearTimeout(t); };
  }, [buscaApr, senha]); // eslint-disable-line react-hooks/exhaustive-deps

  const carregar = useCallback(async () => {
    try {
      const r = await chamar<ListaForn>(senha, { acao: 'lista' }, FORNECEDOR_URL);
      // A contagem do servidor para em 1.000 pedidos; os em aberto vêm todos na lista, então conta por ela
      for (const st of ['aguardando', 'erro', 'parcial', 'enviando']) r.contagem[st] = r.pedidos.filter((p) => p.status === st).length;
      setDados(r);
      setErro('');
      onContagem((r.contagem.aguardando ?? 0) - r.pedidos.filter(soFaltaLink).length);
      setNTravados(r.pedidos.filter(soFaltaLink).length);
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e); else setErro(err.message);
    }
  }, [senha, onErro, onContagem]);
  useEffect(() => { carregar(); }, [carregar]);
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) carregar(); }, 30_000);
    return () => clearInterval(t);
  }, [carregar]);

  async function verSaldo() {
    setSaldo('Consultando…');
    try {
      const r = await chamar<{ saldo: string | null; moeda: string | null }>(senha, { acao: 'saldo' }, FORNECEDOR_URL);
      const n = Number(r.saldo);
      setSaldoNum(Number.isFinite(n) ? n : null);
      setSaldo(Number.isFinite(n) ? `${r.moeda === 'BRL' ? 'R$' : (r.moeda ?? '')} ${n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : String(r.saldo ?? '?'));
    } catch (e) {
      setSaldo((e as Error).message);
    }
  }
  async function carregarServicos() {
    try {
      const r = await chamar<{ servicos: ServicoForn[] }>(senha, { acao: 'servicos' }, FORNECEDOR_URL);
      setServicos(r.servicos);
      return r.servicos;
    } catch (e) {
      setErro((e as Error).message);
      return null;
    }
  }
  useEffect(() => { if (dados?.configurado && !servicos) carregarServicos(); }, [dados?.configurado]); // eslint-disable-line react-hooks/exhaustive-deps
  // Saldo no fornecedor: lê ao abrir e a cada 5 minutos para avisar quando não cobrir os pedidos pendentes
  useEffect(() => {
    if (!dados?.configurado) return;
    verSaldo();
    const t = setInterval(() => { if (!document.hidden) verSaldo(); }, 300_000);
    return () => clearInterval(t);
  }, [dados?.configurado]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!dados) return <div className="wa-prompt"><div className="adm">{erro ? <div className="wa-prompt-msg erro">{erro}</div> : <div className="wa-carregando">Carregando…</div>}</div></div>;

  const c = dados.contagem;
  const nSoLink = dados.pedidos.filter(soFaltaLink).length;
  const nAprovar = (c.aguardando ?? 0) + (c.erro ?? 0) + (c.parcial ?? 0) - nSoLink;
  const nEnviados = (c.enviado ?? 0) + (c.enviando ?? 0);
  const lista = dados.pedidos.filter((p) =>
    filtro === 'todos' ? true
      : filtro === 'aprovar' ? ['aguardando', 'erro', 'parcial'].includes(p.status) && !soFaltaLink(p)
      : filtro === 'enviados' ? ['enviado', 'enviando'].includes(p.status)
      : p.status === filtro);
  const nomeServico = new Map((servicos ?? []).map((s) => [s.id, s]));
  const faltaServico = dados.pacote_itens.some((i) => !i.servico);
  // Custo estimado dos itens que ainda não foram enviados (preço do fornecedor é por mil)
  let custoPendente = 0;
  let semPreco = 0;
  for (const p of dados.pedidos) {
    if (!['aguardando', 'erro', 'parcial'].includes(p.status)) continue;
    for (const i of p.itens ?? []) {
      if (i.pedido_id) continue;
      const s = i.servico ? nomeServico.get(i.servico) : undefined;
      const preco = Number(s?.preco);
      if (!s || !Number.isFinite(preco)) { semPreco++; continue; }
      custoPendente += (preco * Number(i.quantidade)) / 1000;
    }
  }
  const saldoBaixo = saldoNum !== null && custoPendente > 0 && saldoNum < custoPendente;

  return (
    <div className="wa-prompt">
      <div className="adm">
        <div className="adm-topo">
          <div>
            <h2>Aprovar pedidos</h2>
            <p>{autoLigado
              ? 'Pagamentos que a IA percebeu no WhatsApp e pedidos pagos na loja. Os que passam nas regras de aprovação automática vão sozinhos; o resto espera aqui.'
              : 'Pagamentos que a IA percebeu no WhatsApp e pedidos pagos na loja. Nada vai para o fornecedor sem alguém aprovar aqui.'}</p>
          </div>
          <div className="apr-topo-acoes">
            {papel !== 'espectador' && <button className="wa-botao-pri" onClick={() => setNovoPersonalizado(true)}>+ Pedido personalizado</button>}
            {dados.configurado && <button className="wa-botao-sec apr-saldo" onClick={verSaldo}>{saldo ? `Saldo: ${saldo}` : 'Ver saldo no fornecedor'}</button>}
          </div>
        </div>
        {novoPersonalizado && (
          <NovoPedidoPersonalizado senha={senha} onFechar={() => setNovoPersonalizado(false)}
            onCriado={() => { setNovoPersonalizado(false); setParte('pedidos'); setFiltro('aprovar'); carregar(); }} />
        )}

        {saldoBaixo && (
          <div className="apr-saldo-alerta" role="alert">
            <b>Saldo baixo no fornecedor.</b> Os pedidos esperando aprovação custam cerca de {reaisForn(custoPendente)} e o saldo é {reaisForn(saldoNum)}.
            Recarregue antes de aprovar, senão o envio falha.{semPreco ? ` (${semPreco} ${semPreco === 1 ? 'item ficou' : 'itens ficaram'} fora da conta por falta do número do serviço.)` : ''}
          </div>
        )}
        {!dados.configurado && (
          <div className="apr-aviso">
            <b>Falta conectar o fornecedor.</b> {papel === 'dono' ? 'Cole a chave da API do fornecedor em Conexão.' : 'Peça ao Admin para cadastrar a chave da API do fornecedor.'}
          </div>
        )}
        {dados.configurado && faltaServico && (
          <div className="apr-aviso">
            <b>Falta dizer qual serviço do fornecedor usar</b> em alguns itens dos pacotes. Preencha em Serviços do fornecedor.
          </div>
        )}

        <div className="mel-filtros">
          <button className={`wa-chip ${parte === 'pedidos' ? 'ativo' : ''}`} onClick={() => setParte('pedidos')}>Pedidos</button>
          <button className={`wa-chip ${parte === 'reposicoes' ? 'ativo' : ''}`} onClick={() => setParte('reposicoes')}>Reposições{nReposicoes > 0 && <b className="repo-qtd">{nReposicoes}</b>}</button>
          <button className={`wa-chip ${parte === 'travados' ? 'ativo' : ''}`} onClick={() => setParte('travados')}>Esperando link{nTravados > 0 && <b className="repo-qtd">{nTravados}</b>}</button>
          <button className={`wa-chip ${parte === 'automatico' ? 'ativo' : ''}`} onClick={() => setParte('automatico')}>
            Aprovação automática{autoLigado !== null && <span className={`auto-ponto ${autoLigado ? 'on' : ''}`}>{autoLigado ? 'ligada' : 'desligada'}</span>}
          </button>
          <button className={`wa-chip ${parte === 'servicos' ? 'ativo' : ''}`} onClick={() => setParte('servicos')}>Serviços do fornecedor</button>
          {papel === 'dono' && <button className={`wa-chip ${parte === 'conexao' ? 'ativo' : ''}`} onClick={() => setParte('conexao')}>Conexão</button>}
        </div>

        {erro && <div className="wa-prompt-msg erro">{erro}</div>}

        {parte === 'pedidos' && (
          <>
            <div className="mel-filtros">
              <button className={`wa-chip ${filtro === 'aprovar' ? 'ativo' : ''}`} onClick={() => setFiltro('aprovar')}>Para aprovar <b>{nAprovar}</b></button>
              <button className={`wa-chip ${filtro === 'enviados' ? 'ativo' : ''}`} onClick={() => setFiltro('enviados')}>Enviados <b>{nEnviados}</b></button>
              <button className={`wa-chip ${filtro === 'concluido' ? 'ativo' : ''}`} onClick={() => setFiltro('concluido')}>Concluídos <b>{c.concluido ?? 0}</b></button>
              <button className={`wa-chip ${filtro === 'recusado' ? 'ativo' : ''}`} onClick={() => setFiltro('recusado')}>Recusados <b>{c.recusado ?? 0}</b></button>
              <button className={`wa-chip ${filtro === 'todos' ? 'ativo' : ''}`} onClick={() => setFiltro('todos')}>Todos</button>
            </div>
            <div className="loja-busca">
              <input value={buscaApr} onChange={(e) => setBuscaApr(e.target.value)} placeholder="Buscar pelo código (IN...), nº do pedido, ID no fornecedor ou WhatsApp" aria-label="Buscar pedido" />
              {buscaApr && <button className="wa-link" onClick={() => setBuscaApr('')}>Limpar</button>}
            </div>
            {achados !== null && buscando && !achados.length ? (
              <div className="wa-carregando">Buscando…</div>
            ) : achados !== null && !achados.length ? (
              <div className="mel-vazio">{buscando ? 'Buscando…' : 'Nenhum pedido com esse código, número, ID no fornecedor ou WhatsApp.'}</div>
            ) : !(achados ?? lista).length ? (
              <div className="mel-vazio">{filtro === 'aprovar' ? 'Nenhum pedido esperando aprovação.' : 'Nenhum pedido aqui.'}</div>
            ) : (
              <ul className="mel-lista">
                {(achados ?? lista).map((p) => (
                  <CartaoPedidoForn key={`${p.id}-${p.status}`} p={p} senha={senha} onErro={onErro} nomeServico={nomeServico}
                    onAbrirConversa={onAbrirConversa} onMudou={carregar} configurado={dados.configurado} />
                ))}
              </ul>
            )}
          </>
        )}

        {parte === 'reposicoes' && <Reposicoes senha={senha} onErro={onErro} onAbrirConversa={onAbrirConversa} onContagem={setNReposicoes} />}
        {parte === 'travados' && <PedidosTravados senha={senha} onErro={onErro} onAbrirConversa={onAbrirConversa} onContagem={setNTravados} />}
        {parte === 'automatico' && <RegrasAutoForn senha={senha} onErro={onErro} onMudou={setAutoLigado} />}

        {parte === 'servicos' && (
          <ServicosForn dados={dados} senha={senha} onErro={onErro} servicos={servicos} onBuscar={carregarServicos} onSalvo={carregar} />
        )}

        {parte === 'conexao' && papel === 'dono' && (
          <ConexaoForn dados={dados} senha={senha} onErro={onErro} onSalvo={async () => { await carregar(); setServicos(null); }} />
        )}
      </div>
    </div>
  );
}

/* ===== Pedidos do lead dentro do chat (evita pedido duplicado) ===== */
function PedidosDoLead({ senha, tel, linkInicial, onFechar, onErro, onAviso }: {
  senha: string; tel: string; linkInicial: string; onFechar: () => void; onErro: (e: unknown) => void; onAviso: (t: string) => void;
}) {
  const [dados, setDados] = useState<ListaForn | null>(null);
  const [servicos, setServicos] = useState<ServicoForn[]>([]);
  const [msg, setMsg] = useState('');
  const [criando, setCriando] = useState(false);
  const [verTodos, setVerTodos] = useState(false);
  const [doSite, setDoSite] = useState<PedidoCliente[]>([]);

  async function carregar() {
    chamar<{ pedidos: PedidoCliente[] }>(senha, { acao: 'pedidos_cliente', tel }, LOJA_URL)
      .then((r) => setDoSite((r.pedidos ?? []).filter((p) => p.origem === 'site'))).catch(() => setDoSite([]));
    try {
      setDados(await chamar<ListaForn>(senha, { acao: 'lista', tel }, FORNECEDOR_URL));
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e); else setMsg(err.message);
    }
  }
  useEffect(() => {
    carregar();
    (async () => {
      try { setServicos((await chamar<{ servicos: ServicoForn[] }>(senha, { acao: 'servicos' }, FORNECEDOR_URL)).servicos); } catch { /* só o nome do serviço não aparece */ }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tel]);

  const nomeServico = new Map(servicos.map((s) => [s.id, s]));
  const pedidos = dados?.pedidos ?? [];
  const abertos = pedidos.filter((p) => ['aguardando', 'erro', 'parcial', 'enviando'].includes(p.status));
  const outros = pedidos.filter((p) => !abertos.includes(p));

  if (criando) {
    return (
      <NovoPedidoPersonalizado senha={senha} telInicial={tel} linkInicial={linkInicial} enviarDireto
        onFechar={() => setCriando(false)}
        onCriado={(r) => {
          setCriando(false);
          carregar();
          onAviso(r.status === 'enviado' ? 'Pedido criado e enviado ao fornecedor.'
            : r.status === 'parcial' ? `Pedido criado, mas só parte foi enviada: ${r.erro ?? ''}`.trim()
            : `Pedido criado, mas o fornecedor recusou: ${r.erro ?? 'erro desconhecido'}. Ele ficou em Aprovar para tentar de novo.`);
        }} />
    );
  }

  return (
    <div className="wa-modal-fundo" onClick={onFechar}>
      <div className="wa-modal ped-modal ped-lead" onClick={(e) => e.stopPropagation()}>
        <div className="wa-modal-topo">
          <b>Pedidos deste cliente</b>
          <button className="wa-modal-x" onClick={onFechar} aria-label="Fechar">✕</button>
        </div>
        <div className="wa-modal-corpo">
          {msg && <div className="wa-prompt-msg erro">{msg}</div>}
          {!dados && !msg && <div className="wa-carregando">Carregando…</div>}
          {dados && (
            <>
              {doSite.length > 0 && (
                <div className="ped-site">
                  <b>Pedidos no site</b>
                  <ul>
                    {doSite.map((p) => (
                      <li key={p.codigo}>
                        <span className="wa-origem site">Site</span>
                        <span><b>{p.codigo}</b> · {p.descricao} · {p.valor !== null ? `R$ ${p.valor.toFixed(2).replace('.', ',')}` : ''}</span>
                        <em>{STATUS_PED_CLIENTE[p.status] ?? p.status}</em>
                      </li>
                    ))}
                  </ul>
                  <small className="est-dica">Pedidos pagos no site também aparecem abaixo, marcados como Loja do site, quando entram para envio ao fornecedor.</small>
                </div>
              )}
              {abertos.length > 0 ? (
                <>
                  <small className="est-dica">Já existe pedido esperando aprovação para este número. Confira antes de criar outro, para não duplicar. Dá para editar e aprovar aqui mesmo.</small>
                  <ul className="mel-lista">
                    {abertos.map((p) => (
                      <CartaoPedidoForn key={`${p.id}-${p.status}`} p={p} senha={senha} onErro={onErro} nomeServico={nomeServico}
                        onAbrirConversa={() => onFechar()} onMudou={carregar} configurado={dados.configurado} />
                    ))}
                  </ul>
                </>
              ) : (
                <div className="ped-vazio">Nenhum pedido esperando aprovação para este número.</div>
              )}
              {outros.length > 0 && (
                <div className="ped-outros">
                  <button className="wa-link" onClick={() => setVerTodos(!verTodos)}>
                    {verTodos ? 'Esconder pedidos anteriores' : `Ver pedidos anteriores (${outros.length})`}
                  </button>
                  {verTodos && (
                    <ul className="mel-lista">
                      {outros.map((p) => (
                        <CartaoPedidoForn key={`${p.id}-${p.status}`} p={p} senha={senha} onErro={onErro} nomeServico={nomeServico}
                          onAbrirConversa={() => onFechar()} onMudou={carregar} configurado={dados.configurado} />
                      ))}
                    </ul>
                  )}
                </div>
              )}
              <div className="wa-prompt-acoes">
                <button className="wa-botao-sec" onClick={onFechar}>Fechar</button>
                <button className="wa-botao-pri" onClick={() => setCriando(true)}>+ Criar pedido personalizado</button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function CartaoPedidoForn({ p, senha, onErro, nomeServico, onAbrirConversa, onMudou, configurado }: {
  p: PedidoForn; senha: string; onErro: (e: unknown) => void; nomeServico: Map<string, ServicoForn>;
  onAbrirConversa: (tel: string) => void; onMudou: () => void; configurado: boolean;
}) {
  const editavel = ['aguardando', 'erro', 'parcial'].includes(p.status);
  const [link, setLink] = useState(p.link ?? '');
  const [valor, setValor] = useState(p.valor == null ? '' : String(p.valor).replace('.', ','));
  const [itens, setItens] = useState<ItemForn[]>(p.itens ?? []);
  const [confirmar, setConfirmar] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const st = STATUS_FORN[p.status] ?? { nome: p.status, cor: '#8a7fa6' };
  const mudou = link !== (p.link ?? '') || valor !== (p.valor == null ? '' : String(p.valor).replace('.', ','))
    || JSON.stringify(itens.map((i) => [i.nome, i.servico ?? '', i.quantidade])) !== JSON.stringify((p.itens ?? []).map((i) => [i.nome, i.servico ?? '', i.quantidade]));
  const [pacItens, setPacItens] = useState<PacoteItemForn[] | null>(null);
  // Serviço mais usado para o tipo de item (Curtidas, Visualizações...), tirado dos pacotes
  async function servicoDe(nome: string) {
    let l = pacItens;
    if (!l) {
      try { l = (await chamar<ListaForn>(senha, { acao: 'lista' }, FORNECEDOR_URL)).pacote_itens; setPacItens(l); } catch { l = []; }
    }
    return servicoPadrao(l, nome) || null;
  }
  async function adicionarItem(nome: string, qtd: number) {
    const servico = nome ? await servicoDe(nome) : null;
    setItens((l) => [...l, { nome, quantidade: qtd, servico }]);
  }
  const tirarItem = (n: number) => setItens((l) => l.filter((_, k) => k !== n));
  const comuns = ['Curtidas', 'Visualizações', 'Compartilhamentos', 'Comentários'].filter((c) => !itens.some((i) => i.nome.toLowerCase() === c.toLowerCase()));
  const quemNome = p.nome || (p.tel ? formatarTel(p.tel) : 'Sem contato');
  const linkOk = /^https:\/\/\S+\.\S+/.test(link.trim());
  const pendentes = itens.filter((i) => !i.pedido_id);

  async function salvar(silencioso = false) {
    const r = await chamar<{ pedido: PedidoForn }>(senha, { acao: 'salvar', id: p.id, link, valor, itens }, FORNECEDOR_URL);
    if (!silencioso) setMsg({ tipo: 'ok', texto: 'Alterações salvas.' });
    return r.pedido;
  }
  async function acao(fn: () => Promise<void>) {
    setOcupado(true);
    setMsg(null);
    try { await fn(); } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e); else setMsg({ tipo: 'erro', texto: err.message });
    } finally { setOcupado(false); }
  }
  const aprovar = () => acao(async () => {
    if (mudou) await salvar(true);
    const r = await chamar<{ status: string; erro: string | null; itens: ItemForn[] }>(senha, { acao: 'aprovar', id: p.id }, FORNECEDOR_URL);
    setItens(r.itens);
    setConfirmar(false);
    setMsg(r.status === 'enviado'
      ? { tipo: 'ok', texto: 'Enviado ao fornecedor.' }
      : { tipo: 'erro', texto: r.status === 'parcial' ? `Parte foi enviada. Erro no resto: ${r.erro}` : `Não foi enviado: ${r.erro}` });
    onMudou();
  });
  const recusar = () => acao(async () => {
    await chamar(senha, { acao: 'recusar', id: p.id }, FORNECEDOR_URL);
    onMudou();
  });
  const atualizar = () => acao(async () => {
    const r = await chamar<{ pedido: PedidoForn }>(senha, { acao: 'atualizar', id: p.id }, FORNECEDOR_URL);
    setItens(r.pedido.itens);
    if (r.pedido.status !== p.status) onMudou();
  });
  const mudarItem = (n: number, campo: 'servico' | 'quantidade', v: string) =>
    setItens((l) => l.map((i, k) => (k === n ? { ...i, [campo]: campo === 'quantidade' ? Math.max(0, Math.round(Number(v.replace(/\D/g, '')) || 0)) : v.replace(/\D/g, '') || null } : i)));
  const [conferencia, setConferencia] = useState<AutoResultado | null>(p.auto ?? null);
  const [comprovante, setComprovante] = useState<ComprovanteLido | null>(p.comprovante ?? null);
  const conferir = () => acao(async () => {
    if (mudou) await salvar(true);
    const r = await chamar<AutoResultado>(senha, { acao: 'auto_avaliar', id: p.id, simular: true }, FORNECEDOR_URL);
    setConferencia({ ...r, em: new Date().toISOString(), simulado: true });
    try {
      const l = await chamar<ListaForn>(senha, { acao: 'lista', tel: p.tel ?? '' }, FORNECEDOR_URL);
      const atual = l.pedidos.find((x) => x.id === p.id);
      if (atual?.comprovante) setComprovante(atual.comprovante);
    } catch { /* o resultado das regras já aparece */ }
  });

  return (
    <li className="mel-item apr-pedido" style={{ borderLeftColor: st.cor }}>
      <div className="loja-linha">
        <b className="apr-pacote">{p.pacote ?? 'Pedido'}</b>
        <span className="loja-status" style={{ color: st.cor, borderColor: st.cor }}>{st.nome}</span>
        <span className="loja-valor">{reaisForn(p.valor)}</span>
      </div>
      <div className="loja-dados">
        <span>
          {p.tel ? <button className="apr-nome" onClick={() => onAbrirConversa(p.tel!)} title="Abrir a conversa">{quemNome}</button> : <b>{quemNome}</b>}
          {p.instagram && <> · @{p.instagram}</>}
        </span>
        <span>{ORIGEM_FORN[p.origem] ?? p.origem}{p.loja_codigo ? ` (${p.loja_codigo})` : ''} · {quando(p.criado_em)}</span>
        {p.motivo && p.origem !== 'loja' && <span>Motivo: {p.motivo}</span>}
        {p.aprovado_por && p.status !== 'aguardando' && <span>{p.status === 'recusado' ? 'Recusado' : 'Aprovado'} por {nomeEquipe(p.aprovado_por)}</span>}
      </div>

      {editavel ? (
        <div className="apr-campos">
          <label className="apr-link">
            <span>Link que vai receber</span>
            <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://www.instagram.com/p/..." inputMode="url" />
          </label>
          <label className="apr-valor">
            <span>Valor pago (R$)</span>
            <input value={valor} onChange={(e) => setValor(e.target.value.replace(/[^\d,]/g, ''))} inputMode="decimal" placeholder="0,00" />
          </label>
          {link.trim() && <BotaoAbrirLink url={link} />}
          {!link.trim() && <small className="apr-falta">Falta o link. Peça ao cliente ou cole aqui.</small>}
        </div>
      ) : (
        p.link && <div className="loja-dados apr-link-fixo"><span>Link: <a href={urlAbrivel(p.link) ?? undefined} target="_blank" rel="noopener noreferrer">{p.link}</a></span><BotaoAbrirLink url={p.link} /></div>
      )}

      <div className="apr-itens" role="table" aria-label="Itens do pedido">
        <div className="apr-item apr-item-topo" role="row">
          <span role="columnheader">Item</span><span role="columnheader">Quantidade</span><span role="columnheader">Serviço do fornecedor</span><span role="columnheader">Andamento</span>
        </div>
        {itens.map((i, n) => {
          const s = i.servico ? nomeServico.get(i.servico) : undefined;
          const andamento = i.pedido_id
            ? `${STATUS_ITEM_FORN[String(i.status ?? '').toLowerCase()] ?? i.status ?? 'Enviado'} · nº ${i.pedido_id}${i.restante ? ` · faltam ${i.restante.toLocaleString('pt-BR')}` : ''}`
            : i.erro ? i.erro : editavel ? 'Ainda não enviado' : '';
          return (
            <div key={n} className={`apr-item ${i.erro && !i.pedido_id ? 'com-erro' : ''}`} role="row">
              <span role="cell" className="apr-item-nome">
                {editavel && !i.pedido_id ? (
                  <span className="apr-nome-edit">
                    <input value={i.nome} onChange={(e) => setItens((l) => l.map((x, k) => (k === n ? { ...x, nome: e.target.value } : x)))}
                      onBlur={async (e) => { if (!i.servico && e.target.value.trim()) { const sv = await servicoDe(e.target.value.trim()); if (sv) mudarItem(n, 'servico', sv); } }}
                      aria-label="Nome do item" />
                    {itens.length > 1 && <button className="esq-tirar" onClick={() => tirarItem(n)} aria-label={`Tirar ${i.nome}`} title="Tirar este item">✕</button>}
                  </span>
                ) : i.nome}
              </span>
              <span role="cell">
                {editavel && !i.pedido_id
                  ? <input className="apr-num" value={i.quantidade ? String(i.quantidade) : ''} onChange={(e) => mudarItem(n, 'quantidade', e.target.value)} inputMode="numeric" aria-label={`Quantidade de ${i.nome}`} />
                  : Number(i.quantidade).toLocaleString('pt-BR')}
              </span>
              <span role="cell" className="apr-servico">
                {editavel && !i.pedido_id
                  ? <input className="apr-num" list="forn-servicos" value={i.servico ?? ''} placeholder="nº" onChange={(e) => mudarItem(n, 'servico', e.target.value)} aria-label={`Serviço do fornecedor para ${i.nome}`} />
                  : <b>{i.servico ?? '?'}</b>}
                {s && <small title={`${s.categoria} · ${s.nome}`}>{s.nome}</small>}
                {s && (Number(i.quantidade) < Number(s.min) || (s.max && Number(i.quantidade) > Number(s.max))) && (
                  <small className="apr-falta">Esse serviço aceita de {Number(s.min).toLocaleString('pt-BR')} a {Number(s.max).toLocaleString('pt-BR')}.</small>
                )}
              </span>
              <span role="cell" className="apr-andamento">{andamento}</span>
            </div>
          );
        })}
      </div>

      {editavel && (
        <div className="apr-add-itens">
          <span>Adicionar:</span>
          {comuns.map((c) => <button key={c} className="wa-chip" onClick={() => adicionarItem(c, c === 'Visualizações' ? 1000 : c === 'Comentários' ? 50 : 100)}>+ {c}</button>)}
          <button className="wa-chip" onClick={() => adicionarItem('', 100)}>+ Outro serviço</button>
        </div>
      )}

      <ConferenciaAuto auto={conferencia} comprovante={comprovante} aprovadoAuto={Boolean(p.auto_aprovado)} />

      {msg && <div className={`wa-prompt-msg ${msg.tipo}`}>{msg.texto}</div>}

      <div className="loja-acoes">
        {editavel && !confirmar && (
          <button className="wa-botao-pri" disabled={ocupado || !configurado || !linkOk || itens.some((i) => !i.pedido_id && (!i.servico || !i.quantidade))}
            title={!configurado ? 'Conecte o fornecedor primeiro' : !linkOk ? 'Falta o link' : undefined}
            onClick={() => setConfirmar(true)}>
            {p.status === 'aguardando' ? 'Aprovar e enviar' : 'Tentar enviar de novo'}
          </button>
        )}
        {editavel && confirmar && (
          <>
            <span className="apr-confirma">Enviar {pendentes.length} {pendentes.length === 1 ? 'item' : 'itens'} para o fornecedor agora?</span>
            <button className="wa-botao-pri" disabled={ocupado} onClick={aprovar}>{ocupado ? 'Enviando…' : 'Sim, enviar'}</button>
            <button className="wa-botao-sec" disabled={ocupado} onClick={() => setConfirmar(false)}>Voltar</button>
          </>
        )}
        {editavel && mudou && !confirmar && <button className="wa-botao-sec" disabled={ocupado} onClick={() => acao(async () => { await salvar(); onMudou(); })}>Salvar alterações</button>}
        {(p.status === 'aguardando' || p.status === 'erro') && !confirmar && <button className="wa-link" disabled={ocupado} onClick={recusar}>Recusar</button>}
        {p.status === 'aguardando' && p.origem !== 'manual' && !confirmar && (
          <button className="wa-link" disabled={ocupado} onClick={conferir} title="Mostra o que a aprovação automática acharia deste pedido, sem enviar nada">Conferir regras</button>
        )}
        {['enviado', 'parcial', 'concluido', 'enviando'].includes(p.status) && (
          <button className="wa-botao-sec" disabled={ocupado} onClick={atualizar}>{ocupado ? 'Consultando…' : 'Atualizar andamento'}</button>
        )}
      </div>
    </li>
  );
}

/* ===== Aprovação automática ===== */
const dataBR = (d?: string | null) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d.split('-').reverse().join('/') : '');

function ConferenciaAuto({ auto, comprovante, aprovadoAuto }: { auto: AutoResultado | null; comprovante: ComprovanteLido | null; aprovadoAuto: boolean }) {
  const [aberto, setAberto] = useState(false);
  if (!auto && !comprovante) return null;
  const falhas = (auto?.regras ?? []).filter((r) => !r.ok);
  const titulo = aprovadoAuto || auto?.resultado === 'aprovado' ? 'Aprovado automaticamente'
    : auto?.resultado === 'erro_envio' ? 'Aprovado automaticamente, mas o envio deu erro'
    : auto?.resultado === 'desligado' ? 'Passou em todas as regras (aprovação automática desligada)'
    : auto?.resultado === 'aprovar' ? 'Passaria em todas as regras'
    : falhas.length ? `Ficou para conferir: ${falhas.length} ${falhas.length === 1 ? 'regra não passou' : 'regras não passaram'}` : '';
  const tom = aprovadoAuto || auto?.resultado === 'aprovado' || auto?.resultado === 'desligado' || auto?.resultado === 'aprovar' ? 'ok' : 'atencao';
  const c = comprovante;
  return (
    <div className={`auto-conf ${tom}`}>
      {titulo && (
        <div className="auto-conf-topo">
          <b>{tom === 'ok' ? '✓' : '!'} {titulo}</b>
          {auto?.regras?.length ? <button className="wa-link" onClick={() => setAberto(!aberto)}>{aberto ? 'Esconder regras' : 'Ver todas as regras'}</button> : null}
        </div>
      )}
      {!aberto && falhas.length > 0 && (
        <ul className="auto-regras">{falhas.map((r, k) => <li key={k} className="nao"><b>{r.regra}:</b> {r.detalhe}</li>)}</ul>
      )}
      {aberto && (
        <ul className="auto-regras">{auto?.regras.map((r, k) => <li key={k} className={r.ok ? 'sim' : 'nao'}><span aria-hidden="true">{r.ok ? '✓' : '✕'}</span> <b>{r.regra}:</b> {r.detalhe}</li>)}</ul>
      )}
      {c?.lido && (
        <div className="auto-comp">
          <span>Comprovante lido:</span>
          <b>{c.valor != null ? reaisForn(Number(c.valor)) : 'valor ?'}</b>
          {c.data && <span>{dataBR(c.data)}{c.hora ? ` ${c.hora}` : ''}</span>}
          {c.recebedor_nome && <span>para {c.recebedor_nome}</span>}
          {c.instituicao && <span>· {c.instituicao}</span>}
          {c.url && <a href={c.url} target="_blank" rel="noopener noreferrer">ver arquivo</a>}
        </div>
      )}
      {c && !c.lido && c.erro && !falhas.some((f) => f.detalhe === c.erro) && <div className="auto-comp"><span>Comprovante: {c.erro}</span></div>}
    </div>
  );
}

const NOMES_ITENS_AUTO = ['Curtidas', 'Visualizações', 'Compartilhamentos', 'Comentários', 'Seguidores', 'Salvamentos', 'Reposts'];

function RegrasAutoForn({ senha, onErro, onMudou }: { senha: string; onErro: (e: unknown) => void; onMudou: (ativo: boolean) => void }) {
  const papel = usePapel();
  const so = papel === 'espectador';
  const [r, setR] = useState<RegrasAutoCfg | null>(null);
  const [orig, setOrig] = useState('');
  const [hoje, setHoje] = useState<{ pedidos: number; gasto: number } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  // Números ficam como texto enquanto a pessoa digita
  const [txt, setTxt] = useState<Record<string, string>>({});

  const carregar = useCallback(async () => {
    try {
      const d = await chamar<{ regras: RegrasAutoCfg; hoje: { pedidos: number; gasto: number } }>(senha, { acao: 'auto_ler' }, FORNECEDOR_URL);
      setR(d.regras);
      setOrig(JSON.stringify(d.regras));
      setHoje(d.hoje);
      setTxt({
        custo_max: String(d.regras.custo_max).replace('.', ','), max_dia_cliente: String(d.regras.max_dia_cliente),
        max_dia_total: String(d.regras.max_dia_total).replace('.', ','), link_repetido_horas: String(d.regras.link_repetido_horas),
      });
      onMudou(d.regras.ativo);
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e); else setMsg({ tipo: 'erro', texto: err.message });
    }
  }, [senha, onErro, onMudou]);
  useEffect(() => { carregar(); }, [carregar]);

  if (!r) return msg ? <div className={`wa-prompt-msg ${msg.tipo}`}>{msg.texto}</div> : <div className="wa-carregando">Carregando…</div>;

  const num = (k: string) => Number(String(txt[k] ?? '').replace(',', '.'));
  const atual: RegrasAutoCfg = {
    ...r,
    custo_max: num('custo_max'), max_dia_cliente: Math.round(num('max_dia_cliente')),
    max_dia_total: num('max_dia_total'), link_repetido_horas: Math.round(num('link_repetido_horas')),
  };
  const mudou = JSON.stringify(atual) !== orig;
  const invalido = !Number.isFinite(atual.custo_max) || !Number.isFinite(atual.max_dia_cliente) || !Number.isFinite(atual.max_dia_total) || !Number.isFinite(atual.link_repetido_horas)
    || txt.custo_max === '' || txt.max_dia_cliente === '' || txt.max_dia_total === '';

  async function salvar(novo: RegrasAutoCfg, aviso: string) {
    setSalvando(true);
    setMsg(null);
    try {
      const d = await chamar<{ regras: RegrasAutoCfg }>(senha, { acao: 'auto_salvar', regras: novo }, FORNECEDOR_URL);
      setR(d.regras);
      setOrig(JSON.stringify(d.regras));
      setTxt({
        custo_max: String(d.regras.custo_max).replace('.', ','), max_dia_cliente: String(d.regras.max_dia_cliente),
        max_dia_total: String(d.regras.max_dia_total).replace('.', ','), link_repetido_horas: String(d.regras.link_repetido_horas),
      });
      onMudou(d.regras.ativo);
      setMsg({ tipo: 'ok', texto: aviso });
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e); else setMsg({ tipo: 'erro', texto: err.message });
    } finally {
      setSalvando(false);
    }
  }
  const mudarOferta = (k: number, o: Partial<OfertaAuto>) => setR({ ...r, ofertas: r.ofertas.map((x, j) => (j === k ? { ...x, ...o } : x)) });
  const campoNum = (k: string, rotulo: string, ajuda: string, prefixo?: string) => (
    <label className="est-campo auto-num">
      <span>{rotulo}</span>
      <div className="auto-num-in">
        {prefixo && <i>{prefixo}</i>}
        <input value={txt[k] ?? ''} inputMode="decimal" disabled={so} onChange={(e) => setTxt({ ...txt, [k]: e.target.value.replace(/[^\d,]/g, '') })} />
      </div>
      <small>{ajuda}</small>
    </label>
  );

  return (
    <div className="auto-regras-tela">
      <div className={`auto-chave ${r.ativo ? 'ligada' : ''}`}>
        <div>
          <b>Aprovação automática {r.ativo ? 'ligada' : 'desligada'}</b>
          <p>{r.ativo
            ? 'Pedidos que passam em todas as regras vão direto para o fornecedor. Os outros ficam em Pedidos com o motivo.'
            : 'Desligada, nada é enviado sozinho. Mesmo assim cada pedido novo é conferido e mostra se passaria nas regras, para você testar antes de ligar.'}</p>
          {hoje && <small>Hoje: {hoje.pedidos} {hoje.pedidos === 1 ? 'pedido aprovado' : 'pedidos aprovados'} sozinho{hoje.pedidos === 1 ? '' : 's'}, {reaisForn(hoje.gasto)} no fornecedor.</small>}
        </div>
        {!so && (
          <button className={r.ativo ? 'wa-botao-sec' : 'wa-botao-pri'} disabled={salvando || mudou}
            title={mudou ? 'Salve as alterações primeiro' : undefined}
            onClick={() => salvar({ ...r, ativo: !r.ativo }, r.ativo ? 'Aprovação automática desligada.' : 'Aprovação automática ligada.')}>
            {r.ativo ? 'Desligar' : 'Ligar aprovação automática'}
          </button>
        )}
      </div>

      <div className="adm-bloco">
        <h3>Limites</h3>
        <div className="auto-grade">
          {campoNum('custo_max', 'Custo máximo no fornecedor por pedido', 'Pedido que custa mais que isso fica para aprovar à mão.', 'R$')}
          {campoNum('max_dia_cliente', 'Pedidos automáticos por cliente por dia', 'Passou disso, o próximo pedido do mesmo número fica para aprovar.')}
          {campoNum('max_dia_total', 'Gasto automático máximo por dia', 'Soma de todos os clientes. Protege se aparecer uma falha que ninguém previu.', 'R$')}
          {campoNum('link_repetido_horas', 'Mesmo link: esperar (horas)', 'Se o mesmo post já teve pedido nesse tempo, o novo fica para conferir. 0 desliga.')}
        </div>
      </div>

      <div className="adm-bloco">
        <h3>Quem recebe o Pix</h3>
        <p className="apr-ajuda">O comprovante precisa mostrar um destes dados, senão pode ser Pix feito para outra pessoa.</p>
        <div className="esq-duas">
          <label className="est-campo"><span>Chave Pix ou CNPJ</span><input value={r.recebedor_chave} disabled={so} onChange={(e) => setR({ ...r, recebedor_chave: e.target.value })} /></label>
          <label className="est-campo"><span>Nome de quem recebe</span><input value={r.recebedor_nome} disabled={so} onChange={(e) => setR({ ...r, recebedor_nome: e.target.value })} placeholder="Como aparece no comprovante" /></label>
        </div>
        <label className="auto-check">
          <input type="checkbox" checked={r.aprovar_loja} disabled={so} onChange={(e) => setR({ ...r, aprovar_loja: e.target.checked })} />
          <span>Aprovar também pedidos pagos na loja do site (o pagamento já vem confirmado pelo Mercado Pago)</span>
        </label>
      </div>

      <div className="adm-bloco">
        <h3>Ofertas fora dos pacotes</h3>
        <p className="apr-ajuda">Pedidos que não são Iniciante, Crescimento ou Destaque só são aprovados sozinhos se tiverem exatamente os itens de uma oferta daqui, e o Pix cobrir o preço dela.</p>
        {r.ofertas.map((o, k) => (
          <div key={k} className="auto-oferta">
            <div className="auto-oferta-topo">
              <input value={o.nome} disabled={so} placeholder="Nome da oferta" onChange={(e) => mudarOferta(k, { nome: e.target.value })} aria-label="Nome da oferta" />
              <div className="auto-num-in"><i>R$</i><input value={String(o.preco).replace('.', ',')} inputMode="decimal" disabled={so} aria-label="Preço da oferta"
                onChange={(e) => mudarOferta(k, { preco: Number(e.target.value.replace(/[^\d,]/g, '').replace(',', '.')) || 0 })} /></div>
              {!so && <button className="apr-x" onClick={() => setR({ ...r, ofertas: r.ofertas.filter((_, j) => j !== k) })} aria-label={`Apagar a oferta ${o.nome}`} title="Apagar oferta">✕</button>}
            </div>
            {o.itens.map((i, n) => (
              <div key={n} className="auto-oferta-item">
                <input value={i.quantidade ? String(i.quantidade) : ''} inputMode="numeric" disabled={so} aria-label="Quantidade"
                  onChange={(e) => mudarOferta(k, { itens: o.itens.map((x, j) => (j === n ? { ...x, quantidade: Number(e.target.value.replace(/\D/g, '')) || 0 } : x)) })} />
                <input value={i.nome} list="auto-nomes" disabled={so} aria-label="Item"
                  onChange={(e) => mudarOferta(k, { itens: o.itens.map((x, j) => (j === n ? { ...x, nome: e.target.value } : x)) })} />
                {!so && o.itens.length > 1 && <button className="apr-x" onClick={() => mudarOferta(k, { itens: o.itens.filter((_, j) => j !== n) })} aria-label={`Tirar ${i.nome}`}>✕</button>}
              </div>
            ))}
            {!so && <button className="wa-link" onClick={() => mudarOferta(k, { itens: o.itens.concat([{ nome: 'Curtidas', quantidade: 100 }]) })}>+ Item</button>}
          </div>
        ))}
        {!so && <button className="wa-botao-sec" onClick={() => setR({ ...r, ofertas: r.ofertas.concat([{ nome: '', preco: 0, itens: [{ nome: 'Curtidas', quantidade: 100 }] }]) })}>+ Nova oferta</button>}
        <datalist id="auto-nomes">{NOMES_ITENS_AUTO.map((n) => <option key={n} value={n} />)}</datalist>
      </div>

      <div className="adm-bloco">
        <h3>Regras que sempre valem</h3>
        <ul className="auto-fixas">
          <li><b>Comprovante lido de verdade.</b> A IA abre a imagem ou o PDF e confere: é Pix concluído (agendado não vale), foi para a Inner, o valor cobre o pedido e a data é de hoje ou de ontem.</li>
          <li><b>Comprovante não reaproveitado.</b> O ID da transação não pode ter pago outro pedido. Um Pix só cobre vários pedidos se o valor pago somar todos.</li>
          <li><b>Sem sinais de edição</b> no comprovante (fontes trocadas, números desalinhados).</li>
          <li><b>Itens iguais aos da tabela.</b> Se a IA ou o cliente mexeu nas quantidades do pacote, fica para conferir.</li>
          <li><b>Link certo.</b> Curtidas, visualizações e compartilhamentos só com link de postagem; seguidores só com link de perfil. Link encurtado ou de stories fica para conferir.</li>
          <li><b>Serviço do fornecedor</b> preenchido em todos os itens e quantidade dentro do mínimo e máximo do serviço.</li>
          <li><b>Só pedidos da IA ou da loja.</b> Pedido criado à mão no painel nunca vai sozinho.</li>
        </ul>
      </div>

      {msg && <div className={`wa-prompt-msg ${msg.tipo}`}>{msg.texto}</div>}
      {!so && (
        <div className="wa-prompt-acoes">
          {mudou && <button className="wa-botao-sec" disabled={salvando} onClick={carregar}>Desfazer</button>}
          <button className="wa-botao-pri" disabled={salvando || !mudou || invalido} onClick={() => salvar(atual, 'Regras salvas.')}>{salvando ? 'Salvando…' : 'Salvar regras'}</button>
        </div>
      )}
    </div>
  );
}

function ServicosForn({ dados, senha, onErro, servicos, onBuscar, onSalvo }: {
  dados: ListaForn; senha: string; onErro: (e: unknown) => void; servicos: ServicoForn[] | null;
  onBuscar: () => Promise<ServicoForn[] | null>; onSalvo: () => void;
}) {
  const [itens, setItens] = useState(dados.pacote_itens);
  const [cats, setCats] = useState(dados.categorias);
  const [busca, setBusca] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const porId = new Map((servicos ?? []).map((s) => [s.id, s]));
  const pacotes = dados.pacote_itens.map((i) => i.pacote).concat(dados.pacotes ?? [])
    .filter((nm, j, arr) => arr.indexOf(nm) === j);
  const nomesItens = itens.map((i) => i.nome.trim()).filter((nm, j, arr) => nm && arr.indexOf(nm) === j);
  const [novoId, setNovoId] = useState(-1);
  const mudarItem = (id: number, campo: 'nome' | 'quantidade' | 'servico', v: string | number | null) =>
    setItens((l) => l.map((x) => (x.id === id ? { ...x, [campo]: v } : x)));
  function incluirItem(pac: string) {
    setItens((l) => l.concat([{ id: novoId, pacote: pac, nome: '', quantidade: 100, servico: null, ordem: 999 }]));
    setNovoId((n) => n - 1);
  }
  function tirarDeTodos(nome: string) {
    const ficariaVazio = pacotes.filter((pac) => itens.filter((i) => i.pacote === pac).every((i) => i.nome.trim() === nome) && itens.some((i) => i.pacote === pac));
    if (ficariaVazio.length) {
      setMsg({ tipo: 'erro', texto: `Não dá para tirar ${nome} de todos: ${ficariaVazio.join(', ')} ficaria sem nenhum item.` });
      return;
    }
    setItens((l) => l.filter((i) => i.nome.trim() !== nome));
    setMsg({ tipo: 'ok', texto: `${nome} saiu de todos os pacotes. Clique em Salvar serviços para confirmar.` });
  }

  async function salvar() {
    setSalvando(true);
    setMsg(null);
    try {
      const comItens = pacotes.filter((pac) => itens.some((i) => i.pacote === pac));
      const ordenados = comItens.reduce<PacoteItemForn[]>((t, pac) => t.concat(itens.filter((i) => i.pacote === pac)), []);
      await chamar(senha, { acao: 'itens_salvar', itens: ordenados, pacotes: comItens, categorias: cats }, FORNECEDOR_URL);
      setMsg({ tipo: 'ok', texto: 'Salvo. Os pedidos que esperam aprovação já usam esses serviços.' });
      onSalvo();
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e); else setMsg({ tipo: 'erro', texto: err.message });
    } finally { setSalvando(false); }
  }
  const termo = busca.trim().toLowerCase();
  const achados = termo && servicos
    ? servicos.filter((s) => s.id === termo || `${s.nome} ${s.categoria}`.toLowerCase().includes(termo)).slice(0, 40)
    : [];
  const resumo = (id: string | null) => {
    const s = id ? porId.get(id) : undefined;
    return s ? <small title={s.categoria}>{s.nome} · {s.tipo}</small> : id && servicos ? <small className="apr-falta">Número não encontrado no fornecedor</small> : null;
  };

  return (
    <>
      <div className="adm-bloco">
        <h3>Procurar serviço no fornecedor</h3>
        {!dados.configurado ? (
          <p className="apr-ajuda">Conecte o fornecedor para ver a lista de serviços.</p>
        ) : !servicos ? (
          <button className="wa-botao-sec" onClick={() => onBuscar()}>Carregar lista de serviços</button>
        ) : (
          <>
            <input className="apr-busca" placeholder="Ex.: curtidas brasileiras, reels, comentários" value={busca} onChange={(e) => setBusca(e.target.value)} />
            <p className="apr-ajuda">{servicos.length} serviços no fornecedor. Os campos de número também sugerem enquanto você digita.</p>
            {achados.length > 0 && (
              <ul className="apr-achados">
                {achados.map((s) => (
                  <li key={s.id}>
                    <b>{s.id}</b>
                    <span>{s.nome}<small>{s.categoria} · {s.tipo} · mín. {s.min} · máx. {s.max} · {s.preco} por mil</small></span>
                    <button className="wa-link" onClick={() => { try { navigator.clipboard.writeText(s.id); } catch { /* ignora */ } }}>Copiar nº</button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
      <div className="adm-bloco">
        <h3>Itens dos pacotes do WhatsApp</h3>
        <p className="apr-ajuda">Cada pacote vira um pedido por item no fornecedor. Aqui você muda quantidade e serviço, tira um item (✕) ou inclui outro. Nada muda até clicar em Salvar serviços.</p>
        {nomesItens.length > 0 && (
          <div className="apr-tirar-todos">
            <span>Tirar de todos os pacotes:</span>
            {nomesItens.map((nm) => (
              <button key={nm} className="wa-chip" onClick={() => tirarDeTodos(nm)} title={`Remove ${nm} de todos os pacotes`}>✕ {nm}</button>
            ))}
          </div>
        )}
        {pacotes.map((pac) => {
          const doPac = itens.filter((i) => i.pacote === pac);
          return (
            <div key={pac} className="apr-grupo">
              <div className="apr-grupo-topo">
                <b>{pac}</b>
                <button className="wa-link" onClick={() => incluirItem(pac)}>+ Incluir item</button>
              </div>
              {!doPac.length && <small className="apr-falta">Sem itens. Inclua pelo menos um para salvar este pacote.</small>}
              {doPac.map((i) => (
                <div key={i.id} className="apr-linha-serv apr-linha-edit">
                  <input className="apr-nome" value={i.nome} placeholder="Ex.: Curtidas" list="forn-nomes-itens" aria-label={`Nome do item no ${pac}`}
                    onChange={(e) => mudarItem(i.id, 'nome', e.target.value.slice(0, 40))} />
                  <input className="apr-num" inputMode="numeric" value={String(i.quantidade)} aria-label={`Quantidade de ${i.nome} no ${pac}`}
                    onChange={(e) => mudarItem(i.id, 'quantidade', Number(e.target.value.replace(/\D/g, '')) || 0)} />
                  <input className="apr-num" list="forn-servicos" placeholder="nº do serviço" value={i.servico ?? ''} aria-label={`Serviço do fornecedor para ${i.nome} no ${pac}`}
                    onChange={(e) => mudarItem(i.id, 'servico', e.target.value.replace(/\D/g, '') || null)} />
                  <button className="apr-x" title={doPac.length === 1 ? 'O pacote precisa de pelo menos um item' : `Tirar ${i.nome || 'item'} do ${pac}`}
                    disabled={doPac.length === 1} onClick={() => setItens((l) => l.filter((x) => x.id !== i.id))}>✕</button>
                  {resumo(i.servico)}
                </div>
              ))}
            </div>
          );
        })}
        <datalist id="forn-nomes-itens">
          {['Curtidas', 'Visualizações', 'Compartilhamentos', 'Comentários', 'Seguidores', 'Salvamentos', 'Reposts'].map((nm) => <option key={nm} value={nm} />)}
        </datalist>
      </div>

      <div className="adm-bloco">
        <h3>Categorias da loja</h3>
        <p className="apr-ajuda">Pedidos avulsos do site (curtidas, seguidores, visualizações) usam o serviço da categoria. A quantidade vem do pedido.</p>
        {cats.map((c, n) => (
          <div key={`${c.rede}-${c.categoria}`} className="apr-linha-serv">
            <span>{NOME_REDE[c.rede] ?? c.rede}: {c.categoria}</span>
            <input className="apr-num" list="forn-servicos" placeholder="nº do serviço" value={c.servico ?? ''} aria-label={`Serviço do fornecedor para ${c.categoria} no ${c.rede}`}
              onChange={(e) => setCats((l) => l.map((x, k) => (k === n ? { ...x, servico: e.target.value.replace(/\D/g, '') || null } : x)))} />
            {resumo(c.servico)}
          </div>
        ))}
      </div>

      {msg && <div className={`wa-prompt-msg ${msg.tipo}`}>{msg.texto}</div>}
      <div className="wa-prompt-acoes">
        <button className="wa-botao-pri" disabled={salvando} onClick={salvar}>{salvando ? 'Salvando…' : 'Salvar serviços'}</button>
      </div>

      {servicos && (
        <datalist id="forn-servicos">
          {servicos.slice(0, 1500).map((s) => <option key={s.id} value={s.id}>{`${s.nome} (${s.categoria})`}</option>)}
        </datalist>
      )}
    </>
  );
}

function ConexaoForn({ dados, senha, onErro, onSalvo }: { dados: ListaForn; senha: string; onErro: (e: unknown) => void; onSalvo: () => void }) {
  const [url, setUrl] = useState(dados.api_url);
  const [chave, setChave] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  async function salvar() {
    setSalvando(true);
    setMsg(null);
    try {
      await chamar(senha, { acao: 'config_salvar', api_url: url, api_key: chave }, FORNECEDOR_URL);
      let texto = 'Conexão salva.';
      try {
        const s = await chamar<{ saldo: string | null; moeda: string | null }>(senha, { acao: 'saldo' }, FORNECEDOR_URL);
        texto = `Conectado. Saldo no fornecedor: ${s.saldo ?? '?'} ${s.moeda ?? ''}`.trim();
      } catch (e) {
        texto = `Salvo, mas o fornecedor respondeu: ${(e as Error).message}`;
      }
      setChave('');
      setMsg({ tipo: texto.startsWith('Conectado') ? 'ok' : 'erro', texto });
      onSalvo();
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e); else setMsg({ tipo: 'erro', texto: err.message });
    } finally { setSalvando(false); }
  }
  return (
    <div className="adm-bloco">
      <h3>Conexão com o fornecedor (SRSMM)</h3>
      <p className="apr-ajuda">{dados.configurado ? 'A chave já está cadastrada. Para trocar, cole a nova abaixo.' : 'Pegue a chave na página da API do fornecedor.'}</p>
      <div className="adm-campos">
        <label><span>Endereço da API</span><input value={url} onChange={(e) => setUrl(e.target.value)} /></label>
        <label><span>Chave da API</span><input value={chave} onChange={(e) => setChave(e.target.value)} placeholder={dados.configurado ? '••••••••  (já cadastrada)' : 'Cole a chave aqui'} autoComplete="off" /></label>
      </div>
      {msg && <div className={`wa-prompt-msg ${msg.tipo}`}>{msg.texto}</div>}
      <div className="wa-prompt-acoes">
        <button className="wa-botao-pri" disabled={salvando || (!chave.trim() && url === dados.api_url)} onClick={salvar}>{salvando ? 'Testando…' : 'Salvar e testar'}</button>
      </div>
    </div>
  );
}

/* ===== Status de entrega (como no WhatsApp) ===== */
function Tiques({ entrega, erro }: { entrega?: string | null; erro?: string | null }) {
  if (!entrega) return null;
  if (entrega === 'failed') {
    return <i className="wa-tique falhou" title={`Não entregue: ${erro ?? 'erro da Meta'}`} aria-label="Não entregue">!</i>;
  }
  const nome = entrega === 'read' ? 'Lida' : entrega === 'delivered' ? 'Entregue' : entrega === 'sent' ? 'Enviada' : 'Enviando';
  const duplo = entrega === 'read' || entrega === 'delivered';
  return (
    <svg className={`wa-tique ${entrega === 'read' ? 'lido' : ''} ${entrega === 'enviando' ? 'enviando' : ''}`} viewBox="0 0 18 11" width="17" height="11" role="img" aria-label={nome}>
      <title>{nome}</title>
      {entrega === 'enviando'
        ? <path d="M9 1.5a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm0 1.2v2.6l1.8 1.1" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
        : <>
            <path d={duplo ? 'M1.2 5.8l2.9 2.9 6.3-6.6' : 'M4.2 5.8l2.9 2.9 6.3-6.6'} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            {duplo && <path d="M8.4 8.2l.5.5 6.3-6.6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />}
          </>}
    </svg>
  );
}

/* ===== Marca da Inner ===== */
function SimboloInner() {
  return (
    <svg viewBox="70 50 1835 1350" aria-hidden="true" className="in-simbolo">
      <defs>
        <linearGradient id="inner-painel-vermelho" x1="0" y1="66" x2="0" y2="1374" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ff4a32" />
          <stop offset="1" stopColor="#c80c12" />
        </linearGradient>
      </defs>
      <g fill="url(#inner-painel-vermelho)">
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

/* ===== Tela de senha ===== */

function TelaSenha({ onEntrar, erro }: { onEntrar: (s: string) => void; erro: string }) {
  const [s, setS] = useState('');
  return (
    <div className="wa-login">
      <div className="wa-login-faixa" />
      <form
        className="wa-login-cartao"
        onSubmit={(e) => {
          e.preventDefault();
          if (s.trim()) onEntrar(s.trim());
        }}
      >
        <div className="wa-login-logo"><SimboloInner /></div>
        <h1>Painel Inner</h1>
        <p>Conversas ao vivo, pipeline de vendas e o prompt do agente de IA.</p>
        <input type="password" placeholder="Senha do painel" value={s} onChange={(e) => setS(e.target.value)} autoFocus />
        {erro && <div className="wa-login-erro">{erro}</div>}
        <button type="submit">Entrar</button>
      </form>
    </div>
  );
}

/* ===== Seletor de etapa (pílulas) ===== */

function SeletorEtapa({ atual, onMudar }: { atual: EtapaId; onMudar: (e: EtapaId) => void }) {
  return (
    <div className="wa-etapas" role="radiogroup" aria-label="Etapa do pipeline">
      {ETAPAS.map((e) => (
        <button
          key={e.id}
          role="radio"
          aria-checked={atual === e.id}
          className={`wa-etapa-pilula ${atual === e.id ? 'ativa' : ''}`}
          style={atual === e.id ? { background: e.cor, borderColor: e.cor } : { borderColor: e.cor, color: e.cor }}
          onClick={() => atual !== e.id && onMudar(e.id)}
        >
          {e.nome}
        </button>
      ))}
    </div>
  );
}

/* ===== Aba do prompt ===== */

function AbaPrompt({ senha, onErro }: { senha: string; onErro: (e: unknown) => void }) {
  const [original, setOriginal] = useState<ConfigPrompt | null>(null);
  const [form, setForm] = useState<ConfigPrompt | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);

  const carregar = useCallback(async () => {
    try {
      const r = await chamar<ConfigPrompt>(senha, { acao: 'prompt_ler' });
      setOriginal(r);
      setForm(r);
    } catch (e) {
      onErro(e);
    }
  }, [senha, onErro]);

  useEffect(() => { carregar(); }, [carregar]);

  const alterado = !!form && !!original && JSON.stringify(form) !== JSON.stringify(original);

  async function salvar() {
    if (!form) return;
    setSalvando(true);
    setMsg(null);
    try {
      await chamar(senha, { acao: 'prompt_salvar', ...form });
      setOriginal(form);
      setMsg({ tipo: 'ok', texto: 'Salvo. Vale a partir da próxima mensagem que chegar.' });
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e);
      else setMsg({ tipo: 'erro', texto: err.message });
    } finally {
      setSalvando(false);
    }
  }

  async function desfazer() {
    if (!confirmarSimples('Voltar para a versão do prompt salva antes da última alteração?')) return;
    try {
      const r = await chamar<{ regras: string }>(senha, { acao: 'prompt_desfazer' });
      setForm((f) => (f ? { ...f, regras: r.regras } : f));
      setOriginal((o) => (o ? { ...o, regras: r.regras } : o));
      setMsg({ tipo: 'ok', texto: 'Versão anterior restaurada.' });
    } catch (e) {
      setMsg({ tipo: 'erro', texto: (e as Error).message });
    }
  }

  if (!form) return <div className="wa-prompt"><div className="wa-carregando">Carregando…</div></div>;

  return (
    <div className="wa-prompt">
      <div className="wa-prompt-cartao">
        <div className="wa-prompt-topo">
          <div>
            <h2>Prompt do agente de IA</h2>
            <p>É o que a IA segue em toda conversa: quem ela é, como fala, o que vende e as regras.</p>
          </div>
          {alterado && <span className="wa-selo-alterado">Não salvo</span>}
        </div>

        <div className="wa-prompt-campos">
          <label>
            <span>Nome do negócio</span>
            <input value={form.nome_negocio} onChange={(e) => setForm({ ...form, nome_negocio: e.target.value })} placeholder="Ex.: Status Engajamento" />
          </label>
          <label>
            <span>Etiqueta no topo das mensagens</span>
            <input value={form.tag_mensagem} onChange={(e) => setForm({ ...form, tag_mensagem: e.target.value })} placeholder="*Assistente*" />
          </label>
        </div>

        <label className="wa-interruptor">
          <input type="checkbox" checked={form.agenda_ativa} onChange={(e) => setForm({ ...form, agenda_ativa: e.target.checked })} />
          <span className="wa-interruptor-trilho"><span /></span>
          <span className="wa-interruptor-texto">
            <strong>Agendamento de horários</strong>
            <small>{form.agenda_ativa ? 'Ligado: a IA consulta a agenda e marca horários.' : 'Desligado: a IA só conversa e vende, sem agenda.'}</small>
          </span>
        </label>

        <label className="wa-prompt-texto">
          <span>Instruções</span>
          <textarea value={form.regras} onChange={(e) => setForm({ ...form, regras: e.target.value })} spellCheck={false} />
          <small>{form.regras.length.toLocaleString('pt-BR')} caracteres</small>
        </label>

        {msg && <div className={`wa-prompt-msg ${msg.tipo}`}>{msg.texto}</div>}

        <div className="wa-prompt-acoes">
          <button className="wa-botao-sec" onClick={desfazer}>Desfazer última alteração</button>
          <button className="wa-botao-sec" onClick={() => setForm(original)} disabled={!alterado}>Descartar</button>
          <button className="wa-botao-pri" onClick={salvar} disabled={!alterado || salvando}>{salvando ? 'Salvando…' : 'Salvar'}</button>
        </div>
      </div>
    </div>
  );
}

/* ===== Estratégias por número e ROI ===== */

const ESTRATEGIAS_URL = API.replace(/\/painel\/?$/, '/estrategias');

type ItemPacoteM = { id?: number; nome: string; quantidade: number; servico: string | null; preco_mil?: number | null; servico_nome?: string | null; custo?: number | null };
type PacoteMargem = { nome: string; preco: number; ativo: boolean; ordem: number; itens: ItemPacoteM[]; custo: number | null; itens_sem_custo: number };
type NumeroEstr = {
  phone_number_id: string; rotulo: string | null; display_phone_number: string | null; ativo?: boolean;
  estrategia: string | null; prompt_regras: string | null; followup_ativo: boolean | null; followup_prompt?: string | null; pacotes: string[] | null;
};
type DadosEstr = { numeros: NumeroEstr[]; prompt_geral: string; followup_geral: boolean; followup_prompt_geral?: string | null; pacotes: PacoteMargem[]; custos_atualizados_em: string | null };
type LinhaRoi = {
  numero_id: string; rotulo: string; telefone: string | null; estrategia: string | null;
  leads: number; de_anuncio: number; vendas: number; receita: number; custo_servicos: number; itens_sem_custo: number;
  gasto_trafego: number; lucro_bruto: number; lucro_liquido: number;
  por_pacote: { pacote: string; vendas: number; receita: number; lucro: number }[];
};
type GastoTrafego = { id: number; numero_id: string | null; inicio: string; fim: string; valor: number; descricao: string | null };
type DadosRoi = { inicio: string; fim: string; numeros: LinhaRoi[]; gastos: GastoTrafego[]; pacotes: PacoteMargem[] };

const lucroPacote = (p: PacoteMargem) => (p.custo == null ? null : Number(p.preco) - Number(p.custo));
// Retorno de cada número (fica no Financeiro): tráfego, custo dos serviços, lucro e ROI
function RetornoNumeros({ dados, podeEditar, onSincronizar, sincronizando }: { dados: DadosRoi; podeEditar: boolean; onSincronizar: () => void; sincronizando: boolean }) {
  const numerosReais = dados.numeros.filter((n) => n.numero_id !== '');
  const semNumero = dados.numeros.find((n) => n.numero_id === '');
  const roi = (n: LinhaRoi) => (n.gasto_trafego > 0 ? n.lucro_liquido / n.gasto_trafego : null);
  const comGasto = numerosReais.filter((n) => n.gasto_trafego > 0);
  const lista = comGasto.length ? comGasto : numerosReais.filter((n) => n.vendas > 0);
  const melhor = lista.length < 2 ? null : lista.slice().sort((a, b) => (comGasto.length ? (roi(b) ?? 0) - (roi(a) ?? 0) : b.lucro_liquido - a.lucro_liquido))[0].numero_id;
  return (
    <>
      <section className="adm-bloco">
        <h3>Retorno por número · {dataCurta(dados.inicio)} a {dataCurta(dados.fim)}</h3>
        {semNumero && semNumero.gasto_trafego > 0 && (
          <div className="roi-aviso"><b>{din(semNumero.gasto_trafego)} de anúncios sem número.</b> Escolha o número de cada gasto na lista de lançamentos acima para o retorno ficar certo.</div>
        )}
        <div className="roi-cards">
          {numerosReais.map((n) => {
            const r = roi(n);
            return (
              <div key={n.numero_id} className={`adm-card roi-card ${melhor === n.numero_id ? 'melhor' : ''}`}>
                <div className="roi-card-topo">
                  <div><b>{n.rotulo}</b><small>{n.estrategia || n.telefone || ''}</small></div>
                  {melhor === n.numero_id && <i className="roi-selo">Melhor retorno</i>}
                </div>
                <span>ROI</span>
                <strong className={r == null ? '' : r >= 0 ? 'fin-pos' : 'fin-neg'}>{r == null ? 'sem anúncio' : pct(r)}</strong>
                <small>{r == null ? 'lance o gasto com anúncios deste número' : `cada R$ 1 em anúncio voltou ${din(1 + r)}`}</small>
                <div className="roi-mini">
                  <div><span>Lucro líquido</span><b className={n.lucro_liquido >= 0 ? 'fin-pos' : 'fin-neg'}>{din(n.lucro_liquido)}</b></div>
                  <div><span>Anúncios</span><b>{din(n.gasto_trafego)}</b></div>
                  <div><span>Custo por lead</span><b>{n.leads && n.gasto_trafego ? din(n.gasto_trafego / n.leads) : '–'}</b></div>
                  <div><span>Custo por venda</span><b>{n.vendas && n.gasto_trafego ? din(n.gasto_trafego / n.vendas) : '–'}</b></div>
                </div>
              </div>
            );
          })}
        </div>
        <div className="fin-tabela-rolagem">
          <table className="adm-tabela roi-tabela">
            <thead><tr><th></th>{numerosReais.map((n) => <th key={n.numero_id} className={melhor === n.numero_id ? 'melhor' : ''}>{n.rotulo}</th>)}</tr></thead>
            <tbody>
              {([
                ['Anúncios', (n) => din(n.gasto_trafego)],
                ['Faturamento', (n) => din(n.receita)],
                ['Custo dos serviços', (n) => `${din(n.custo_servicos)}${n.itens_sem_custo ? ' *' : ''}`],
                ['Lucro dos pacotes', (n) => din(n.lucro_bruto)],
                ['Lucro por venda', (n) => (n.vendas ? din(n.lucro_bruto / n.vendas) : '–')],
                ['Lucro líquido (menos anúncios)', (n) => <b className={n.lucro_liquido >= 0 ? 'fin-pos' : 'fin-neg'}>{din(n.lucro_liquido)}</b>],
                ['ROI', (n) => { const r = roi(n); return <b className={r == null ? '' : r >= 0 ? 'fin-pos' : 'fin-neg'}>{r == null ? '–' : pct(r)}</b>; }],
              ] as [string, (n: LinhaRoi) => React.ReactNode][]).map(([rot, f]) => (
                <tr key={rot}><th>{rot}</th>{numerosReais.map((n) => <td key={n.numero_id} className={melhor === n.numero_id ? 'melhor' : ''}>{f(n)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
        {numerosReais.some((n) => n.itens_sem_custo) && <p className="dsp-nota">* Algum item vendido está sem serviço do fornecedor ligado, então o custo dele ficou de fora.</p>}
        <p className="dsp-nota">Pelos pedidos pagos de cada número (a loja fica de fora). O custo de cada pedido é o valor cobrado pelo fornecedor quando ele já informou; se não, a tabela de preços dele. ROI = lucro líquido ÷ anúncios. Leads, vendas e conversão por número ficam no Comercial.</p>
      </section>

      {numerosReais.some((n) => n.por_pacote.length) && (
        <section className="adm-bloco">
          <h3>Lucro por pacote vendido</h3>
          <div className="fin-tabela-rolagem">
            <table className="adm-tabela">
              <thead><tr><th>Número</th><th>Pacote</th><th>Vendas</th><th>Faturamento</th><th>Lucro</th></tr></thead>
              <tbody>
                {numerosReais.flatMap((n) => n.por_pacote.map((p) => (
                  <tr key={`${n.numero_id}-${p.pacote}`}><td>{n.rotulo}</td><td>{p.pacote}</td><td>{numero(p.vendas)}</td><td>{din(Number(p.receita))}</td><td className={p.lucro >= 0 ? 'fin-pos' : 'fin-neg'}>{din(Number(p.lucro))}</td></tr>
                )))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="adm-bloco">
        <div className="roi-bloco-topo">
          <h3>Lucro de cada pacote</h3>
          {podeEditar && <button className="wa-botao-sec" onClick={onSincronizar} disabled={sincronizando}>{sincronizando ? 'Buscando…' : 'Atualizar custos do fornecedor'}</button>}
        </div>
        <TabelaPacotesLucro pacotes={dados.pacotes} />
        <p className="dsp-nota">Custos pela tabela do fornecedor (preço por 1.000), atualizada todo dia sozinha. Para mudar preço ou itens, vá em Estratégias, Pacotes.</p>
      </section>
    </>
  );
}

function TabelaPacotesLucro({ pacotes }: { pacotes: PacoteMargem[] }) {
  return (
    <div className="fin-tabela-rolagem">
      <table className="adm-tabela">
        <thead><tr><th>Pacote</th><th>Preço</th><th>Custo dos serviços</th><th>Lucro</th><th>Margem</th></tr></thead>
        <tbody>
          {pacotes.map((p) => {
            const l = lucroPacote(p);
            return (
              <tr key={p.nome} className={p.ativo ? '' : 'roi-inativo'}>
                <td>{p.nome}{!p.ativo && <small> (desativado)</small>}</td>
                <td>{din(Number(p.preco))}</td>
                <td>{p.custo == null ? 'sem serviço ligado' : reais(Number(p.custo))}{p.itens_sem_custo ? ` (${p.itens_sem_custo} sem custo)` : ''}</td>
                <td className={l == null ? '' : l >= 0 ? 'fin-pos' : 'fin-neg'}>{l == null ? '–' : din(l)}</td>
                <td>{l == null || !p.preco ? '–' : pct(l / Number(p.preco))}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function AbaEstrategias({ senha, onErro }: { senha: string; onErro: (e: unknown) => void }) {
  const [parte, setParte] = useState<'numeros' | 'pacotes' | 'prompt' | 'ativos'>('numeros');
  return (
    <>
      <div className="est-abas">
        <button className={`wa-chip ${parte === 'numeros' ? 'ativo' : ''}`} onClick={() => setParte('numeros')}>Por número</button>
        <button className={`wa-chip ${parte === 'pacotes' ? 'ativo' : ''}`} onClick={() => setParte('pacotes')}>Pacotes</button>
        <button className={`wa-chip ${parte === 'prompt' ? 'ativo' : ''}`} onClick={() => setParte('prompt')}>Prompt geral</button>
        <button className={`wa-chip ${parte === 'ativos' ? 'ativo' : ''}`} onClick={() => setParte('ativos')}>Números ativos</button>
      </div>
      {parte === 'prompt' ? <AbaPrompt senha={senha} onErro={onErro} />
        : parte === 'ativos' ? <NumerosAtivos senha={senha} onErro={onErro} />
        : <EstrategiaDados senha={senha} onErro={onErro} parte={parte} />}
    </>
  );
}

/* Relatório dos números: situação na Meta, se está ligado no painel e há quanto tempo está no ar */
const NUMEROS_STATUS_URL = API.replace(/\/painel\/?$/, '/numeros-status');
type NumeroStatus = {
  rotulo: string; telefone: string; phone_number_id: string; waba_id: string; ativo_painel: boolean; adicionado_em: string | null;
  meta_status: string | null; meta_status_desde: string | null; meta_erro: string | null; qualidade: string | null; nome: string | null;
  nome_status: string | null; limite: string | null; pagamento_pendente: boolean; primeira_msg: string | null; ultima_recebida: string | null;
  msgs_24h: number; contatos_24h: number; contatos_total: number;
};
function duracao(de: string | null, ate: string | null) {
  if (!de) return '–';
  const ms = (ate ? new Date(ate).getTime() : Date.now()) - new Date(de).getTime();
  if (ms < 0) return '–';
  const dias = Math.floor(ms / 86400_000);
  const horas = Math.floor((ms % 86400_000) / 3600_000);
  return dias ? `${dias} ${dias === 1 ? 'dia' : 'dias'}${horas ? ` e ${horas} h` : ''}` : `${horas} h`;
}
const dataNum = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '–');
const NOME_LIMITE: Record<string, string> = { TIER_250: '250/dia', TIER_1K: '1 mil/dia', TIER_2K: '2 mil/dia', TIER_10K: '10 mil/dia', TIER_100K: '100 mil/dia', TIER_UNLIMITED: 'sem limite' };
function NumerosAtivos({ senha, onErro }: { senha: string; onErro: (e: unknown) => void }) {
  const [dados, setDados] = useState<{ lista: NumeroStatus[]; em: string } | null>(null);
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(false);
  const carregar = useCallback(async () => {
    setCarregando(true);
    try { setDados(await chamar<{ lista: NumeroStatus[]; em: string }>(senha, {}, NUMEROS_STATUS_URL)); setErro(''); }
    catch (e) { const err = e as Error & { status?: number }; if (err.status === 401) onErro(e); else setErro(err.message); }
    finally { setCarregando(false); }
  }, [senha, onErro]);
  useEffect(() => { carregar(); }, [carregar]);
  const situacao = (n: NumeroStatus) => {
    if (n.meta_erro) return { txt: 'Sem leitura', cor: '#b7791f', det: n.meta_erro };
    if (n.meta_status === 'BANNED') return { txt: 'Caiu', cor: '#c53030', det: n.meta_status_desde ? `desde ${dataNum(n.meta_status_desde)}` : '' };
    if (n.meta_status === 'CONNECTED') return n.ativo_painel ? { txt: 'Ativo', cor: '#2f855a', det: '' } : { txt: 'Conectado, IA desligada', cor: '#b7791f', det: '' };
    return { txt: n.meta_status ?? 'Desconhecido', cor: '#b7791f', det: '' };
  };
  const lista = dados?.lista ?? [];
  const nAtivos = lista.filter((n) => n.meta_status === 'CONNECTED' && n.ativo_painel).length;
  const nCaiu = lista.filter((n) => n.meta_status === 'BANNED').length;
  return (
    <div className="wa-prompt">
      <div className="adm">
        <div className="adm-topo">
          <div>
            <h2>Números ativos</h2>
            <p>Todos os números que já passaram pelo painel, com a situação na Meta agora. Quando um número cai, ele aparece aqui como Caiu, com a data.</p>
          </div>
          <button className="wa-link" disabled={carregando} onClick={carregar}>{carregando ? 'Atualizando…' : 'Atualizar'}</button>
        </div>
        {erro && <div className="wa-prompt-msg erro">{erro}</div>}
        {!dados ? <div className="wa-carregando">Consultando a Meta…</div> : (
          <>
            <div className="adm-grade">
              <div><span>Ativos</span><b>{nAtivos}</b></div>
              <div><span>Caíram</span><b>{nCaiu}</b></div>
              <div><span>Leads hoje (24 h)</span><b>{lista.reduce((t, n) => t + n.contatos_24h, 0)}</b></div>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table className="adm-tabela">
                <thead>
                  <tr><th>Número</th><th>Telefone</th><th>Situação</th><th>Nome no WhatsApp</th><th>No ar desde</th><th>Tempo conectado</th><th>Última mensagem</th><th>Contatos 24 h</th><th>Contatos total</th><th>Limite</th></tr>
                </thead>
                <tbody>
                  {lista.map((n) => {
                    const s = situacao(n);
                    const caiu = n.meta_status === 'BANNED';
                    const inicio = n.primeira_msg ?? n.adicionado_em;
                    return (
                      <tr key={n.phone_number_id} className={caiu ? 'roi-inativo' : ''}>
                        <td><b>{n.rotulo}</b></td>
                        <td>{n.telefone}</td>
                        <td><b style={{ color: s.cor }}>{s.txt}</b>{s.det && <small> {s.det}</small>}{n.pagamento_pendente && !caiu && <small style={{ display: 'block', color: '#b7791f' }}>pagamento pendente na Meta</small>}</td>
                        <td>{n.nome ?? '–'}{n.nome_status && n.nome_status !== 'APPROVED' && <small style={{ display: 'block' }}>{n.nome_status === 'DECLINED' ? 'nome recusado' : 'nome não aprovado'}</small>}</td>
                        <td>{dataNum(inicio)}</td>
                        <td>{duracao(inicio, caiu ? (n.meta_status_desde ?? n.ultima_recebida) : null)}</td>
                        <td>{n.ultima_recebida ? quando(n.ultima_recebida) : '–'}</td>
                        <td>{n.contatos_24h}</td>
                        <td>{n.contatos_total}</td>
                        <td>{n.limite ? NOME_LIMITE[n.limite] ?? n.limite : '–'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="dsp-nota">Consultado na Meta em {quando(dados.em)}. “No ar desde” é a primeira mensagem no painel. A data de queda é registrada quando o painel percebe a mudança; para o Inner 6 e o Inner 7 foi usada a última mensagem recebida.</p>
          </>
        )}
      </div>
    </div>
  );
}

function EstrategiaDados({ senha, onErro, parte }: { senha: string; onErro: (e: unknown) => void; parte: 'numeros' | 'pacotes' }) {
  const [dados, setDados] = useState<DadosEstr | null>(null);
  const [erro, setErro] = useState('');
  const carregar = useCallback(async () => {
    try {
      setDados(await chamar<DadosEstr>(senha, { acao: 'ler' }, ESTRATEGIAS_URL));
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e);
      else setErro(err.message);
    }
  }, [senha, onErro]);
  useEffect(() => { carregar(); }, [carregar]);

  return (
    <div className="wa-prompt">
      <div className="adm">
        <div className="adm-topo">
          <div>
            {parte === 'numeros' ? (
              <>
                <h2>Estratégia de cada número</h2>
                <p>Teste abordagens diferentes: cada número pode ter prompt, pacotes e follow up próprios. O que ficar em branco segue o geral. Compare o resultado na aba ROI.</p>
              </>
            ) : (
              <>
                <h2>Pacotes do WhatsApp</h2>
                <p>Preço, itens enviados ao fornecedor e o lucro de cada pacote. Crie pacotes novos para testar em um número.</p>
              </>
            )}
          </div>
        </div>
        {erro && <div className="wa-prompt-msg erro">{erro}</div>}
        {!dados ? <div className="wa-carregando">Carregando…</div> : parte === 'numeros' ? (
          dados.numeros.map((n) => <CartaoEstrategia key={n.phone_number_id} n={n} dados={dados} senha={senha} onSalvo={setDados} />)
        ) : (
          <EditorPacotes dados={dados} senha={senha} onSalvo={setDados} />
        )}
      </div>
    </div>
  );
}

function CartaoEstrategia({ n, dados, senha, onSalvo }: { n: NumeroEstr; dados: DadosEstr; senha: string; onSalvo: (d: DadosEstr) => void }) {
  const papel = usePapel();
  const inicial = useMemo(() => ({
    estrategia: n.estrategia ?? '',
    promptProprio: !!n.prompt_regras,
    prompt: n.prompt_regras ?? '',
    pacotesProprios: !!n.pacotes?.length,
    pacotes: n.pacotes ?? [],
    followup: n.followup_ativo === null ? 'geral' : n.followup_ativo ? 'sim' : 'nao',
    followupProprio: !!n.followup_prompt,
    followupPrompt: n.followup_prompt ?? '',
  }), [n]);
  const [f, setF] = useState(inicial);
  useEffect(() => setF(inicial), [inicial]);
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const alterado = JSON.stringify(f) !== JSON.stringify(inicial);
  const ativos = dados.pacotes.filter((p) => p.ativo);

  async function salvar() {
    setSalvando(true);
    setMsg(null);
    try {
      const r = await chamar<DadosEstr>(senha, {
        acao: 'numero_salvar', numero_id: n.phone_number_id, estrategia: f.estrategia,
        prompt_regras: f.promptProprio ? f.prompt : null,
        pacotes: f.pacotesProprios ? f.pacotes : null,
        followup_ativo: f.followup === 'geral' ? null : f.followup === 'sim',
        followup_prompt: f.followupProprio ? f.followupPrompt : null,
      }, ESTRATEGIAS_URL);
      onSalvo(r);
      setMsg({ tipo: 'ok', texto: 'Salvo. Vale a partir da próxima mensagem que chegar neste número.' });
    } catch (e) {
      setMsg({ tipo: 'erro', texto: (e as Error).message });
    } finally {
      setSalvando(false);
    }
  }

  return (
    <section className="adm-bloco est-cartao">
      <div className="roi-bloco-topo">
        <div>
          <h3>{n.rotulo ?? n.display_phone_number}</h3>
          <small className="est-tel">{n.display_phone_number}</small>
        </div>
        {alterado && <span className="wa-selo-alterado">Não salvo</span>}
      </div>

      <label className="est-campo">
        <span>Nome da estratégia</span>
        <input value={f.estrategia} maxLength={120} placeholder="Ex.: Teste Iniciante em destaque" onChange={(e) => setF({ ...f, estrategia: e.target.value })} />
      </label>

      <div className="est-campo">
        <span>Prompt</span>
        <div className="mel-filtros">
          <button className={`wa-chip ${!f.promptProprio ? 'ativo' : ''}`} onClick={() => setF({ ...f, promptProprio: false })}>Usar o prompt geral</button>
          <button className={`wa-chip ${f.promptProprio ? 'ativo' : ''}`} onClick={() => setF({ ...f, promptProprio: true, prompt: f.prompt || dados.prompt_geral })}>Prompt próprio</button>
        </div>
        {f.promptProprio && (
          <div className="wa-prompt-texto est-prompt">
            <textarea value={f.prompt} spellCheck={false} onChange={(e) => setF({ ...f, prompt: e.target.value })} />
            <small>{f.prompt.length.toLocaleString('pt-BR')} caracteres · começa como cópia do geral; mude o que quiser testar</small>
          </div>
        )}
      </div>

      <div className="est-campo">
        <span>Pacotes oferecidos</span>
        <div className="mel-filtros">
          <button className={`wa-chip ${!f.pacotesProprios ? 'ativo' : ''}`} onClick={() => setF({ ...f, pacotesProprios: false })}>Os do prompt (todos ativos)</button>
          <button className={`wa-chip ${f.pacotesProprios ? 'ativo' : ''}`} onClick={() => setF({ ...f, pacotesProprios: true, pacotes: f.pacotes.length ? f.pacotes : ativos.map((p) => p.nome) })}>Escolher pacotes</button>
        </div>
        {f.pacotesProprios && (
          <>
            <div className="est-pacotes">
              {dados.pacotes.map((p) => {
                const l = lucroPacote(p);
                const marcado = f.pacotes.includes(p.nome);
                return (
                  <label key={p.nome} className={`est-pacote ${marcado ? 'ativo' : ''}`}>
                    <input type="checkbox" checked={marcado}
                      onChange={() => setF({ ...f, pacotes: marcado ? f.pacotes.filter((x) => x !== p.nome) : [...f.pacotes, p.nome] })} />
                    <b>{p.nome}</b>
                    <span>{din(Number(p.preco))}</span>
                    {l != null && <small>lucro {din(l)}</small>}
                  </label>
                );
              })}
            </div>
            <small className="est-dica">A IA recebe a tabela destes pacotes (nome, preço e itens) como a oficial deste número, valendo sobre o que o prompt disser.</small>
          </>
        )}
      </div>

      <label className="est-campo">
        <span>Follow up</span>
        <select value={f.followup} onChange={(e) => setF({ ...f, followup: e.target.value })}>
          <option value="geral">Seguir o geral ({dados.followup_geral ? 'ligado' : 'desligado'})</option>
          <option value="sim">Ligado neste número</option>
          <option value="nao">Desligado neste número</option>
        </select>
      </label>

      <div className="est-campo">
        <span>Mensagem de follow up</span>
        <div className="mel-filtros">
          <button className={`wa-chip ${!f.followupProprio ? 'ativo' : ''}`} onClick={() => setF({ ...f, followupProprio: false })}>Usar as instruções gerais</button>
          <button className={`wa-chip ${f.followupProprio ? 'ativo' : ''}`} onClick={() => setF({ ...f, followupProprio: true, followupPrompt: f.followupPrompt || dados.followup_prompt_geral || FOLLOW_PROMPT_PADRAO })}>Instruções próprias</button>
        </div>
        {f.followupProprio && (
          <EditorPromptFollow senha={senha} valor={f.followupPrompt} onMudar={(v) => setF({ ...f, followupPrompt: v })}
            padrao={dados.followup_prompt_geral || FOLLOW_PROMPT_PADRAO} desativado={papel === 'espectador'} />
        )}
      </div>

      {msg && <div className={`wa-prompt-msg ${msg.tipo}`}>{msg.texto}</div>}
      {papel !== 'espectador' && (
        <div className="wa-prompt-acoes">
          <button className="wa-botao-sec" onClick={() => setF(inicial)} disabled={!alterado}>Descartar</button>
          <button className="wa-botao-pri" onClick={salvar} disabled={!alterado || salvando}>{salvando ? 'Salvando…' : 'Salvar'}</button>
        </div>
      )}
    </section>
  );
}

function EditorPacotes({ dados, senha, onSalvo }: { dados: DadosEstr; senha: string; onSalvo: (d: DadosEstr) => void }) {
  const papel = usePapel();
  const [novo, setNovo] = useState(false);
  const [sincronizando, setSincronizando] = useState(false);
  const [msg, setMsg] = useState('');
  async function sincronizar() {
    setSincronizando(true);
    setMsg('');
    try {
      await chamar(senha, { acao: 'custos_sincronizar' }, ESTRATEGIAS_URL);
      onSalvo(await chamar<DadosEstr>(senha, { acao: 'ler' }, ESTRATEGIAS_URL));
    } catch (e) { setMsg((e as Error).message); } finally { setSincronizando(false); }
  }
  return (
    <>
      <div className="roi-bloco-topo">
        <small className="est-dica">{dados.custos_atualizados_em ? `Custos do fornecedor atualizados em ${new Date(dados.custos_atualizados_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}` : 'Custos do fornecedor ainda não buscados'}</small>
        {papel !== 'espectador' && (
          <div className="mel-filtros">
            <button className="wa-botao-sec" onClick={sincronizar} disabled={sincronizando}>{sincronizando ? 'Buscando…' : 'Atualizar custos'}</button>
            <button className="wa-botao-pri" onClick={() => setNovo(true)} disabled={novo}>Novo pacote</button>
          </div>
        )}
      </div>
      {msg && <div className="wa-prompt-msg erro">{msg}</div>}
      {novo && <CartaoPacote p={null} senha={senha} onSalvo={(d) => { onSalvo(d); setNovo(false); }} onCancelar={() => setNovo(false)} />}
      {dados.pacotes.map((p) => <CartaoPacote key={p.nome} p={p} senha={senha} onSalvo={onSalvo} />)}
    </>
  );
}

function CartaoPacote({ p, senha, onSalvo, onCancelar }: { p: PacoteMargem | null; senha: string; onSalvo: (d: DadosEstr) => void; onCancelar?: () => void }) {
  const papel = usePapel();
  const inicial = useMemo(() => ({
    nome: p?.nome ?? '',
    preco: p ? String(p.preco).replace('.', ',') : '',
    itens: (p?.itens ?? [{ nome: 'Visualizações', quantidade: 1000, servico: null }]).map((i) => ({ nome: i.nome, quantidade: String(i.quantidade), servico: i.servico ?? '' })),
  }), [p]);
  const [f, setF] = useState(inicial);
  useEffect(() => setF(inicial), [inicial]);
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const alterado = JSON.stringify(f) !== JSON.stringify(inicial);
  const custos = new Map((p?.itens ?? []).map((i) => [`${i.servico ?? ''}`, i.preco_mil ?? null]));
  const nomesServ = new Map((p?.itens ?? []).map((i) => [`${i.servico ?? ''}`, i.servico_nome ?? null]));
  const precoNum = Number(f.preco.replace(',', '.')) || 0;
  const custoEstimado = f.itens.reduce((s, i) => {
    const pm = custos.get(i.servico);
    return pm == null ? s : s + (Number(i.quantidade) || 0) * Number(pm) / 1000;
  }, 0);

  async function salvar(ativo?: boolean) {
    setSalvando(true);
    setMsg(null);
    try {
      const r = ativo === undefined
        ? await chamar<DadosEstr>(senha, { acao: 'pacote_salvar', nome: f.nome, preco: f.preco, ativo: p?.ativo ?? true, itens: f.itens }, ESTRATEGIAS_URL)
        : await chamar<DadosEstr>(senha, { acao: 'pacote_ativo', nome: p?.nome, ativo }, ESTRATEGIAS_URL);
      onSalvo(r);
      setMsg({ tipo: 'ok', texto: 'Salvo.' });
    } catch (e) {
      setMsg({ tipo: 'erro', texto: (e as Error).message });
    } finally {
      setSalvando(false);
    }
  }
  const mudarItem = (k: number, campo: 'nome' | 'quantidade' | 'servico', v: string) =>
    setF({ ...f, itens: f.itens.map((i, j) => (j === k ? { ...i, [campo]: v } : i)) });
  const lucro = p && !alterado ? lucroPacote(p) : precoNum - custoEstimado;

  return (
    <section className={`adm-bloco est-cartao ${p && !p.ativo ? 'roi-inativo' : ''}`}>
      <div className="roi-bloco-topo">
        {p ? <h3>{p.nome}{!p.ativo && <small> · desativado</small>}</h3> : (
          <label className="est-campo est-nome"><span>Nome do pacote</span><input value={f.nome} maxLength={40} placeholder="Ex.: Combo Reels" onChange={(e) => setF({ ...f, nome: e.target.value })} /></label>
        )}
        <div className="est-resumo">
          <span>Custo {reais(p && !alterado ? Number(p.custo ?? 0) : custoEstimado)}</span>
          <b className={lucro != null && lucro >= 0 ? 'fin-pos' : 'fin-neg'}>Lucro {lucro == null ? '–' : din(lucro)}</b>
        </div>
      </div>
      <label className="est-campo est-preco"><span>Preço de venda</span><input inputMode="decimal" value={f.preco} onChange={(e) => setF({ ...f, preco: e.target.value })} /></label>
      <div className="fin-tabela-rolagem">
        <table className="adm-tabela est-itens">
          <thead><tr><th>Item</th><th>Quantidade</th><th>Serviço do fornecedor</th><th>Custo</th><th></th></tr></thead>
          <tbody>
            {f.itens.map((i, k) => {
              const pm = custos.get(i.servico);
              return (
                <tr key={k}>
                  <td><input value={i.nome} onChange={(e) => mudarItem(k, 'nome', e.target.value)} /></td>
                  <td><input inputMode="numeric" value={i.quantidade} onChange={(e) => mudarItem(k, 'quantidade', e.target.value.replace(/\D/g, ''))} /></td>
                  <td>
                    <input className="est-serv" inputMode="numeric" placeholder="nº" value={i.servico} onChange={(e) => mudarItem(k, 'servico', e.target.value.replace(/\D/g, ''))} />
                    {nomesServ.get(i.servico) && <small className="est-serv-nome">{nomesServ.get(i.servico)}</small>}
                  </td>
                  <td>{pm == null ? (i.servico ? 'salve para ver' : '–') : reais((Number(i.quantidade) || 0) * Number(pm) / 1000)}</td>
                  <td>{f.itens.length > 1 && <button className="wa-link" onClick={() => setF({ ...f, itens: f.itens.filter((_, j) => j !== k) })}>Tirar</button>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {msg && <div className={`wa-prompt-msg ${msg.tipo}`}>{msg.texto}</div>}
      {papel !== 'espectador' && (
        <div className="wa-prompt-acoes">
          <button className="wa-botao-sec" onClick={() => setF({ ...f, itens: [...f.itens, { nome: '', quantidade: '', servico: '' }] })}>Adicionar item</button>
          {p && <button className="wa-botao-sec" onClick={() => salvar(!p.ativo)} disabled={salvando}>{p.ativo ? 'Desativar' : 'Ativar'}</button>}
          {onCancelar && <button className="wa-botao-sec" onClick={onCancelar}>Cancelar</button>}
          {p && <button className="wa-botao-sec" onClick={() => setF(inicial)} disabled={!alterado}>Descartar</button>}
          <button className="wa-botao-pri" onClick={() => salvar()} disabled={(!alterado && !!p) || salvando}>{salvando ? 'Salvando…' : 'Salvar'}</button>
        </div>
      )}
    </section>
  );
}

/* ===== Esteira de aquecimento (cada card é um perfil, com BMs e números) ===== */

const ESTEIRA_URL = API.replace(/\/painel\/?$/, '/esteira');

type EtapaEsteira = { id: string; nome: string; cor: string };
const ETAPAS_ESTEIRA_PADRAO: EtapaEsteira[] = [
  { id: 'perfil', nome: 'Perfil novo', cor: '#8696a0' },
  { id: 'aquecendo', nome: 'Aquecendo perfil', cor: '#f59e0b' },
  { id: 'bm', nome: 'BM criada', cor: '#3b82f6' },
  { id: 'meta_dev', nome: 'App na Meta Dev', cor: '#8b5cf6' },
  { id: 'numero', nome: 'Número conectado', cor: '#06b6d4' },
  { id: 'producao', nome: 'Em produção', cor: '#16a34a' },
  { id: 'bloqueado', nome: 'Caiu / bloqueado', cor: '#dc2626' },
];

const STATUS_META_DEV = ['Não iniciado', 'Cadastro feito', 'App criado', 'Ao vivo', 'Em análise', 'Bloqueado'];
const STATUS_CONEXAO = ['Pendente', 'Conectado', 'Desconectado', 'Restrito', 'Banido'];

type BmEsteira = { nome: string; meta_dev: string; dono?: 'inner' | 'status' | null };
type NumeroEsteira = { uid?: string; numero: string; conexao: string; bm: string; etapa?: string; etapa_em?: string };
// Na esteira, cada número é um card; perfil ainda sem número aparece como um card só dele
type CardEsteira = { chave: string; perfil: Estrutura; num: NumeroEsteira | null; etapa: string; desde: string | null };
type Estrutura = {
  id: number; etapa: string; nome: string | null; email: string | null; obs: string | null;
  bms: BmEsteira[] | null; numeros: NumeroEsteira[] | null;
  ordem: number; criado_em: string; etapa_em: string | null;
};

const corStatus = (s: string | null) => {
  const v = (s ?? '').toLowerCase();
  if (/conectado|ao vivo/.test(v) && !/des/.test(v)) return 'ok';
  if (/bloque|banido|restrito|desconectado/.test(v)) return 'ruim';
  if (/pendente|análise|criado|cadastro/.test(v)) return 'meio';
  return 'neutro';
};

function AbaEsteira({ senha, onErro }: { senha: string; onErro: (e: unknown) => void }) {
  const papel = usePapel();
  const [itens, setItens] = useState<Estrutura[] | null>(null);
  const [etapas, setEtapas] = useState<EtapaEsteira[]>(ETAPAS_ESTEIRA_PADRAO);
  const [erro, setErro] = useState('');
  const [aberta, setAberta] = useState<Partial<Estrutura> | null>(null);
  const [editandoEtapas, setEditandoEtapas] = useState(false);
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [alvo, setAlvo] = useState<string | null>(null);
  const [busca, setBusca] = useState('');
  const podeEditar = papel !== 'espectador';

  const carregar = useCallback(async () => {
    try {
      const r = await chamar<{ estruturas: Estrutura[]; etapas?: EtapaEsteira[] }>(senha, { acao: 'listar' }, ESTEIRA_URL);
      setItens(r.estruturas);
      if (r.etapas?.length) setEtapas(r.etapas);
      setErro('');
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e);
      else setErro(err.message);
    }
  }, [senha, onErro]);
  useEffect(() => { carregar(); }, [carregar]);

  async function mover(chave: string, etapa: string) {
    const [idTxt, uid] = chave.split(':');
    const id = Number(idTxt);
    const p = itens?.find((i) => i.id === id);
    if (!p) return;
    const agora = new Date().toISOString();
    if (uid) {
      const n = (p.numeros ?? []).find((x) => x.uid === uid);
      if (!n || (n.etapa ?? p.etapa) === etapa) return;
      setItens((l) => l?.map((i) => (i.id === id ? { ...i, numeros: (i.numeros ?? []).map((x) => (x.uid === uid ? { ...x, etapa, etapa_em: agora } : x)) } : i)) ?? l);
    } else {
      if (p.etapa === etapa) return;
      setItens((l) => l?.map((i) => (i.id === id ? { ...i, etapa, etapa_em: agora } : i)) ?? l);
    }
    try {
      await chamar(senha, { acao: 'mover', id, uid: uid || undefined, etapa }, ESTEIRA_URL);
    } catch (e) {
      setErro((e as Error).message);
      carregar();
    }
  }

  const termo = busca.trim().toLowerCase();
  const textoBusca = (i: Estrutura) => [i.nome, i.email, i.obs, ...(i.bms ?? []).map((b) => b.nome), ...(i.numeros ?? []).map((n) => n.numero)].join(' ').toLowerCase();
  const visiveis = (itens ?? []).filter((i) => !termo || textoBusca(i).includes(termo));
  const cards: CardEsteira[] = visiveis.flatMap((p): CardEsteira[] => ((p.numeros ?? []).length
    ? (p.numeros ?? []).map((n, k) => ({ chave: `${p.id}:${n.uid ?? k}`, perfil: p, num: n, etapa: n.etapa ?? p.etapa, desde: n.etapa_em ?? p.etapa_em ?? p.criado_em }))
    : [{ chave: `${p.id}`, perfil: p, num: null, etapa: p.etapa, desde: p.etapa_em ?? p.criado_em }]));
  const diasDesde = (d: string | null) => (d ? Math.max(0, Math.floor((Date.now() - new Date(d).getTime()) / 86400000)) : 0);
  const total = (k: 'bms' | 'numeros') => (itens ?? []).reduce((s, i) => s + (i[k]?.length ?? 0), 0);

  return (
    <section className="wa-pipeline">
      <header className="wa-topo">
        <div className="wa-topo-titulo">Esteira de aquecimento</div>
        <span className="wa-topo-contador esq-contador">{itens?.length ?? 0} perfis · {total('bms')} BMs · {total('numeros')} números</span>
        {podeEditar && <button className="wa-botao-sec est-novo" onClick={() => setEditandoEtapas(true)}>Editar etapas</button>}
        {podeEditar && <button className="wa-botao-pri est-novo" onClick={() => setAberta({ etapa: etapas[0]?.id })}>+ Novo<span className="esq-so-pc"> perfil</span></button>}
      </header>
      <div className="esq-barra">
        <input className="esq-busca" placeholder="Buscar por e-mail, BM ou número" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <div className="esq-resumo">
          {etapas.map((e) => {
            const n = cards.filter((c) => c.etapa === e.id).length;
            return n ? <span key={e.id}><i style={{ background: e.cor }} />{e.nome}: <b>{n}</b></span> : null;
          })}
        </div>
      </div>
      {erro && <div className="wa-faixa wa-faixa-erro" onClick={() => setErro('')}>{erro}</div>}
      {!itens ? <div className="wa-carregando">Carregando…</div> : (
        <div className="wa-quadro">
          {etapas.map((e) => {
            const col = cards.filter((c) => c.etapa === e.id);
            return (
              <div key={e.id}
                className={`wa-coluna ${alvo === e.id ? 'alvo' : ''}`}
                onDragOver={(ev) => { if (!podeEditar) return; ev.preventDefault(); setAlvo(e.id); }}
                onDragLeave={() => setAlvo((a) => (a === e.id ? null : a))}
                onDrop={(ev) => {
                  ev.preventDefault();
                  setAlvo(null);
                  const chave = ev.dataTransfer.getData('text/plain');
                  if (chave) mover(chave, e.id);
                  setArrastando(null);
                }}>
                <div className="wa-coluna-topo" style={{ borderTopColor: e.cor }}>
                  <span className="wa-coluna-nome"><i style={{ background: e.cor }} />{e.nome}</span>
                  <span className="wa-coluna-qtd">{col.length}</span>
                </div>
                <div className="wa-coluna-itens">
                  {col.length === 0 && <div className="wa-coluna-vazia">{podeEditar ? 'Arraste um número para cá' : 'Vazio'}</div>}
                  {col.map((c) => {
                    const p = c.perfil;
                    const bmDoNum = c.num ? (p.bms ?? []).find((b) => b.nome === c.num?.bm) : null;
                    return (
                      <div key={c.chave}
                        className={`wa-cartao esq-cartao ${arrastando === c.chave ? 'arrastando' : ''}`}
                        draggable={podeEditar}
                        onDragStart={(ev) => { ev.dataTransfer.setData('text/plain', c.chave); setArrastando(c.chave); }}
                        onDragEnd={() => setArrastando(null)}
                        onClick={() => setAberta(p)}>
                        <div className="esq-cartao-topo">
                          <strong>{c.num ? (c.num.numero || 'Número a definir') : 'Perfil sem número'}</strong>
                          <span title="Dias nesta etapa">{diasDesde(c.desde)}d</span>
                        </div>
                        <dl className="esq-dados">
                          {c.num && <><dt>Conexão</dt><dd><em className={`esq-status ${corStatus(c.num.conexao)}`}>{c.num.conexao}</em></dd></>}
                          <dt>E-mail</dt><dd title={p.nome ?? undefined}>{p.email || p.nome || '–'}</dd>
                          {c.num ? (
                            <>
                              <dt>BM</dt><dd>{c.num.bm || '–'}{bmDoNum?.dono && <i className={`esq-tag-dono ${bmDoNum.dono}`}>{bmDoNum.dono === 'inner' ? 'Inner' : 'Status'}</i>}</dd>
                              <dt>Meta Dev</dt><dd>{bmDoNum ? <em className={`esq-status ${corStatus(bmDoNum.meta_dev)}`}>{bmDoNum.meta_dev}</em> : '–'}</dd>
                            </>
                          ) : (p.bms ?? []).length ? (p.bms ?? []).map((b, k) => (
                            <Fragment key={k}><dt>BM</dt><dd className="esq-dd-bm"><span>{b.nome}</span>{b.dono && <i className={`esq-tag-dono ${b.dono}`}>{b.dono === 'inner' ? 'Inner' : 'Status'}</i>}<em className={`esq-status ${corStatus(b.meta_dev)}`}>{b.meta_dev}</em></dd></Fragment>
                          )) : <><dt>BM</dt><dd>–</dd></>}
                        </dl>
                        {(p.numeros ?? []).length > 1 && <small className="esq-irmaos">+{(p.numeros ?? []).length - 1} número(s) neste perfil</small>}
                        {!c.num && p.obs && <p className="esq-obs">{p.obs}</p>}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {aberta && (
        <EditorEstrutura inicial={aberta} etapas={etapas} senha={senha} podeEditar={podeEditar}
          onFechar={() => setAberta(null)}
          onSalvo={() => { setAberta(null); carregar(); }} />
      )}
      {editandoEtapas && (
        <EditorEtapas etapas={etapas} itens={itens ?? []} senha={senha}
          onFechar={() => setEditandoEtapas(false)}
          onSalvo={(l) => { setEtapas(l); setEditandoEtapas(false); carregar(); }} />
      )}
    </section>
  );
}

function EditorEstrutura({ inicial, etapas, senha, podeEditar, onFechar, onSalvo }: {
  inicial: Partial<Estrutura>; etapas: EtapaEsteira[]; senha: string; podeEditar: boolean; onFechar: () => void; onSalvo: () => void;
}) {
  const [f, setF] = useState({
    etapa: inicial.etapa ?? etapas[0]?.id ?? '', nome: inicial.nome ?? '', email: inicial.email ?? '', obs: inicial.obs ?? '',
  });
  const [bms, setBms] = useState<BmEsteira[]>(inicial.bms?.length ? inicial.bms : [{ nome: '', meta_dev: 'Não iniciado' }]);
  const [nums, setNums] = useState<NumeroEsteira[]>(inicial.numeros ?? []);
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState('');
  const campo = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const nomesBm = bms.map((b) => b.nome.trim()).filter(Boolean);

  async function salvar() {
    setSalvando(true);
    setMsg('');
    try {
      await chamar(senha, { acao: 'salvar', id: inicial.id ?? null, ...f, bms, numeros: nums }, ESTEIRA_URL);
      onSalvo();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }
  async function apagar() {
    if (!inicial.id || !confirmarSimples('Apagar este perfil da esteira?')) return;
    try {
      await chamar(senha, { acao: 'apagar', id: inicial.id }, ESTEIRA_URL);
      onSalvo();
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  return (
    <div className="wa-modal-fundo" onClick={onFechar}>
      <div className="wa-modal" onClick={(e) => e.stopPropagation()}>
        <div className="wa-modal-topo">
          <b>{inicial.id ? 'Perfil' : 'Novo perfil'}</b>
          <button className="wa-modal-x" onClick={onFechar} aria-label="Fechar">✕</button>
        </div>
        <div className="wa-modal-corpo esq-form">
          <div className="esq-duas">
            <label className="est-campo"><span>Apelido (opcional)</span><input value={f.nome} disabled={!podeEditar} placeholder="Ex.: Perfil Ratão" onChange={campo('nome')} /></label>
            <label className="est-campo"><span>Etapa do perfil</span>
              <select value={f.etapa} disabled={!podeEditar} onChange={campo('etapa')} title="Vale enquanto o perfil não tem número">{etapas.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}</select>
            </label>
          </div>
          <label className="est-campo"><span>E-mail do perfil</span><input type="email" value={f.email} disabled={!podeEditar} onChange={campo('email')} /></label>

          <div className="esq-bloco">
            <div className="esq-bloco-topo"><b>BMs</b>{podeEditar && <button className="wa-link" onClick={() => setBms([...bms, { nome: '', meta_dev: 'Não iniciado' }])}>+ Adicionar BM</button>}</div>
            {bms.map((b, k) => (
              <div key={k} className="esq-item">
                <input value={b.nome} disabled={!podeEditar} placeholder="Nome ou ID da BM" onChange={(e) => setBms(bms.map((x, j) => (j === k ? { ...x, nome: e.target.value } : x)))} />
                <select value={b.meta_dev} disabled={!podeEditar} title="Status Meta Dev" onChange={(e) => setBms(bms.map((x, j) => (j === k ? { ...x, meta_dev: e.target.value } : x)))}>
                  {STATUS_META_DEV.map((s) => <option key={s}>{s}</option>)}
                </select>
                <select value={b.dono ?? ''} disabled={!podeEditar} title="De quem é a BM" className={`esq-dono ${b.dono ?? ''}`} onChange={(e) => setBms(bms.map((x, j) => (j === k ? { ...x, dono: (e.target.value || null) as BmEsteira['dono'] } : x)))}>
                  <option value="">Inner ou Status?</option>
                  <option value="inner">Inner</option>
                  <option value="status">Status</option>
                </select>
                {podeEditar && <button className="esq-tirar" onClick={() => setBms(bms.filter((_, j) => j !== k))} aria-label="Tirar BM">✕</button>}
              </div>
            ))}
            <small className="est-dica">O status ao lado é o da Meta Dev (app) daquela BM. Marque se a BM é da Inner ou da Status: as da Inner aparecem na aba Contingência.</small>
          </div>

          <div className="esq-bloco">
            <div className="esq-bloco-topo"><b>Números</b>{podeEditar && <button className="wa-link" onClick={() => setNums([...nums, { numero: '', conexao: 'Pendente', bm: nomesBm[0] ?? '', etapa: f.etapa }])}>+ Adicionar número</button>}</div>
            {nums.length === 0 && <small className="est-dica">Nenhum número ainda. Enquanto não tiver, o perfil aparece na esteira pela etapa do perfil.</small>}
            {nums.length > 0 && <small className="est-dica">Cada número anda sozinho na esteira, com a etapa dele.</small>}
            {nums.map((n, k) => (
              <div key={k} className="esq-item esq-item-num">
                <input value={n.numero} disabled={!podeEditar} placeholder="Número (vazio se ainda vai conectar)" onChange={(e) => setNums(nums.map((x, j) => (j === k ? { ...x, numero: e.target.value } : x)))} />
                <select value={n.conexao} disabled={!podeEditar} title="Status da conexão" onChange={(e) => setNums(nums.map((x, j) => (j === k ? { ...x, conexao: e.target.value } : x)))}>
                  {STATUS_CONEXAO.map((s) => <option key={s}>{s}</option>)}
                </select>
                <select value={n.bm} disabled={!podeEditar} title="Em qual BM" onChange={(e) => setNums(nums.map((x, j) => (j === k ? { ...x, bm: e.target.value } : x)))}>
                  <option value="">BM?</option>
                  {[...nomesBm, ...(n.bm ? [n.bm] : [])].filter((nm, j, arr) => arr.indexOf(nm) === j).map((nm) => <option key={nm} value={nm}>{nm}</option>)}
                </select>
                <select value={n.etapa ?? f.etapa} disabled={!podeEditar} title="Etapa deste número" onChange={(e) => setNums(nums.map((x, j) => (j === k ? { ...x, etapa: e.target.value } : x)))}>
                  {etapas.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
                </select>
                {podeEditar && <button className="esq-tirar" onClick={() => setNums(nums.filter((_, j) => j !== k))} aria-label="Tirar número">✕</button>}
              </div>
            ))}
          </div>

          <label className="est-campo"><span>Observações</span><textarea className="esq-obs-campo" value={f.obs} disabled={!podeEditar} rows={3} placeholder="Proxy, onde a senha está guardada, próximo passo…" onChange={campo('obs')} /></label>
          {msg && <div className="wa-prompt-msg erro">{msg}</div>}
          {podeEditar && (
            <div className="wa-prompt-acoes">
              {inicial.id && <button className="wa-botao-sec esq-apagar" onClick={apagar}>Apagar</button>}
              <button className="wa-botao-sec" onClick={onFechar}>Cancelar</button>
              <button className="wa-botao-pri" onClick={salvar} disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function EditorEtapas({ etapas, itens, senha, onFechar, onSalvo }: {
  etapas: EtapaEsteira[]; itens: Estrutura[]; senha: string; onFechar: () => void; onSalvo: (l: EtapaEsteira[]) => void;
}) {
  const [l, setL] = useState<EtapaEsteira[]>(etapas);
  const [salvando, setSalvando] = useState(false);
  const [msg, setMsg] = useState('');
  const qtd = (id: string) => itens.filter((i) => i.etapa === id).length;
  const mudar = (k: number, campo: 'nome' | 'cor', v: string) => setL(l.map((e, j) => (j === k ? { ...e, [campo]: v } : e)));
  const trocar = (a: number, b: number) => { if (b < 0 || b >= l.length) return; const n = [...l]; [n[a], n[b]] = [n[b], n[a]]; setL(n); };

  async function salvar() {
    const sumidas = etapas.filter((e) => !l.some((x) => x.id === e.id) && qtd(e.id));
    if (sumidas.length && !confirmarSimples(`Os perfis de ${sumidas.map((e) => e.nome).join(', ')} vão para "${l[0]?.nome}". Continuar?`)) return;
    setSalvando(true);
    setMsg('');
    try {
      const r = await chamar<{ etapas: EtapaEsteira[] }>(senha, { acao: 'etapas_salvar', etapas: l }, ESTEIRA_URL);
      onSalvo(r.etapas);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="wa-modal-fundo" onClick={onFechar}>
      <div className="wa-modal" onClick={(e) => e.stopPropagation()}>
        <div className="wa-modal-topo">
          <b>Etapas da esteira</b>
          <button className="wa-modal-x" onClick={onFechar} aria-label="Fechar">✕</button>
        </div>
        <div className="wa-modal-corpo esq-form">
          <small className="est-dica">Renomeie, mude a cor, a ordem, crie ou apague etapas. A primeira é onde os perfis novos entram.</small>
          {l.map((e, k) => (
            <div key={e.id || `nova-${k}`} className="esq-etapa">
              <input type="color" value={e.cor} onChange={(ev) => mudar(k, 'cor', ev.target.value)} aria-label="Cor" />
              <input value={e.nome} maxLength={40} placeholder="Nome da etapa" onChange={(ev) => mudar(k, 'nome', ev.target.value)} />
              <span className="esq-etapa-qtd">{e.id ? qtd(e.id) : 0}</span>
              <button className="esq-tirar" onClick={() => trocar(k, k - 1)} disabled={k === 0} aria-label="Subir">↑</button>
              <button className="esq-tirar" onClick={() => trocar(k, k + 1)} disabled={k === l.length - 1} aria-label="Descer">↓</button>
              <button className="esq-tirar" onClick={() => setL(l.filter((_, j) => j !== k))} disabled={l.length === 1} aria-label="Apagar etapa">✕</button>
            </div>
          ))}
          <button className="wa-link esq-add-etapa" onClick={() => setL([...l, { id: '', nome: '', cor: '#8696a0' }])}>+ Nova etapa</button>
          {msg && <div className="wa-prompt-msg erro">{msg}</div>}
          <div className="wa-prompt-acoes">
            <button className="wa-botao-sec" onClick={onFechar}>Cancelar</button>
            <button className="wa-botao-pri" onClick={salvar} disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar etapas'}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function confirmarSimples(texto: string) {
  try { return window.confirm(texto); } catch { return true; }
}

/* ===== Contingência: BMs da Inner, compras de BM e chip, proxies e Multilogin ===== */
const IconeContingencia = () => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
    <path fill="currentColor" d="M12 2 4 5v6c0 5 3.4 9.7 8 11 4.6-1.3 8-6 8-11V5l-8-3zm0 2.2 6 2.3V11c0 3.9-2.5 7.6-6 8.9-3.5-1.3-6-5-6-8.9V6.5l6-2.3zM11 7v6h2V7h-2zm0 8v2h2v-2h-2z" />
  </svg>
);
type GastoCont = { id: number; tipo: 'bm' | 'chip' | 'outro'; dia: string; unidades: number; valor: number; nomes: string | null; obs: string | null; quem: string | null };
type RecCont = { id: number; tipo: 'proxy' | 'multilogin' | 'outro'; nome: string | null; perfil: string | null; valor: number; moeda: 'USD' | 'BRL'; dias: number; inicio: string; pausado_em: string | null; mensal_reais: number; no_periodo: number };
type ResumoCont = {
  total: number; por_tipo: Record<string, { custo: number; unidades: number }>; gastos: GastoCont[]; recorrentes: RecCont[];
  mensal_ativo: number; cotacao: number; chip_preco: number; perfis: string[];
  bms: { em_uso: number; banidas: number; preparacao: number; status: number; sem_marcacao: number };
};
const NOME_GASTO: Record<string, string> = { bm: 'Compra de BM', chip: 'Chips', outro: 'Outro gasto', proxy: 'Proxy', multilogin: 'Multilogin' };

function AbaContingencia({ senha, onErro, onIrEsteira }: { senha: string; onErro: (e: unknown) => void; onIrEsteira: () => void }) {
  const papel = usePapel();
  const so = papel === 'espectador';
  const [periodo, setPeriodo] = useState<Periodo>('mes');
  const [outro, setOutro] = useState({ de: '', ate: '' });
  const hoje = hojeLocal();
  const [ini, fim] = intervalo(periodo, hoje, outro);
  const [r, setR] = useState<ResumoCont | null>(null);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  // formulário de compra
  const [tipoCompra, setTipoCompra] = useState<'bm' | 'chip' | 'outro'>('bm');
  const [unidades, setUnidades] = useState('1');
  const [valor, setValor] = useState('');
  const [nomes, setNomes] = useState('');
  const [diaCompra, setDiaCompra] = useState(hoje);
  const [pagou, setPagou] = useState<'tales' | 'leon'>('tales');
  // formulário de custo mensal
  const [tipoRec, setTipoRec] = useState<'proxy' | 'multilogin' | 'outro'>('proxy');
  const [perfil, setPerfil] = useState('');
  const [nomeRec, setNomeRec] = useState('');
  const [valorRec, setValorRec] = useState('1.7');
  const [moeda, setMoeda] = useState<'USD' | 'BRL'>('USD');
  const [inicioRec, setInicioRec] = useState(hoje);

  const carregar = useCallback(async () => {
    try { setR(await chamar<ResumoCont>(senha, { acao: 'cont_resumo', inicio: ini, fim }, CENTRAL_URL)); } catch (e) { onErro(e); }
  }, [senha, ini, fim, onErro]);
  useEffect(() => { carregar(); }, [carregar]);

  async function acao(corpo: Record<string, unknown>, ok: string) {
    setOcupado(true); setMsg(null);
    try { await chamar(senha, corpo, CENTRAL_URL); setMsg({ tipo: 'ok', texto: ok }); await carregar(); return true; }
    catch (e) { setMsg({ tipo: 'erro', texto: (e as Error).message }); return false; }
    finally { setOcupado(false); }
  }
  async function lancarCompra() {
    const ok = await acao({ acao: 'cont_gasto_salvar', tipo: tipoCompra, unidades, valor, nomes, dia: diaCompra, pagou }, 'Compra lançada.');
    if (ok) { setUnidades('1'); setValor(''); setNomes(''); }
  }
  async function lancarRec() {
    const ok = await acao({ acao: 'cont_rec_salvar', tipo: tipoRec, perfil, nome: nomeRec, valor: valorRec, moeda, dias: 30, inicio: inicioRec, pagou },
      tipoRec === 'proxy' ? 'Proxy lançado. A cobrança entra hoje e a cada 30 dias até você pausar.' : 'Custo mensal lançado. A cobrança entra a cada 30 dias até você pausar.');
    if (ok) { setPerfil(''); setNomeRec(''); }
  }

  const precoChip = r?.chip_preco ?? 15;
  const valorCompra = tipoCompra === 'chip' ? (Number(unidades) || 0) * precoChip : Number(valor.replace(',', '.')) || 0;
  const ativos = (r?.recorrentes ?? []).filter((x) => !x.pausado_em);
  const pausados = (r?.recorrentes ?? []).filter((x) => x.pausado_em);
  const proxiesAtivos = ativos.filter((x) => x.tipo === 'proxy');
  const porTipo = r?.por_tipo ?? {};
  // Cobra o valor cheio no início e a cada ciclo (30 dias): a próxima é a primeira data do ciclo depois de hoje
  const proximaCobranca = (x: RecCont) => {
    let d = x.inicio;
    while (d <= hoje) d = somaDias(d, x.dias || 30);
    return dataCurta(d);
  };
  const dinUsd = (v: number, m: string) => (m === 'USD' ? `US$ ${v.toFixed(2).replace('.', ',')}` : din(v));

  return (
    <div className="wa-prompt">
      <div className="adm com2">
        <div className="adm-topo">
          <div>
            <h2>Contingência</h2>
            <p>BMs da Inner e os gastos para manter a operação de pé: compra de BMs, chips, proxies e Multilogin. Esses gastos entram no lucro do Comercial.</p>
          </div>
          <button className="wa-botao-sec" onClick={carregar}>Atualizar</button>
        </div>

        {!r ? <div className="wa-carregando">Carregando…</div> : (
          <>
            <h3 className="com2-titulo">BMs da Inner</h3>
            <div className="com2-cards">
              <div className="com2-card bom"><span>Em uso</span><strong>{r.bms.em_uso}</strong><small>Meta Dev ao vivo</small></div>
              <div className="com2-card"><span>Em preparação</span><strong>{r.bms.preparacao}</strong><small>ainda não estão ao vivo</small></div>
              <div className="com2-card ruim"><span>Banidas</span><strong>{r.bms.banidas}</strong><small>Meta Dev bloqueada</small></div>
            </div>
            {r.bms.sem_marcacao > 0 && (
              <p className="dsp-nota com-aviso-gasto">
                {r.bms.sem_marcacao} {r.bms.sem_marcacao === 1 ? 'BM ainda não está marcada' : 'BMs ainda não estão marcadas'} como Inner ou Status. Marque na Esteira para elas contarem aqui.{' '}
                <button className="wa-link" onClick={onIrEsteira}>Abrir a Esteira</button>
              </p>
            )}
            {r.bms.status > 0 && <p className="dsp-nota">{r.bms.status} {r.bms.status === 1 ? 'BM é' : 'BMs são'} da Status e não entram aqui.</p>}

            <div className="com2-filtros">
              <div className="fin-periodos">
                {PERIODOS.map((p) => (
                  <button key={p.id} className={`wa-chip ${periodo === p.id ? 'ativo' : ''}`}
                    onClick={() => { setPeriodo(p.id); if (p.id === 'outro' && !outro.de) setOutro({ de: somaDias(hoje, -29), ate: hoje }); }}>{p.nome}</button>
                ))}
              </div>
              {periodo === 'outro' && (
                <div className="fin-datas">
                  <label><span>De</span><input type="date" value={outro.de} max={hoje} onChange={(e) => setOutro((o) => ({ ...o, de: e.target.value }))} /></label>
                  <label><span>Até</span><input type="date" value={outro.ate} max={hoje} onChange={(e) => setOutro((o) => ({ ...o, ate: e.target.value }))} /></label>
                </div>
              )}
            </div>

            <h3 className="com2-titulo">Gastos {periodoTexto(ini, fim)}</h3>
            <div className="com2-cards">
              <div className="com2-card destaque"><span>Total de contingência</span><strong>{din(Number(r.total))}</strong><small>{din(Number(r.mensal_ativo))} por mês em custos fixos ativos</small></div>
              <div className="com2-card"><span>BMs compradas</span><strong>{din(Number(porTipo.bm?.custo ?? 0))}</strong><small>{porTipo.bm?.unidades ?? 0} unidades{porTipo.bm?.unidades ? ` · ${din(Number(porTipo.bm.custo) / porTipo.bm.unidades)} cada` : ''}</small></div>
              <div className="com2-card"><span>Chips</span><strong>{din(Number(porTipo.chip?.custo ?? 0))}</strong><small>{porTipo.chip?.unidades ?? 0} chips a {din(precoChip)}</small></div>
              <div className="com2-card"><span>Proxies</span><strong>{din(Number(porTipo.proxy?.custo ?? 0))}</strong><small>{proxiesAtivos.length} {proxiesAtivos.length === 1 ? 'ativo' : 'ativos'}</small></div>
              <div className="com2-card"><span>Multilogin</span><strong>{din(Number(porTipo.multilogin?.custo ?? 0))}</strong><small>mensalidade</small></div>
              {porTipo.outro && <div className="com2-card"><span>Outros</span><strong>{din(Number(porTipo.outro.custo))}</strong><small>compras e mensais</small></div>}
            </div>

            {msg && <div className={`wa-prompt-msg ${msg.tipo}`}>{msg.texto}</div>}

            {!so && (
              <div className="com2-graficos">
                <section className="adm-bloco cont-form">
                  <h4>Lançar compra <small className="cont-sub">custo da Inner</small></h4>
                  <div className="cont-tipos">
                    {(['bm', 'chip', 'outro'] as const).map((t) => <button key={t} className={`wa-chip ${tipoCompra === t ? 'ativo' : ''}`} onClick={() => setTipoCompra(t)}>{t === 'bm' ? 'BM' : t === 'chip' ? 'Chip' : 'Outro'}</button>)}
                  </div>
                  <div className="esq-duas">
                    <label className="est-campo"><span>Unidades</span><input value={unidades} inputMode="numeric" onChange={(e) => setUnidades(e.target.value.replace(/\D/g, ''))} /></label>
                    {tipoCompra === 'chip'
                      ? <label className="est-campo"><span>Valor</span><input value={din(valorCompra)} disabled /></label>
                      : <label className="est-campo"><span>Valor total (R$)</span><input value={valor} inputMode="decimal" placeholder="0,00" onChange={(e) => setValor(e.target.value.replace(/[^\d,.]/g, ''))} /></label>}
                  </div>
                  {tipoCompra !== 'chip' && (
                    <label className="est-campo"><span>{tipoCompra === 'bm' ? 'Nomes das BMs (opcional)' : 'Descrição'}</span>
                      <input value={nomes} onChange={(e) => setNomes(e.target.value)} placeholder={tipoCompra === 'bm' ? 'Ex.: Lojas Mica, TemLed' : 'Ex.: verificação de documento'} />
                    </label>
                  )}
<label className="est-campo"><span>Quem pagou (do próprio bolso)</span>
                    <select value={pagou} onChange={(e) => setPagou(e.target.value as 'tales' | 'leon')}><option value="tales">Tales</option><option value="leon">Leon</option></select>
                  </label>
                  <label className="est-campo"><span>Data da compra</span><input type="date" value={diaCompra} max={hoje} onChange={(e) => setDiaCompra(e.target.value)} /></label>
                  <small className="est-dica">{tipoCompra === 'chip' ? `Cada chip custa ${din(precoChip)}; só coloque a quantidade.` : Number(unidades) > 1 && valorCompra ? `${din(valorCompra / Number(unidades))} por unidade.` : ' '}</small>
                  <div className="wa-prompt-acoes"><button className="wa-botao-pri" disabled={ocupado || !Number(unidades) || (tipoCompra !== 'chip' && !valorCompra)} onClick={lancarCompra}>Lançar</button></div>
                </section>

                <section className="adm-bloco cont-form">
                  <h4>Lançar custo mensal</h4>
                  <div className="cont-tipos">
                    {(['proxy', 'multilogin', 'outro'] as const).map((t) => (
                      <button key={t} className={`wa-chip ${tipoRec === t ? 'ativo' : ''}`} onClick={() => { setTipoRec(t); if (t === 'proxy') { setValorRec('1.7'); setMoeda('USD'); } else setValorRec(''); }}>
                        {t === 'proxy' ? 'Proxy' : t === 'multilogin' ? 'Multilogin' : 'Outro'}
                      </button>
                    ))}
                  </div>
                  {tipoRec === 'proxy' ? (
                    <label className="est-campo"><span>Perfil do Multilogin</span>
                      <input value={perfil} list="cont-perfis" onChange={(e) => setPerfil(e.target.value)} placeholder="Escolha ou digite o perfil" />
                      <datalist id="cont-perfis">{r.perfis.map((p) => <option key={p} value={p} />)}</datalist>
                    </label>
                  ) : (
                    <label className="est-campo"><span>Nome</span><input value={nomeRec} onChange={(e) => setNomeRec(e.target.value)} placeholder={tipoRec === 'multilogin' ? 'Ex.: plano Solo' : 'Ex.: SMS ativação'} /></label>
                  )}
                  <div className="esq-duas">
                    <label className="est-campo"><span>Valor a cada 30 dias</span><input value={valorRec} inputMode="decimal" onChange={(e) => setValorRec(e.target.value.replace(/[^\d,.]/g, ''))} /></label>
                    <label className="est-campo"><span>Moeda</span>
                      <select value={moeda} onChange={(e) => setMoeda(e.target.value as 'USD' | 'BRL')}><option value="USD">Dólar (US$)</option><option value="BRL">Real (R$)</option></select>
                    </label>
                  </div>
<label className="est-campo"><span>Quem pagou (do próprio bolso)</span>
                    <select value={pagou} onChange={(e) => setPagou(e.target.value as 'tales' | 'leon')}><option value="tales">Tales</option><option value="leon">Leon</option></select>
                  </label>
                  <label className="est-campo"><span>Começou em</span><input type="date" value={inicioRec} max={hoje} onChange={(e) => setInicioRec(e.target.value)} /></label>
                  <small className="est-dica">O valor cheio entra no dia em que começou e de novo a cada 30 dias, até você pausar (usou de 1 a 30 dias = uma cobrança; chegou ao dia 31 = outra). Em dólar, usa a cotação do Adm (R$ {String(r.cotacao).replace('.', ',')}).</small>
                  <div className="wa-prompt-acoes"><button className="wa-botao-pri" disabled={ocupado || !Number(valorRec.replace(',', '.')) || (tipoRec === 'proxy' && !perfil.trim())} onClick={lancarRec}>Lançar</button></div>
                </section>
              </div>
            )}

            <h3 className="com2-titulo">Custos mensais ativos <small className="cont-sub">{din(Number(r.mensal_ativo))} por mês</small></h3>
            {!ativos.length ? <div className="mel-vazio">Nenhum proxy ou mensalidade ativa.</div> : (
              <div className="fin-tabela-rolagem">
                <table className="adm-tabela">
                  <thead><tr><th>Tipo</th><th>Perfil / nome</th><th>Valor</th><th>Por mês</th><th>Desde</th><th>Próxima cobrança</th><th>Cobrado no período</th><th /></tr></thead>
                  <tbody>
                    {ativos.map((x) => (
                      <tr key={x.id}>
                        <td>{NOME_GASTO[x.tipo]}</td><td><b>{x.perfil || x.nome || '–'}</b></td>
                        <td>{dinUsd(Number(x.valor), x.moeda)} / {x.dias} dias</td><td>{din(Number(x.mensal_reais))}</td>
                        <td>{dataCurta(x.inicio)}</td><td>{proximaCobranca(x)}</td><td>{din(Number(x.no_periodo))}</td>
                        <td>{!so && <button className="wa-link" disabled={ocupado} onClick={() => acao({ acao: 'cont_rec_pausar', id: x.id, pausar: true }, 'Pausado. Não entra mais nenhuma cobrança nova.')}>Pausar</button>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {pausados.length > 0 && (
              <details className="com2-mais">
                <summary>Pausados ({pausados.length})</summary>
                <ul className="cont-lista">
                  {pausados.map((x) => (
                    <li key={x.id}>
                      <span>{NOME_GASTO[x.tipo]} · <b>{x.perfil || x.nome || '–'}</b> · {dinUsd(Number(x.valor), x.moeda)} · de {dataCurta(x.inicio)} a {dataCurta(x.pausado_em!)}</span>
                      {!so && <span className="cont-acoes">
                        <button className="wa-link" disabled={ocupado} onClick={() => acao({ acao: 'cont_rec_pausar', id: x.id, pausar: false }, 'Retomado a partir de hoje.')}>Retomar</button>
                        <button className="wa-link cont-apagar" disabled={ocupado} onClick={() => { if (confirmarSimples('Apagar esse custo e tudo o que ele somou?')) acao({ acao: 'cont_rec_apagar', id: x.id }, 'Apagado.'); }}>Apagar</button>
                      </span>}
                    </li>
                  ))}
                </ul>
              </details>
            )}

            <h3 className="com2-titulo">Compras lançadas</h3>
            {!r.gastos.length ? <div className="mel-vazio">Nenhuma compra lançada ainda.</div> : (
              <div className="fin-tabela-rolagem">
                <table className="adm-tabela">
                  <thead><tr><th>Data</th><th>Tipo</th><th>Unidades</th><th>Valor</th><th>Cada</th><th>Nomes</th><th /></tr></thead>
                  <tbody>
                    {r.gastos.map((g) => (
                      <tr key={g.id}>
                        <td>{dataCurta(g.dia)}</td><td>{NOME_GASTO[g.tipo]}</td><td>{g.unidades}</td><td>{din(Number(g.valor))}</td>
                        <td>{g.unidades ? din(Number(g.valor) / g.unidades) : '–'}</td><td>{g.nomes || '–'}</td>
                        <td>{!so && <button className="wa-link cont-apagar" disabled={ocupado} onClick={() => { if (confirmarSimples('Apagar essa compra?')) acao({ acao: 'cont_gasto_apagar', id: g.id }, 'Compra apagada.'); }}>Apagar</button>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/* ===== Painel ===== */

/* ===================== Central: saúde, sem resposta, busca, ficha, travados, anúncios, notificações ===================== */
const CENTRAL_URL = API.replace(/\/painel\/?$/, '/central');
const WEBHOOK_URL = API.replace(/\/painel\/?$/, '/webhook-whatsapp');

type AlertaSaude = { id: string; nivel: 'critico' | 'atencao' | 'info'; titulo: string; texto: string; aba?: string };

/* 1) Alertas de saúde no topo: IA sem crédito, token vencido, saldo do fornecedor, envios falhando */
function FaixaSaude({ senha, onIr }: { senha: string; onIr: (destino: string) => void }) {
  const [alertas, setAlertas] = useState<AlertaSaude[]>([]);
  // Aviso fechado fica escondido por 24 horas neste aparelho (se o problema continuar, volta depois)
  const [fechados, setFechados] = useState<Record<string, number>>(() => {
    try { return JSON.parse(localStorage.getItem('saude_fechados') ?? '{}') as Record<string, number>; } catch { return {}; }
  });
  const fechar = (id: string) => setFechados((f) => {
    const n = { ...f, [id]: Date.now() };
    try { localStorage.setItem('saude_fechados', JSON.stringify(n)); } catch { /* sem armazenamento */ }
    return n;
  });
  useEffect(() => {
    let vivo = true;
    const ler = () => chamar<{ alertas: AlertaSaude[] }>(senha, { acao: 'saude' }, CENTRAL_URL)
      .then((r) => { if (vivo) setAlertas(r.alertas ?? []); }).catch(() => null);
    ler();
    const t = setInterval(() => { if (!document.hidden) ler(); }, 120_000);
    return () => { vivo = false; clearInterval(t); };
  }, [senha]);
  const [aberto, setAberto] = useState(false);
  const mostrar = alertas.filter((a) => !fechados[a.id] || Date.now() - fechados[a.id] > 24 * 3600_000);
  if (!mostrar.length) return null;
  // Com mais de um aviso, fica um resumo compacto que abre ao tocar (não cobre a tela)
  const pior = mostrar.find((a) => a.nivel === 'critico') ?? mostrar.find((a) => a.nivel === 'atencao') ?? mostrar[0];
  if (mostrar.length > 1 && !aberto) {
    return (
      <div className="sau-faixas">
        <button type="button" className={`sau-resumo ${pior.nivel}`} onClick={() => setAberto(true)}>
          <span className="sau-icone" aria-hidden="true">{pior.nivel === 'critico' ? '⛔' : pior.nivel === 'atencao' ? '⚠️' : 'ℹ️'}</span>
          <span className="sau-resumo-txt"><b>{mostrar.length} avisos</b><small>{pior.titulo}</small></span>
          <i aria-hidden="true">Ver</i>
        </button>
      </div>
    );
  }
  return (
    <div className="sau-faixas">
      {mostrar.length > 1 && <button type="button" className="sau-recolher" onClick={() => setAberto(false)}>Recolher avisos</button>}
      {mostrar.map((a) => (
        <div key={a.id} className={`sau-faixa ${a.nivel}`} role={a.nivel === 'critico' ? 'alert' : 'status'}>
          <span className="sau-icone" aria-hidden="true">{a.nivel === 'critico' ? '⛔' : a.nivel === 'atencao' ? '⚠️' : 'ℹ️'}</span>
          <div className="sau-texto"><b>{a.titulo}</b><span>{a.texto}</span></div>
          {a.aba && <button className="wa-link" onClick={() => onIr(a.aba!)}>{a.aba === 'semresposta' ? 'Ver quem' : 'Resolver'}</button>}
          <button className="sau-fechar" aria-label="Fechar aviso" title="Fechar (some por 24 horas)" onClick={() => fechar(a.id)}>✕</button>
        </div>
      ))}
    </div>
  );
}

/* 2) Clientes que ficaram sem resposta */
type SemResposta = { tel: string; nome: string | null; instagram: string | null; numero_id: string | null; ultima: string; ultima_em: string; ia_pausada: boolean; motivo: string | null };
function motivoSemResposta(m: string | null, pausada: boolean) {
  if (pausada) return 'IA pausada nesta conversa';
  if (!m) return 'Sem registro do motivo';
  if (/^Erro da IA/.test(m)) return /credit|quota/i.test(m) ? 'A IA estava sem créditos' : 'A IA deu erro';
  if (/limite_hora/.test(m)) return 'Passou do limite de respostas por hora';
  if (/limite_dia/.test(m)) return 'Passou do limite de respostas do dia';
  if (/ia_pausada/.test(m)) return 'A IA estava pausada';
  if (/contato_antigo/.test(m)) return 'Contato antigo (a IA não atende)';
  if (/mensagem_antiga/.test(m)) return 'A mensagem chegou atrasada';
  return m;
}
function ModalSemResposta({ senha, onFechar, onAbrirConversa }: { senha: string; onFechar: () => void; onAbrirConversa: (tel: string) => void }) {
  const papel = usePapel();
  const [lista, setLista] = useState<SemResposta[] | null>(null);
  const [horas, setHoras] = useState(48);
  const [feitos, setFeitos] = useState<Record<string, boolean>>({});
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState('');
  const carregar = useCallback(() => {
    chamar<{ lista: SemResposta[] }>(senha, { acao: 'sem_resposta', horas }, CENTRAL_URL).then((r) => setLista(r.lista)).catch((e) => setMsg((e as Error).message));
  }, [senha, horas]);
  useEffect(() => { carregar(); }, [carregar]);
  async function responder(tels: string[]) {
    if (!tels.length) return;
    setOcupado(true); setMsg('');
    try {
      await chamar(senha, { acao: 'responder', tels }, WEBHOOK_URL);
      setFeitos((f) => { const n = { ...f }; tels.forEach((t) => { n[t] = true; }); return n; });
      setMsg(tels.length === 1 ? 'A IA está respondendo. Em alguns segundos a resposta aparece no chat.' : `A IA está respondendo ${tels.length} clientes, um de cada vez.`);
      setTimeout(carregar, 25_000);
    } catch (e) { setMsg((e as Error).message); } finally { setOcupado(false); }
  }
  const ativos = (lista ?? []).filter((x) => !x.ia_pausada && !feitos[x.tel]);
  const so = papel === 'espectador';
  return (
    <div className="wa-modal-fundo" onClick={onFechar}>
      <div className="wa-modal sr-modal" onClick={(e) => e.stopPropagation()}>
        <div className="wa-modal-topo"><b>Sem resposta</b><button className="wa-modal-x" onClick={onFechar} aria-label="Fechar">✕</button></div>
        <div className="wa-modal-corpo">
          <p className="dsp-nota">Clientes cuja última mensagem ficou sem resposta há mais de 5 minutos. A IA responde lendo a conversa inteira, como se tivesse acabado de chegar.</p>
          <div className="mel-filtros">
            {[6, 24, 48].map((h) => <button key={h} className={`wa-chip ${horas === h ? 'ativo' : ''}`} onClick={() => setHoras(h)}>Últimas {h} h</button>)}
            {!so && ativos.length > 1 && <button className="wa-botao-pri" disabled={ocupado} onClick={() => responder(ativos.map((x) => x.tel))}>🤖 IA responder todos ({ativos.length})</button>}
          </div>
          {msg && <div className="wa-prompt-msg">{msg}</div>}
          {!lista ? <div className="wa-carregando">Carregando…</div> : !lista.length ? <div className="mel-vazio">Ninguém sem resposta. 🎉</div> : (
            <ul className="sr-lista">
              {lista.map((x) => (
                <li key={x.tel} className={`sr-item ${feitos[x.tel] ? 'feito' : ''}`}>
                  <div className="sr-corpo">
                    <b>{x.nome ?? formatarTel(x.tel)}{x.instagram && <i className="wa-tag-ig">@{x.instagram}</i>}</b>
                    <span className="sr-msg">“{previaTexto(x.ultima)}”</span>
                    <small>{quando(x.ultima_em)} · {motivoSemResposta(x.motivo, x.ia_pausada)}</small>
                  </div>
                  <div className="sr-botoes">
                    <button className="wa-botao-sec" onClick={() => { onAbrirConversa(x.tel); onFechar(); }}>💬 Abrir</button>
                    {!so && !x.ia_pausada && <button className="wa-botao" disabled={ocupado || feitos[x.tel]} onClick={() => responder([x.tel])}>{feitos[x.tel] ? 'Respondendo…' : '🤖 IA responder'}</button>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

/* 6) Busca única: código IN..., telefone, @ ou nome em tudo */
type ResultadoBusca = {
  contatos?: { tel: string; nome: string | null; instagram: string | null; etapa: string | null }[];
  loja?: { id: number; codigo: string; status: string; valor: number; whatsapp: string; descricao: string; criado_em: string; teste: boolean }[];
  pedidos?: { id: number; codigo: string | null; status: string; valor: number | null; tel: string; pacote: string | null; criado_em: string }[];
  reposicoes?: { id: number; codigo: string | null; status: string; tel: string; pacote: string | null; criado_em: string }[];
};
function ModalBusca({ senha, onFechar, onAbrirConversa, onIr }: { senha: string; onFechar: () => void; onAbrirConversa: (tel: string) => void; onIr: (aba: Aba) => void }) {
  const [q, setQ] = useState('');
  const [r, setR] = useState<ResultadoBusca | null>(null);
  const [carregando, setCarregando] = useState(false);
  useEffect(() => {
    if (q.trim().length < 2) { setR(null); return; }
    let vivo = true;
    setCarregando(true);
    const t = setTimeout(() => {
      chamar<ResultadoBusca>(senha, { acao: 'busca', q }, CENTRAL_URL)
        .then((x) => { if (vivo) setR(x); }).catch(() => null).finally(() => { if (vivo) setCarregando(false); });
    }, 350);
    return () => { vivo = false; clearTimeout(t); };
  }, [q, senha]);
  const abrir = (tel: string) => { onAbrirConversa(tel); onFechar(); };
  const vazio = r && !(r.contatos?.length || r.loja?.length || r.pedidos?.length || r.reposicoes?.length);
  return (
    <div className="wa-modal-fundo bus-fundo" onClick={onFechar}>
      <div className="wa-modal bus-modal" onClick={(e) => e.stopPropagation()}>
        <div className="bus-campo">
          <IconeBusca />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Código do pedido (IN...), telefone, @ ou nome" aria-label="Buscar em todo o painel" />
          <button className="wa-modal-x" onClick={onFechar} aria-label="Fechar">✕</button>
        </div>
        <div className="wa-modal-corpo bus-corpo">
          {q.trim().length < 2 && <p className="dsp-nota">Procura em conversas, pedidos da loja, pedidos do WhatsApp (Aprovar) e reposições ao mesmo tempo. Também acha pelo número do pedido no fornecedor.</p>}
          {carregando && !r && <div className="wa-carregando">Buscando…</div>}
          {vazio && <div className="mel-vazio">Nada encontrado.</div>}
          {!!r?.contatos?.length && (
            <section><h4>Conversas</h4>
              {r.contatos.map((c) => (
                <button key={c.tel} className="bus-item" onClick={() => abrir(c.tel)}>
                  <b>{c.nome ?? formatarTel(c.tel)}</b>{c.instagram && <i className="wa-tag-ig">@{c.instagram}</i>}
                  <small>{formatarTel(c.tel)}{c.etapa ? ` · ${etapaInfo(c.etapa as EtapaId).nome}` : ''}</small>
                </button>
              ))}
            </section>
          )}
          {!!r?.loja?.length && (
            <section><h4>Pedidos da loja</h4>
              {r.loja.map((p) => (
                <div key={p.id} className="bus-item">
                  <b>{p.codigo}</b>{p.teste && <span className="loja-teste">TESTE</span>}
                  <small>{STATUS_LOJA.find((s) => s.id === p.status)?.nome ?? p.status} · {din(Number(p.valor))} · {p.descricao} · {quando(p.criado_em)}</small>
                  <span className="bus-acoes">
                    <button className="wa-link" onClick={() => abrir(p.whatsapp)}>Abrir chat</button>
                    <button className="wa-link" onClick={() => { onIr('loja'); onFechar(); }}>Ir para a Loja</button>
                  </span>
                </div>
              ))}
            </section>
          )}
          {!!r?.pedidos?.length && (
            <section><h4>Pedidos em Aprovar</h4>
              {r.pedidos.map((p) => (
                <div key={p.id} className="bus-item">
                  <b>{p.codigo ?? `#${p.id}`}</b>
                  <small>{STATUS_FORN[p.status]?.nome ?? p.status} · {p.pacote ?? 'Pedido'}{p.valor ? ` · ${din(Number(p.valor))}` : ''} · {quando(p.criado_em)}</small>
                  <span className="bus-acoes">
                    <button className="wa-link" onClick={() => abrir(p.tel)}>Abrir chat</button>
                    <button className="wa-link" onClick={() => { onIr('aprovar'); onFechar(); }}>Ir para Aprovar</button>
                  </span>
                </div>
              ))}
            </section>
          )}
          {!!r?.reposicoes?.length && (
            <section><h4>Reposições</h4>
              {r.reposicoes.map((p) => (
                <div key={p.id} className="bus-item">
                  <b>{p.codigo ?? `Reposição ${p.id}`}</b>
                  <small>{STATUS_REPO[p.status as Reposicao['status']] ?? p.status} · {p.pacote ?? ''} · {quando(p.criado_em)}</small>
                  <span className="bus-acoes"><button className="wa-link" onClick={() => abrir(p.tel)}>Abrir chat</button></span>
                </div>
              ))}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

/* 7) Ficha do cliente no chat */
type Ficha = { compras: number; total: number; primeira_compra: string | null; ultima_compra: string | null; ultimo_pacote: string | null; loja: number; chegou_em: string | null; mensagens: number; reposicoes: number; origem_lead: string | null };
function FichaCliente({ senha, tel }: { senha: string; tel: string }) {
  const [f, setF] = useState<Ficha | null>(null);
  useEffect(() => {
    let vivo = true;
    setF(null);
    chamar<Ficha>(senha, { acao: 'ficha', tel }, CENTRAL_URL).then((x) => { if (vivo) setF(x); }).catch(() => null);
    return () => { vivo = false; };
  }, [senha, tel]);
  if (!f) return null;
  const dias = (iso: string | null) => (iso ? Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400_000)) : null);
  const semComprar = dias(f.ultima_compra);
  const chegou = dias(f.chegou_em);
  return (
    <div className="fic-faixa" aria-label="Ficha do cliente">
      {f.compras > 0 ? (
        <>
          <span className="fic-item fic-total"><b>{din(Number(f.total))}</b> gastos</span>
          <span className="fic-item"><b>{f.compras}</b> {f.compras === 1 ? 'compra' : 'compras'}{f.compras ? ` · ticket ${din(Number(f.total) / f.compras)}` : ''}</span>
          {f.ultimo_pacote && <span className="fic-item">Último: <b>{String(f.ultimo_pacote).replace(/^Engajamento para post:\s*/, '')}</b></span>}
          {semComprar !== null && <span className={`fic-item ${semComprar >= 15 ? 'fic-alerta' : ''}`}>{semComprar === 0 ? 'Comprou hoje' : `${semComprar} ${semComprar === 1 ? 'dia' : 'dias'} sem comprar`}</span>}
        </>
      ) : (
        <span className="fic-item fic-lead">Ainda não comprou</span>
      )}
      {chegou !== null && <span className="fic-item">Chegou {chegou === 0 ? 'hoje' : `há ${chegou} ${chegou === 1 ? 'dia' : 'dias'}`}{f.origem_lead ? ` · ${f.origem_lead === 'anuncio' ? 'anúncio' : f.origem_lead}` : ''}</span>}
      {f.reposicoes > 0 && <span className="fic-item fic-alerta">{f.reposicoes} {f.reposicoes === 1 ? 'reposição' : 'reposições'}</span>}
    </div>
  );
}

/* 5) Pedidos travados esperando o cliente corrigir o link */
type Travado = { id: number; tel: string; nome: string | null; codigo: string | null; pacote: string | null; link: string | null; criado_em: string; motivo: string; loja: boolean; correcoes: number };
function PedidosTravados({ senha, onErro, onAbrirConversa, onContagem }: { senha: string; onErro: (e: unknown) => void; onAbrirConversa: (tel: string) => void; onContagem?: (n: number) => void }) {
  const papel = usePapel();
  const [horas, setHoras] = useState(0);
  const [lista, setLista] = useState<Travado[] | null>(null);
  const [cobrados, setCobrados] = useState<Record<number, string>>({});
  const [ocupado, setOcupado] = useState<number | null>(null);
  const carregar = useCallback(async () => {
    try {
      const r = await chamar<{ lista: Travado[] }>(senha, { acao: 'travados', horas }, CENTRAL_URL);
      setLista(r.lista);
      onContagem?.(r.lista.length);
    } catch (e) { onErro(e); }
  }, [senha, horas, onErro, onContagem]);
  useEffect(() => { carregar(); }, [carregar]);
  async function cobrar(p: Travado) {
    setOcupado(p.id);
    const texto = p.loja && p.codigo
      ? `Oi${p.nome ? `, ${p.nome.split(' ')[0]}` : ''}! Seu pedido ${p.codigo} está pago, mas ainda não conseguimos enviar porque o link não está certo. Toque aqui, coloque o link correto e ele já começa: https://innersocial.com.br/?pedido=${p.codigo}`
      : `Oi${p.nome ? `, ${p.nome.split(' ')[0]}` : ''}! Seu pedido${p.pacote ? ` (${p.pacote})` : ''} está pago, só falta o link certo da publicação para começar. Pode me mandar aqui?`;
    try {
      await chamar(senha, { acao: 'enviar', tel: p.tel, texto });
      setCobrados((c) => ({ ...c, [p.id]: 'Mensagem enviada.' }));
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401) onErro(e);
      else setCobrados((c) => ({ ...c, [p.id]: `Não foi: ${err.message}. Se passou de 24 horas sem conversa, abra o chat e mande um modelo.` }));
    } finally { setOcupado(null); }
  }
  return (
    <>
      <div className="mel-filtros">
        {[0, 1, 2, 6, 24].map((h) => <button key={h} className={`wa-chip ${horas === h ? 'ativo' : ''}`} onClick={() => setHoras(h)}>{h ? `Há mais de ${h} h` : 'Todos'}</button>)}
        <button className="wa-link" onClick={carregar}>Atualizar</button>
      </div>
      <p className="dsp-nota">Pedidos pagos que só esperam o cliente mandar o link certo. Não precisa aprovar nem recusar: a IA já pediu o link e, quando o cliente mandar, o pedido é conferido e sai sozinho. “Cobrar” manda um lembrete pelo WhatsApp.</p>
      {!lista ? <div className="wa-carregando">Carregando…</div> : !lista.length ? <div className="mel-vazio">Nenhum pedido travado por link. 🎉</div> : lista.map((p) => (
        <div key={p.id} className="repo-cartao aberta">
          <div className="repo-topo">
            <div><b>{p.nome ?? formatarTel(p.tel)}</b><small> · pago {quando(p.criado_em)}</small></div>
            <span className="repo-status aberta">{p.loja ? 'Loja' : 'WhatsApp'}</span>
          </div>
          <div className="repo-linha"><span>Pedido</span><b>{p.codigo ?? `#${p.id}`}</b>{p.pacote && <em>{p.pacote}</em>}</div>
          <div className="repo-linha"><span>Link</span>{p.link && /^https?:/.test(p.link) ? <a href={p.link} target="_blank" rel="noreferrer">{p.link}</a> : <b>{p.link || 'sem link'}</b>}</div>
          <div className="repo-linha"><span>Problema</span><em>{p.motivo}</em>{p.correcoes > 0 && <small> · tentou corrigir {p.correcoes}x</small>}</div>
          {cobrados[p.id] && <small className="repo-refill">{cobrados[p.id]}</small>}
          <div className="repo-botoes">
            <button className="wa-botao-sec" onClick={() => onAbrirConversa(p.tel)}>💬 Abrir chat</button>
            {papel !== 'espectador' && <button className="wa-botao" disabled={ocupado === p.id} onClick={() => cobrar(p)}>{ocupado === p.id ? 'Enviando…' : '📣 Cobrar no WhatsApp'}</button>}
          </div>
        </div>
      ))}
    </>
  );
}

/* 9) Gasto com anúncios automático pela API do Meta Ads */
function ConfigAnuncios({ senha, onErro }: { senha: string; onErro: (e: unknown) => void }) {
  const papel = usePapel();
  const [cfg, setCfg] = useState<{ conta: string; tem_token: boolean; sync: { em: string; desde: string; ate: string; total: number; dias: number } | null } | null>(null);
  const [token, setToken] = useState('');
  const [conta, setConta] = useState('');
  const [contas, setContas] = useState<{ id: string; nome: string; moeda: string; ativa: boolean }[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const ler = useCallback(() => {
    chamar<NonNullable<typeof cfg>>(senha, { acao: 'ads_config' }, CENTRAL_URL).then((r) => { setCfg(r); setConta(r.conta); }).catch(onErro);
  }, [senha, onErro]);
  useEffect(() => { ler(); }, [ler]);
  async function buscarContas() {
    setOcupado(true); setMsg(null);
    try {
      const r = await chamar<{ contas: typeof contas }>(senha, { acao: 'ads_contas', token }, CENTRAL_URL);
      setContas(r.contas);
      if (r.contas.length === 1) setConta(r.contas[0].id);
      if (!r.contas.length) setMsg({ tipo: 'erro', texto: 'Esse token não enxerga nenhuma conta de anúncios. Digite o ID da conta (act_...) abaixo.' });
    } catch (e) { setMsg({ tipo: 'erro', texto: (e as Error).message }); } finally { setOcupado(false); }
  }
  async function salvar() {
    setOcupado(true); setMsg(null);
    try {
      const r = await chamar<{ ok: boolean; erro?: string; dias?: number; total?: number }>(senha, { acao: 'ads_salvar', token, conta }, CENTRAL_URL);
      setMsg(r.ok ? { tipo: 'ok', texto: `Conectado. ${r.dias ?? 0} dias puxados, ${din(Number(r.total ?? 0))} de gasto.` } : { tipo: 'erro', texto: r.erro ?? 'Não deu certo.' });
      setToken('');
      ler();
    } catch (e) { setMsg({ tipo: 'erro', texto: (e as Error).message }); } finally { setOcupado(false); }
  }
  async function sincronizar() {
    setOcupado(true); setMsg(null);
    try {
      const r = await chamar<{ ok: boolean; erro?: string; dias?: number; total?: number }>(senha, { acao: 'ads_sincronizar', dias: 30 }, CENTRAL_URL);
      setMsg(r.ok ? { tipo: 'ok', texto: `Atualizado: ${r.dias ?? 0} dias, ${din(Number(r.total ?? 0))}.` } : { tipo: 'erro', texto: r.erro ?? 'Não deu certo.' });
      ler();
    } catch (e) { setMsg({ tipo: 'erro', texto: (e as Error).message }); } finally { setOcupado(false); }
  }
  if (!cfg) return null;
  const dono = papel === 'dono';
  return (
    <section className="adm-bloco">
      <h3>Gasto com anúncios automático (Meta Ads)</h3>
      <p className="dsp-nota">
        Puxa o gasto de cada dia direto da conta de anúncios, a cada 3 horas, e lança em ROI por número. Assim o CAC, o custo por lead e o lucro depois dos anúncios ficam certos sem lançar à mão.
        Os dias que você já lançou à mão não são mexidos.
      </p>
      {cfg.conta && cfg.sync && (
        <p className="dsp-nota"><b>Conectado em {cfg.conta}.</b> Última atualização {quando(cfg.sync.em)}: {cfg.sync.dias} dias de {dataCurta(cfg.sync.desde)} a {dataCurta(cfg.sync.ate)}, {din(Number(cfg.sync.total))}.</p>
      )}
      {dono && (
        <div className="adm-campos">
          <label><span>Token da Meta com permissão ads_read {cfg.tem_token ? '(já tem um salvo; deixe vazio para manter)' : ''}</span>
            <input value={token} onChange={(e) => setToken(e.target.value)} placeholder="EAA..." />
          </label>
          <div className="wa-prompt-acoes"><button className="wa-botao-sec" disabled={ocupado || (!token && !cfg.tem_token)} onClick={buscarContas}>Buscar minhas contas de anúncios</button></div>
          {contas.length > 0 && (
            <label><span>Conta de anúncios</span>
              <select value={conta} onChange={(e) => setConta(e.target.value)}>
                <option value="">Escolha</option>
                {contas.map((c) => <option key={c.id} value={c.id}>{c.nome} ({c.id}){c.ativa ? '' : ' · inativa'}</option>)}
              </select>
            </label>
          )}
          <label><span>ID da conta de anúncios</span><input value={conta} onChange={(e) => setConta(e.target.value)} placeholder="act_1234567890" /></label>
        </div>
      )}
      {msg && <div className={`wa-prompt-msg ${msg.tipo}`}>{msg.texto}</div>}
      <div className="wa-prompt-acoes">
        {dono && <button className="wa-botao-pri" disabled={ocupado || !conta || (!token && !cfg.tem_token)} onClick={salvar}>{ocupado ? 'Conectando…' : 'Salvar e puxar os últimos 30 dias'}</button>}
        {cfg.conta && <button className="wa-botao-sec" disabled={ocupado} onClick={sincronizar}>Atualizar agora</button>}
      </div>
    </section>
  );
}

/* 10) Notificações no celular (PWA + push) */
function base64ParaBytes(b64: string) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const bin = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function Notificacoes({ senha }: { senha: string }) {
  const [estado, setEstado] = useState<'carregando' | 'sem_suporte' | 'ios_instalar' | 'desligado' | 'ligado' | 'bloqueado'>('carregando');
  const [msg, setMsg] = useState('');
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    (async () => {
      const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
      const instalado = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) { setEstado(ios && !instalado ? 'ios_instalar' : 'sem_suporte'); return; }
      if (Notification.permission === 'denied') { setEstado('bloqueado'); return; }
      try {
        const reg = await navigator.serviceWorker.getRegistration('/acessochat');
        const sub = reg ? await reg.pushManager.getSubscription() : null;
        setEstado(sub ? 'ligado' : 'desligado');
      } catch { setEstado('desligado'); }
    })();
  }, []);
  async function ligar() {
    setOcupado(true); setMsg('');
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { setEstado(perm === 'denied' ? 'bloqueado' : 'desligado'); return; }
      const reg = await navigator.serviceWorker.register('/painel-sw.js', { scope: '/acessochat' });
      await navigator.serviceWorker.ready;
      const { chave } = await chamar<{ chave: string }>(senha, { acao: 'push_chave' }, CENTRAL_URL);
      const sub = (await reg.pushManager.getSubscription()) ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64ParaBytes(chave) });
      await chamar(senha, { acao: 'push_inscrever', inscricao: sub.toJSON() }, CENTRAL_URL);
      await chamar(senha, { acao: 'push_testar' }, CENTRAL_URL);
      setEstado('ligado');
      setMsg('Pronto. Mandamos uma notificação de teste.');
    } catch (e) { setMsg(`Não deu: ${(e as Error).message}`); } finally { setOcupado(false); }
  }
  async function desligar() {
    setOcupado(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration('/acessochat');
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub) { await chamar(senha, { acao: 'push_remover', endpoint: sub.endpoint }, CENTRAL_URL).catch(() => null); await sub.unsubscribe(); }
      setEstado('desligado');
    } finally { setOcupado(false); }
  }
  return (
    <section className="adm-bloco">
      <h3>Notificações neste aparelho</h3>
      <p className="dsp-nota">Avisa no celular ou no computador quando chega uma prioridade, uma reposição, um pedido para aprovar, uma venda na loja ou um alerta grave (IA sem crédito, token vencido, saldo do fornecedor). Ligue em cada aparelho que quiser receber.</p>
      {estado === 'ios_instalar' && <p className="dsp-nota com-aviso-gasto">No iPhone, primeiro instale o painel: no Safari toque em Compartilhar e depois em “Adicionar à Tela de Início”. Abra pelo ícone e volte aqui para ligar.</p>}
      {estado === 'sem_suporte' && <p className="dsp-nota">Este navegador não aceita notificações.</p>}
      {estado === 'bloqueado' && <p className="dsp-nota com-aviso-gasto">As notificações estão bloqueadas para este site. Libere nas configurações do navegador e tente de novo.</p>}
      {msg && <div className="wa-prompt-msg">{msg}</div>}
      <div className="wa-prompt-acoes">
        {estado === 'desligado' && <button className="wa-botao-pri" disabled={ocupado} onClick={ligar}>{ocupado ? 'Ligando…' : '🔔 Ligar notificações'}</button>}
        {estado === 'ligado' && <>
          <span className="sau-ok">🔔 Ligadas neste aparelho</span>
          <button className="wa-botao-sec" disabled={ocupado} onClick={() => chamar(senha, { acao: 'push_testar' }, CENTRAL_URL).then(() => setMsg('Teste enviado.')).catch((e) => setMsg((e as Error).message))}>Mandar teste</button>
          <button className="wa-link" disabled={ocupado} onClick={desligar}>Desligar</button>
        </>}
      </div>
    </section>
  );
}

/* ===== Gráficos simples (SVG, uma série, com dica ao passar o dedo/mouse) ===== */
type PontoGrafico = { rotulo: string; valor: number; dica?: string; destaque?: boolean };
function GraficoColunas({ pontos, formato, altura = 170, cor = 'var(--gr-cor)' }: { pontos: PontoGrafico[]; formato: (v: number) => string; altura?: number; cor?: string }) {
  const [sel, setSel] = useState<number | null>(null);
  if (!pontos.length) return <div className="mel-vazio">Sem dados no período.</div>;
  const larg = 640;
  const topo = 18, base = 22;
  const max = Math.max(1, ...pontos.map((p) => p.valor));
  const passo = larg / pontos.length;
  const barra = Math.max(3, Math.min(34, passo - 4));
  const h = altura - topo - base;
  const cada = Math.ceil(pontos.length / 10);
  const s = sel !== null ? pontos[sel] : null;
  return (
    <div className="gr-caixa">
      <svg viewBox={`0 0 ${larg} ${altura}`} className="gr-svg" role="img" onMouseLeave={() => setSel(null)}>
        <line x1={0} x2={larg} y1={topo + h} y2={topo + h} className="gr-eixo" />
        <line x1={0} x2={larg} y1={topo} y2={topo} className="gr-grade" />
        <text x={2} y={topo - 5} className="gr-txt">{formato(max)}</text>
        {pontos.map((p, i) => {
          const bh = (p.valor / max) * h;
          const x = i * passo + (passo - barra) / 2;
          return (
            <g key={i} onMouseEnter={() => setSel(i)} onClick={() => setSel(i)}>
              <rect x={i * passo} y={topo} width={passo} height={h + base} fill="transparent" />
              {p.valor > 0 && <rect x={x} y={topo + h - Math.max(bh, 2)} width={barra} height={Math.max(bh, 2)} rx={Math.min(4, barra / 2)} fill={cor} opacity={sel === null || sel === i ? (p.destaque ? 1 : 0.85) : 0.35} />}
              {(i % cada === 0 || i === pontos.length - 1) && <text x={i * passo + passo / 2} y={altura - 6} textAnchor="middle" className="gr-txt">{p.rotulo}</text>}
            </g>
          );
        })}
      </svg>
      <div className="gr-dica">{s ? <><b>{s.rotulo}</b> {formato(s.valor)}{s.dica ? ` · ${s.dica}` : ''}</> : <span>Passe o mouse ou toque numa barra para ver o valor</span>}</div>
    </div>
  );
}
function BarrasHorizontais({ itens, formato }: { itens: { nome: string; valor: number; extra?: string; cor?: string }[]; formato: (v: number) => string }) {
  const max = Math.max(1, ...itens.map((i) => i.valor));
  return (
    <div className="grh">
      {itens.map((i) => (
        <div key={i.nome} className="grh-linha">
          <span className="grh-nome">{i.nome}</span>
          <div className="grh-trilho"><i style={{ width: `${(i.valor / max) * 100}%`, background: i.cor ?? 'var(--gr-cor)' }} /></div>
          <span className="grh-valor"><b>{formato(i.valor)}</b>{i.extra ? <small> {i.extra}</small> : null}</span>
        </div>
      ))}
    </div>
  );
}

export default function PainelPage() {
  const [senha, setSenha] = useState('');
  const [papel, setPapel] = useState<Papel | null>(null);
  const [pronto, setPronto] = useState(false);
  const [erroLogin, setErroLogin] = useState('');
  const [aba, setAba] = useState<Aba>('conversas');
  const [telDisparo, setTelDisparo] = useState<string | null>(null);

  const [conversas, setConversas] = useState<Conversa[]>([]);
  const [busca, setBusca] = useState('');
  const [filtroEtapa, setFiltroEtapa] = useState<EtapaId | null>(null);
  const [soNaoLidas, setSoNaoLidas] = useState(false);
  const [soPrioridade, setSoPrioridade] = useState(false);
  const [aberta, setAberta] = useState<string | null>(null);

  const [mensagens, setMensagens] = useState<Mensagem[]>([]);
  // Qual IA respondeu cada mensagem (só aparece aqui no painel)
  const [marcasIA, setMarcasIA] = useState<Record<number, { chave: string | null; modelo: string | null }>>({});
  const marcasPedidas = useRef<Set<number>>(new Set());
  const [pausa, setPausa] = useState<{ ia_pausada: boolean; pausa_ate: string | null }>({ ia_pausada: false, pausa_ate: null });
  // Pausa com tempo (30 min, 2 h...): o fim vem da central; 'manual' = até retomar
  const [pausaAte, setPausaAte] = useState<string | null>(null);
  const [menuPausa, setMenuPausa] = useState(false);
  const [verSemResposta, setVerSemResposta] = useState(false);
  const [verBusca, setVerBusca] = useState(false);
  // Texto do campo de mensagem: fica só no campo e numa ref, para digitar não redesenhar o painel inteiro.
  // O estado guarda apenas um resumo (vazio, comando "/" de resposta rápida ou "tem texto"),
  // que só muda em poucos momentos, então o React não refaz a tela a cada tecla.
  const textoRef = useRef('');
  const [texto, setTextoResumo] = useState('');
  const setTexto = useCallback((v: string) => {
    textoRef.current = v;
    const campo = campoRef.current;
    if (campo && campo.value !== v) campo.value = v;
    setTextoResumo(!v.trim() ? '' : v.startsWith('/') && !/\s/.test(v) ? v : '\u0001');
  }, []);
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState('');
  const [anexo, setAnexo] = useState<Anexo | null>(null);
  const [subindo, setSubindo] = useState(false);
  const [respostas, setRespostas] = useState<RespostaRapida[]>([]);
  const [menuRR, setMenuRR] = useState(false);
  const [gerenciarRR, setGerenciarRR] = useState(false);
  const [formatoAudio, setFormatoAudio] = useState<ReturnType<typeof formatoGravacao>>(null);
  const [gravandoDesde, setGravandoDesde] = useState<number | null>(null);
  const [segundosGravando, setSegundosGravando] = useState(0);
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [colunaAlvo, setColunaAlvo] = useState<EtapaId | null>(null);

  const fimRef = useRef<HTMLDivElement>(null);
  const campoRef = useRef<HTMLTextAreaElement>(null);
  const arquivoRef = useRef<HTMLInputElement>(null);
  const gravadorRef = useRef<{ rec: MediaRecorder; stream: MediaStream; partes: Blob[]; cancelar: boolean } | null>(null);
  const ultimoIdRef = useRef(0);
  const abertaRef = useRef<string | null>(null);
  // Etapas mudadas há pouco: protege da atualização automática até o servidor confirmar
  const etapasLocais = useRef<Record<string, { etapa: EtapaId; ate: number }>>({});

  function ajustarAltura(el: HTMLTextAreaElement | null) {
    if (!el) return;
    const antes = el.style.height;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
    // Só rola a conversa quando o campo muda de altura (rolar a cada tecla deixa a digitação lenta)
    if (el.style.height !== antes) fimRef.current?.scrollIntoView({ block: 'end' });
  }

  useEffect(() => {
    setSenha(lerSenha());
    setPronto(true);
    let meta = document.querySelector('meta[name="theme-color"]') as HTMLMetaElement | null;
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'theme-color';
      document.head.appendChild(meta);
    }
    const anterior = meta.content;
    meta.content = '#008069';
    return () => { if (meta) meta.content = anterior; };
  }, []);

  // App instalável (PWA): manifesto e ícone do painel
  useEffect(() => {
    const add = (rel: string, href: string) => {
      if (document.querySelector(`link[rel="${rel}"][href="${href}"]`)) return null;
      const l = document.createElement('link'); l.rel = rel; l.href = href; document.head.appendChild(l); return l;
    };
    const a = add('manifest', '/painel.webmanifest');
    const b = add('apple-touch-icon', '/painel-192.png');
    return () => { a?.remove(); b?.remove(); };
  }, []);

  /* Botão voltar do celular fecha a conversa */
  const abrirConversa = useCallback((tel: string) => {
    setAba('conversas');
    if (ehCelular()) {
      try { history.pushState({ conversa: tel }, ''); } catch { /* ignora */ }
    }
    setAberta(tel);
  }, []);

  useEffect(() => {
    if (!senha || !aberta || !pausa.ia_pausada) { setPausaAte(null); return; }
    let vivo = true;
    chamar<{ pausa_ate: string | null }>(senha, { acao: 'pausa', tel: aberta }, CENTRAL_URL)
      .then((r) => { if (vivo) setPausaAte(r.pausa_ate); }).catch(() => null);
    return () => { vivo = false; };
  }, [senha, aberta, pausa.ia_pausada]);

  const fecharConversa = useCallback(() => {
    if (history.state?.conversa) history.back();
    else setAberta(null);
  }, []);

  useEffect(() => {
    const aoVoltar = () => setAberta(null);
    window.addEventListener('popstate', aoVoltar);
    return () => window.removeEventListener('popstate', aoVoltar);
  }, []);

  const sair = useCallback((msg = '') => {
    salvarSenha('');
    setSenha('');
    setPapel(null);
    setErroLogin(msg);
    setConversas([]);
    setAberta(null);
  }, []);

  const tratarErro = useCallback(
    (e: unknown) => {
      const err = e as Error & { status?: number };
      if (err.status === 401) sair('Senha incorreta.');
      else setAviso(err.message);
    },
    [sair]
  );

  /* Pedidos da loja que pedem ação (Pix para conferir ou pedido pago para lançar) */
  const [pedidosLoja, setPedidosLoja] = useState(0);
  useEffect(() => {
    if (!senha) return;
    const ler = () => chamar<{ contagem: Record<string, number> }>(senha, { acao: 'admin_pedidos', status: 'nenhum' }, LOJA_URL)
      .then((r) => setPedidosLoja((r.contagem.aguardando_pagamento ?? 0) + (r.contagem.pago ?? 0))).catch(() => {});
    ler();
    const t = setInterval(() => { if (!document.hidden) ler(); }, 60_000);
    return () => clearInterval(t);
  }, [senha, aba]);

  /* Pedidos esperando aprovação para o fornecedor */
  const [pedidosAprovar, setPedidosAprovar] = useState(0);
  useEffect(() => {
    if (!senha) return;
    const ler = () => chamar<{ aguardando: number }>(senha, { acao: 'contagem' }, FORNECEDOR_URL)
      .then((r) => setPedidosAprovar(r.aguardando ?? 0)).catch(() => {});
    ler();
    const t = setInterval(() => { if (!document.hidden) ler(); }, 60_000);
    return () => clearInterval(t);
  }, [senha, aba]);

  /* Quanto cada lead já comprou (valor da conversão aprovado + loja) */
  const [comprasLead, setComprasLead] = useState<ComprasLead>({});
  useEffect(() => {
    if (!senha) return;
    const h = new Date().toLocaleDateString('en-CA', { timeZone: TZ });
    const ler = () => chamar<DadosCom>(senha, { acao: 'comercial', inicio: h, fim: h }).then((r) => setComprasLead(r.compras_lead ?? {})).catch(() => {});
    ler();
    const t = setInterval(() => { if (!document.hidden) ler(); }, 120_000);
    return () => clearInterval(t);
  }, [senha, aba]);

  /* Descobre o nível de acesso pela senha */
  useEffect(() => {
    if (!senha) return;
    chamar<{ papel: Papel }>(senha, { acao: 'eu' }).then((r) => setPapel(r.papel)).catch((e) => {
      if ((e as { status?: number }).status === 401) sair('Senha incorreta.');
    });
  }, [senha, sair]);

  /* Números conectados (só mostra selo quando houver mais de um) */
  const [numeros, setNumeros] = useState<NumeroConta[]>([]);
  useEffect(() => {
    if (!senha) return;
    const ler = () => chamar<{ numeros: NumeroConta[] }>(senha, { acao: 'numeros' }).then((r) => setNumeros(r.numeros)).catch(() => {});
    ler();
    const t = setInterval(() => { if (!document.hidden) ler(); }, 60_000);
    return () => clearInterval(t);
  }, [senha, aba]);
  const variosNumeros = numeros.length > 1;
  const [alertaFechado, setAlertaFechado] = useState<Record<string, string | null | undefined>>({});
  const numeroDe = (c: Conversa) => numeros.find((n) => n.phone_number_id === c.numero_id) ?? numeros[0];

  /* Lista de conversas, atualiza a cada 4s */
  const carregarConversas = useCallback(async () => {
    if (!senha) return;
    try {
      const r = await chamar<{ conversas: Conversa[] }>(senha, { acao: 'conversas' });
      const agora = Date.now();
      setConversas(
        r.conversas.map((c) => {
          const local = etapasLocais.current[c.tel];
          if (local && local.ate > agora && local.etapa !== c.etapa) return { ...c, etapa: local.etapa };
          return c;
        })
      );
      setErroLogin('');
      salvarSenha(senha);
    } catch (e) {
      tratarErro(e);
    }
  }, [senha, tratarErro]);

  useEffect(() => {
    if (!senha) return;
    carregarConversas();
    // Aba escondida não consulta o servidor (economiza a cota grátis do Supabase)
    const t = setInterval(() => { if (!document.hidden) carregarConversas(); }, 4000);
    const aoVoltar = () => { if (!document.hidden) carregarConversas(); };
    document.addEventListener('visibilitychange', aoVoltar);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', aoVoltar); };
  }, [senha, carregarConversas]);

  /* Respostas rápidas */
  const carregarRespostas = useCallback(async () => {
    if (!senha) return;
    try {
      const r = await chamar<{ respostas: RespostaRapida[] }>(senha, { acao: 'respostas' });
      setRespostas(r.respostas);
    } catch (e) {
      tratarErro(e);
    }
  }, [senha, tratarErro]);
  useEffect(() => { carregarRespostas(); }, [carregarRespostas]);
  useEffect(() => { setFormatoAudio(formatoGravacao()); }, []);

  /* Cronômetro da gravação */
  useEffect(() => {
    if (!gravandoDesde) return;
    setSegundosGravando(0);
    const t = setInterval(() => setSegundosGravando(Math.floor((Date.now() - gravandoDesde) / 1000)), 250);
    return () => clearInterval(t);
  }, [gravandoDesde]);

  /* Mensagens da conversa aberta, busca só as novas a cada 2,5s */
  const carregarMensagens = useCallback(
    async (completo: boolean) => {
      const tel = abertaRef.current;
      if (!senha || !tel) return;
      try {
        const r = await chamar<{ mensagens: Mensagem[]; entregas?: { id: number; entrega: string | null; entrega_erro: string | null }[]; ia_pausada: boolean; pausa_ate: string | null }>(senha, {
          acao: 'mensagens',
          tel,
          desde_id: completo ? undefined : ultimoIdRef.current || undefined,
        });
        if (abertaRef.current !== tel) return;
        setPausa({ ia_pausada: r.ia_pausada, pausa_ate: r.pausa_ate });
        if (completo) setMensagens(r.mensagens);
        else if (r.mensagens.length || r.entregas?.length) {
          // Junta as novas e atualiza os tiques (enviado, entregue, lido) das que já estavam na tela
          const ent = new Map((r.entregas ?? []).map((e) => [e.id, e]));
          setMensagens((atual) => {
            const ids = new Set(atual.map((m) => m.id));
            let mudou = false;
            const atualizadas = atual.map((m) => {
              const e = ent.get(m.id);
              if (!e || (e.entrega === m.entrega && e.entrega_erro === m.entrega_erro)) return m;
              mudou = true;
              return { ...m, entrega: e.entrega, entrega_erro: e.entrega_erro };
            });
            const novas = r.mensagens.filter((m) => !ids.has(m.id));
            return mudou || novas.length ? [...atualizadas, ...novas] : atual;
          });
        }
        const ult = r.mensagens[r.mensagens.length - 1];
        if (ult) ultimoIdRef.current = Math.max(ultimoIdRef.current, ult.id);
      } catch (e) {
        tratarErro(e);
      }
    },
    [senha, tratarErro]
  );

  useEffect(() => {
    abertaRef.current = aberta;
    ultimoIdRef.current = 0;
    setMensagens([]);
    setAviso('');
    setTexto('');
    setAnexo(null);
    setMenuRR(false);
    if (gravadorRef.current) { gravadorRef.current.cancelar = true; gravadorRef.current.rec.stop(); }
    if (!aberta) return;
    carregarMensagens(true);
    const t = setInterval(() => { if (!document.hidden) carregarMensagens(false); }, 2500);
    return () => clearInterval(t);
  }, [aberta, carregarMensagens]);

  useEffect(() => {
    fimRef.current?.scrollIntoView({ block: 'end' });
  }, [mensagens.length, aberta]);

  useEffect(() => {
    if (!senha) return;
    const ids = mensagens.filter((m) => m.origem === 'ia' && !marcasPedidas.current.has(m.id)).map((m) => m.id);
    if (!ids.length) return;
    ids.forEach((id) => marcasPedidas.current.add(id));
    chamar<{ marcas: Record<number, { chave: string | null; modelo: string | null }> }>(senha, { acao: 'marcas', ids }, IA_CHAVES_URL)
      .then((r) => setMarcasIA((atual) => ({ ...atual, ...r.marcas })))
      .catch(() => ids.forEach((id) => marcasPedidas.current.delete(id)));
  }, [mensagens, senha]);

  /* Mover lead de etapa (atualiza na hora, confirma no servidor) */
  const aplicarEtapa = useCallback(
    async (tel: string, etapa: EtapaId): Promise<boolean> => {
      const anterior = conversas.find((c) => c.tel === tel)?.etapa;
      etapasLocais.current[tel] = { etapa, ate: Date.now() + 15000 };
      setConversas((cs) => cs.map((c) => (c.tel === tel ? { ...c, etapa, etapa_em: new Date().toISOString() } : c)));
      try {
        await chamar(senha, { acao: 'etapa', tel, etapa });
        return true;
      } catch (e) {
        delete etapasLocais.current[tel];
        if (anterior) setConversas((cs) => cs.map((c) => (c.tel === tel ? { ...c, etapa: anterior } : c)));
        tratarErro(e);
        return false;
      }
    },
    [conversas, senha, tratarErro]
  );

  /* Ao virar Cliente, o banco cria a sugestão de compra; ela aparece no topo do chat para aprovar */
  const [compraVersao, setCompraVersao] = useState(0);
  const [pedidoChat, setPedidoChat] = useState(false);
  const moverEtapa = useCallback(
    async (tel: string, etapa: EtapaId) => {
      const ok = await aplicarEtapa(tel, etapa);
      if (ok && (etapa === 'cliente' || etapa === 'recorrente')) {
        // a IA leva alguns segundos para ler a conversa e sugerir o valor
        setTimeout(() => setCompraVersao((v) => v + 1), 6000);
        setTimeout(() => setCompraVersao((v) => v + 1), 15000);
      }
    },
    [aplicarEtapa]
  );

  /* Salvar nome e Instagram do lead */
  const salvarPerfil = useCallback(
    async (tel: string, nome: string, instagram: string): Promise<string | null> => {
      try {
        const r = await chamar<{ nome: string | null; instagram: string | null }>(senha, { acao: 'perfil', tel, nome, instagram });
        setConversas((cs) => cs.map((c) => (c.tel === tel ? { ...c, nome: r.nome, instagram: r.instagram } : c)));
        return null;
      } catch (e) {
        const err = e as Error & { status?: number };
        if (err.status === 401) { tratarErro(e); return 'Sessão expirada.'; }
        return err.message || 'Não foi possível salvar.';
      }
    },
    [senha, tratarErro]
  );

  const conversaAtual = useMemo(() => conversas.find((c) => c.tel === aberta) ?? null, [conversas, aberta]);

  const filtroRR = texto.startsWith('/') && !/\s/.test(texto) ? texto.slice(1).toLowerCase() : null;
  const respostasFiltradas = useMemo(
    () => (filtroRR ? respostas.filter((r) => r.atalho.includes(filtroRR)) : respostas),
    [respostas, filtroRR]
  );

  // Filtro por número de WhatsApp (só aparece com mais de um número conectado)
  // Vários números podem ser escolhidos de uma vez (lista vazia = todos)
  const [filtroNumeros, setFiltroNumeros] = useState<string[]>([]);
  const numeroPadrao = numeros[0]?.phone_number_id ?? null;
  const filtroNumero = filtroNumeros.length === 1 ? filtroNumeros[0] : null;
  const doNumero = useMemo(
    () => (filtroNumeros.length && variosNumeros ? conversas.filter((c) => filtroNumeros.includes((c.numero_id ?? numeroPadrao) ?? '')) : conversas),
    [conversas, filtroNumeros, variosNumeros, numeroPadrao]
  );
  const qtdPorNumero = useMemo(() => {
    const m: Record<string, number> = {};
    for (const c of conversas) { const k = (c.numero_id ?? numeroPadrao) ?? ''; m[k] = (m[k] ?? 0) + 1; }
    return m;
  }, [conversas, numeroPadrao]);
  // Filtro por dia em que o lead chegou (primeira mensagem), só na lista de conversas
  const [filtroDia, setFiltroDia] = useState<string | null>(null);
  const diaChegada = (c: Conversa) => (c.chegou_em ? new Date(c.chegou_em).toLocaleDateString('en-CA', { timeZone: TZ }) : '');
  const qtdPorDia = useMemo(() => {
    const m: Record<string, number> = {};
    for (const c of doNumero) { const d = diaChegada(c); if (d) m[d] = (m[d] ?? 0) + 1; }
    return m;
  }, [doNumero]); // eslint-disable-line react-hooks/exhaustive-deps
  const daLista = useMemo(() => (filtroDia ? doNumero.filter((c) => diaChegada(c) === filtroDia) : doNumero), [doNumero, filtroDia]); // eslint-disable-line react-hooks/exhaustive-deps
  const contagem = useMemo(() => {
    const m: Record<string, number> = {};
    for (const c of daLista) m[c.etapa] = (m[c.etapa] ?? 0) + 1;
    return m;
  }, [daLista]);

  const buscadas = useMemo(() => {
    const b = busca.trim().toLowerCase();
    if (!b) return daLista;
    const digitos = b.replace(/\D/g, '');
    return daLista.filter((c) => (c.nome ?? '').toLowerCase().includes(b) || (c.instagram ?? '').includes(b.replace(/^@/, '')) || (digitos && c.tel.includes(digitos)));
  }, [daLista, busca]);

  // Não lida = tem mensagem nova ou foi marcada como não lida. A conversa aberta continua na lista.
  const ehNaoLida = (c: Conversa) => c.nao_lidas > 0 || Boolean(c.marcada_nao_lida);
  const qtdNaoLidas = useMemo(() => daLista.filter((c) => ehNaoLida(c) && c.tel !== aberta).length, [daLista, aberta]);
  const qtdPrioridade = useMemo(() => daLista.filter((c) => c.prioridade).length, [daLista]);
  const filtradas = useMemo(
    () => buscadas.filter((c) =>
      (!filtroEtapa || c.etapa === filtroEtapa) && (!soNaoLidas || ehNaoLida(c) || c.tel === aberta) && (!soPrioridade || c.prioridade || c.tel === aberta))
      // Chats prioridade em aberto ficam no topo da lista
      .sort((a, b) => (a.prioridade === 'aberta' ? 0 : 1) - (b.prioridade === 'aberta' ? 0 : 1)),
    [buscadas, filtroEtapa, soNaoLidas, soPrioridade, aberta]
  );

  /* Janela de 24h */
  const janela = useMemo(() => {
    const ultCliente = [...mensagens].reverse().find((m) => m.origem === 'cliente' || m.papel === 'user');
    if (!ultCliente) return { aberta: false };
    const fecha = new Date(ultCliente.criado_em).getTime() + 24 * 3600000;
    return { aberta: fecha > Date.now() };
  }, [mensagens]);

  function aposEnviar(r: { ia_pausada: boolean; pausa_ate: string | null }, novas: Mensagem[]) {
    setPausa({ ia_pausada: r.ia_pausada, pausa_ate: r.pausa_ate });
    if (novas.length) {
      setMensagens((atual) => [...atual, ...novas.filter((n) => !atual.some((m) => m.id === n.id))]);
      ultimoIdRef.current = Math.max(ultimoIdRef.current, ...novas.map((n) => n.id));
    }
    carregarConversas();
  }

  async function enviarMidia(a: Anexo, legenda: string) {
    const r = await chamar<{ mensagens: Mensagem[]; ia_pausada: boolean; pausa_ate: string | null }>(senha, {
      acao: 'enviar_midia', tel: aberta, tipo: a.tipo, url: a.url, nome: a.nome, legenda,
    });
    aposEnviar(r, r.mensagens ?? []);
  }

  async function enviar() {
    const t = textoRef.current.trim();
    if ((!t && !anexo) || !aberta || enviando || subindo) return;
    setEnviando(true);
    setAviso('');
    try {
      if (anexo) {
        await enviarMidia(anexo, t);
        setAnexo(null);
      } else {
        const r = await chamar<{ mensagem: Mensagem; ia_pausada: boolean; pausa_ate: string | null }>(senha, { acao: 'enviar', tel: aberta, texto: t });
        aposEnviar(r, r.mensagem ? [r.mensagem] : []);
      }
      setTexto('');
      requestAnimationFrame(() => {
        ajustarAltura(campoRef.current);
        campoRef.current?.focus();
      });
    } catch (e) {
      tratarErro(e);
    } finally {
      setEnviando(false);
    }
  }

  async function anexarArquivo(f: File | undefined | null) {
    if (!f) return;
    setSubindo(true);
    setAviso('');
    setMenuRR(false);
    try {
      setAnexo(await subirArquivo(senha, f));
      campoRef.current?.focus();
    } catch (e) {
      tratarErro(e);
    } finally {
      setSubindo(false);
    }
  }

  async function iniciarGravacao() {
    if (!formatoAudio || gravadorRef.current) return;
    setAviso('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream, { mimeType: formatoAudio.mime });
      const g = { rec, stream, partes: [] as Blob[], cancelar: false };
      gravadorRef.current = g;
      const tel = aberta;
      rec.ondataavailable = (ev) => { if (ev.data.size) g.partes.push(ev.data); };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        gravadorRef.current = null;
        setGravandoDesde(null);
        if (g.cancelar || !g.partes.length || tel !== abertaRef.current) return;
        const arquivo = new File(g.partes, `audio-${Date.now()}.${formatoAudio.ext}`, { type: formatoAudio.base });
        setEnviando(true);
        try {
          const a = await subirArquivo(senha, arquivo);
          await enviarMidia(a, '');
        } catch (e) {
          tratarErro(e);
        } finally {
          setEnviando(false);
        }
      };
      rec.start(250);
      setGravandoDesde(Date.now());
    } catch {
      setAviso('Não consegui usar o microfone. Libere o acesso ao microfone para este site no navegador.');
    }
  }

  function pararGravacao(mandar: boolean) {
    const g = gravadorRef.current;
    if (!g) return;
    g.cancelar = !mandar;
    g.rec.stop();
  }

  function escolherResposta(r: RespostaRapida) {
    setTexto(aplicarNome(r.texto, conversaAtual?.nome ?? null));
    setAnexo(r.midia_url && r.midia_tipo ? { url: r.midia_url, tipo: r.midia_tipo, nome: r.midia_nome } : null);
    setMenuRR(false);
    requestAnimationFrame(() => {
      ajustarAltura(campoRef.current);
      campoRef.current?.focus();
    });
  }

  /* Marca a conversa aberta como não lida e volta para a lista */
  async function marcarNaoLida() {
    const tel = aberta;
    if (!tel) return;
    fecharConversa();
    setConversas((cs) => cs.map((c) => (c.tel === tel ? { ...c, marcada_nao_lida: true } : c)));
    try {
      await chamar(senha, { acao: 'nao_lida', tel, nao_lida: true });
    } catch (e) {
      tratarErro(e);
    }
  }

  // Pausar abre as opções de tempo; Reativar volta na hora
  async function pausarIA(pausar: boolean, minutos?: number) {
    if (!aberta) return;
    setMenuPausa(false);
    try {
      const r = await chamar<{ ia_pausada: boolean; pausa_ate: string | null }>(senha, { acao: 'pausar', tel: aberta, pausar, minutos }, CENTRAL_URL);
      setPausa({ ia_pausada: r.ia_pausada, pausa_ate: r.pausa_ate ? 'manual' : null });
      setPausaAte(r.pausa_ate);
      carregarConversas();
    } catch (e) {
      tratarErro(e);
    }
  }
  function alternarIA() {
    if (pausa.ia_pausada) pausarIA(false);
    else setMenuPausa((v) => !v);
  }

  if (!pronto) return <Estilos />;

  if (!senha) {
    return (
      <>
        <Estilos />
        <TelaSenha erro={erroLogin} onEntrar={(s) => { setErroLogin(''); setSenha(s); }} />
      </>
    );
  }

  const textoPausa = pausa.ia_pausada
    ? pausaAte && pausaAte !== 'manual'
      ? `IA pausada até as ${horaCurta(pausaAte)}${diaChave(pausaAte) !== diaChave(new Date().toISOString()) ? ` de ${new Date(pausaAte).toLocaleDateString('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit' })}` : ''}. Depois ela volta a responder sozinha.`
      : pausa.pausa_ate === 'manual'
      ? 'IA pausada nesta conversa até você ativar de novo.'
      : `IA pausada porque você respondeu. Volta às ${pausa.pausa_ate ? horaCurta(pausa.pausa_ate) : ''}${
          pausa.pausa_ate && diaChave(pausa.pausa_ate) !== diaChave(new Date().toISOString()) ? ' de amanhã' : ''
        }.`
    : null;

  const blocos: { dia: string; itens: Mensagem[] }[] = [];
  for (const m of mensagens) {
    const d = diaChave(m.criado_em);
    const ult = blocos[blocos.length - 1];
    if (ult && ult.dia === d) ult.itens.push(m);
    else blocos.push({ dia: d, itens: [m] });
  }

  const totalNaoLidas = conversas.reduce((s, c) => s + (c.nao_lidas || (c.marcada_nao_lida && c.tel !== aberta ? 1 : 0)), 0);

  const navegacao = (
    <>
      <button className={`wa-nav-botao ${aba === 'conversas' ? 'ativo' : ''}`} onClick={() => setAba('conversas')} title="Conversas">
        <IconeChat />
        <span>Conversas</span>
        {totalNaoLidas > 0 && <i className="wa-nav-badge">{totalNaoLidas}</i>}
      </button>
      <button className={`wa-nav-botao ${aba === 'pipeline' ? 'ativo' : ''}`} onClick={() => setAba('pipeline')} title="Pipeline">
        <IconePipeline />
        <span>Pipeline</span>
      </button>
      <button className={`wa-nav-botao ${aba === 'comercial' ? 'ativo' : ''}`} onClick={() => setAba('comercial')} title="Comercial">
        <IconeComercial />
        <span>Comercial</span>
      </button>
      <button className={`wa-nav-botao ${aba === 'loja' ? 'ativo' : ''}`} onClick={() => setAba('loja')} title="Loja (inner.kitek.com.br)">
        <IconeLoja />
        <span>Loja</span>
        {pedidosLoja > 0 && <i className="wa-nav-badge">{pedidosLoja}</i>}
      </button>
      <button className={`wa-nav-botao ${aba === 'aprovar' ? 'ativo' : ''}`} onClick={() => setAba('aprovar')} title="Aprovar pedidos para o fornecedor">
        <IconeAprovar />
        <span>Aprovar</span>
        {pedidosAprovar > 0 && <i className="wa-nav-badge">{pedidosAprovar}</i>}
      </button>
      <button className={`wa-nav-botao ${aba === 'indicacao' ? 'ativo' : ''}`} onClick={() => setAba('indicacao')} title="Indicação: acompanhar o programa Indique e ganhe">
        <IconeIndicacao />
        <span>Indicação</span>
      </button>
      <button className={`wa-nav-botao ${aba === 'assistente' ? 'ativo' : ''}`} onClick={() => setAba('assistente')} title="Assistente: peça pedidos, reenvios e avisos em texto ou print">
        <IconeAssistente />
        <span>Assistente</span>
      </button>
      <button className={`wa-nav-botao ${aba === 'ads' ? 'ativo' : ''}`} onClick={() => setAba('ads')} title="Ads: campanhas, conjuntos e anúncios da Meta">
        <IconeAds />
        <span>Ads</span>
      </button>
      <button className={`wa-nav-botao ${aba === 'insights' ? 'ativo' : ''}`} onClick={() => setAba('insights')} title="Insights do comercial">
        <IconeInsights />
        <span>Insights</span>
      </button>
      {papel === 'dono' && (
        <button className={`wa-nav-botao ${aba === 'esteira' ? 'ativo' : ''}`} onClick={() => setAba('esteira')} title="Esteira de aquecimento das estruturas">
          <IconeEsteira />
          <span>Esteira</span>
        </button>
      )}
      {papel === 'dono' && (
        <button className={`wa-nav-botao ${aba === 'contingencia' ? 'ativo' : ''}`} onClick={() => setAba('contingencia')} title="Contingência: BMs, chips, proxies e Multilogin">
          <IconeContingencia />
          <span>Contingência</span>
        </button>
      )}
      <button className={`wa-nav-botao ${aba === 'disparos' ? 'ativo' : ''}`} onClick={() => { setTelDisparo(null); setAba('disparos'); }} title="Disparos">
        <IconeDisparo />
        <span>Disparos</span>
      </button>
      <button className={`wa-nav-botao ${aba === 'financeiro' ? 'ativo' : ''}`} onClick={() => setAba('financeiro')} title="Financeiro">
        <IconeFin />
        <span>Financeiro</span>
      </button>
      <button className={`wa-nav-botao ${aba === 'prompt' ? 'ativo' : ''}`} onClick={() => setAba('prompt')} title="Estratégias: prompt, pacotes e follow up por número">
        <IconeEstrategia />
        <span>Estratégias</span>
      </button>
      <button className={`wa-nav-botao ${aba === 'adm' ? 'ativo' : ''}`} onClick={() => setAba('adm')} title="Custos e limites">
        <IconeAdm />
        <span>Adm</span>
      </button>
    </>
  );

  return (
    <PapelCtx.Provider value={papel}>
      <Estilos />
      <div className="wa-fundo">
        {papel === 'espectador' && (
          <div className="wa-demo" role="status">Modo demonstração: nada que você alterar é salvo</div>
        )}
        <FaixaSaude senha={senha} onIr={(d) => { if (d === 'semresposta') setVerSemResposta(true); else setAba(d as Aba); }} />
        {verSemResposta && <ModalSemResposta senha={senha} onFechar={() => setVerSemResposta(false)} onAbrirConversa={(tel) => abrirConversa(tel)} />}
        {verBusca && <ModalBusca senha={senha} onFechar={() => setVerBusca(false)} onAbrirConversa={(tel) => abrirConversa(tel)} onIr={(a) => setAba(a)} />}
        {numeros.filter((n) => n.fora_do_ar && alertaFechado[n.phone_number_id] !== n.erro_desde).map((n) => (
          <div key={n.phone_number_id} className="wa-alerta-numero" role="alert">
            <b>⚠️ O número {nomeNumero(n)}{n.display_phone_number ? ` (${n.display_phone_number})` : ''} não está enviando mensagens</b>
            <span>
              Desde {n.erro_desde ? new Date(n.erro_desde).toLocaleTimeString('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }) : 'agora há pouco'}
              {n.erro ? ` · Meta: ${n.erro}` : ''}. Os clientes desse número não recebem respostas.
            </span>
            {papel === 'dono' && <button className="wa-link" onClick={() => setAba('adm')}>Ver em Adm</button>}
            <button className="wa-alerta-fechar" aria-label="Esconder aviso" title="Esconder (volta se der erro de novo)"
              onClick={() => setAlertaFechado((a) => ({ ...a, [n.phone_number_id]: n.erro_desde ?? '' }))}>×</button>
          </div>
        ))}
        <div className={`wa-app aba-${aba} ${aberta ? 'com-chat' : ''} ${papel === 'espectador' ? 'modo-demo' : ''}`}>
          {/* ===== Trilho de navegação (computador) ===== */}
          <nav className="wa-trilho">
            <div className="wa-trilho-logo" title="Inner"><SimboloInner /></div>
            <button className="wa-nav-botao" onClick={() => setVerBusca(true)} title="Buscar em tudo (código do pedido, telefone, @)">
              <IconeBusca />
              <span>Buscar</span>
            </button>
            {navegacao}
            <div className="wa-trilho-espaco" />
            <button className="wa-nav-botao" onClick={() => sair()} title="Sair"><span className="wa-sair">Sair</span></button>
          </nav>

          {aba === 'conversas' && (
            <>
              {/* ===== Lista ===== */}
              <aside className="wa-lista">
                <header className="wa-topo">
                  <div className="wa-topo-titulo">Conversas</div>
                  <button className="wa-botao-icone" onClick={() => setVerBusca(true)} aria-label="Buscar em tudo" title="Buscar em tudo: código do pedido, telefone, @"><IconeBusca /></button>
                  <button className="wa-botao-sec sr-botao" onClick={() => setVerSemResposta(true)} title="Clientes que ficaram sem resposta">Sem resposta</button>
                  <button className="wa-link so-celular" onClick={() => sair()}>Sair</button>
                </header>
                <div className="wa-busca">
                  <div className="wa-busca-campo">
                    <IconeBusca />
                    <input placeholder="Pesquisar nome, @ ou número" value={busca} onChange={(e) => setBusca(e.target.value)} />
                  </div>
                </div>
                <div className="wa-filtros-linha">
                  {variosNumeros && (
                    <SeletorNumeros numeros={numeros} escolhidos={filtroNumeros} onMudar={setFiltroNumeros} qtd={qtdPorNumero} total={conversas.length} />
                  )}
                  <FiltroChegada dia={filtroDia} onMudar={setFiltroDia} qtd={qtdPorDia} />
                </div>
                {/* Barra do pipeline: leads por etapa, toque para filtrar */}
                <div className="wa-barra-pipeline">
                  <button className={`wa-chip ${!filtroEtapa && !soNaoLidas && !soPrioridade ? 'ativo' : ''}`} onClick={() => { setFiltroEtapa(null); setSoNaoLidas(false); setSoPrioridade(false); }}>
                    Todos <b>{daLista.length}</b>
                  </button>
                  <button className={`wa-chip wa-chip-naolida ${soNaoLidas ? 'ativo' : ''}`} onClick={() => setSoNaoLidas((v) => !v)}>
                    Não lidas <b>{qtdNaoLidas}</b>
                  </button>
                  <button className={`wa-chip wa-chip-prioridade ${soPrioridade ? 'ativo' : ''}`} onClick={() => setSoPrioridade((v) => !v)}>
                    ⚠️ Prioridade <b>{qtdPrioridade}</b>
                  </button>
                  {ETAPAS.map((e) => (
                    <button
                      key={e.id}
                      className={`wa-chip ${filtroEtapa === e.id ? 'ativo' : ''}`}
                      onClick={() => setFiltroEtapa(filtroEtapa === e.id ? null : e.id)}
                      style={filtroEtapa === e.id ? { background: e.cor, borderColor: e.cor } : undefined}
                    >
                      <i style={{ background: e.cor }} />
                      {e.curto} <b>{contagem[e.id] ?? 0}</b>
                    </button>
                  ))}
                </div>
                <div className="wa-itens">
                  {filtradas.length === 0 && (
                    <div className="wa-vazio-lista">
                      {!conversas.length ? 'Nenhuma conversa ainda.'
                        : soNaoLidas && !filtroEtapa ? 'Nenhuma conversa não lida.'
                        : filtroEtapa ? `Nenhum lead${soNaoLidas ? ' não lido' : ''} em ${etapaInfo(filtroEtapa).nome}.` : 'Nada encontrado.'}
                    </div>
                  )}
                  {filtradas.map((c) => {
                    const et = etapaInfo(c.etapa);
                    return (
                      <button key={c.tel} className={`wa-item ${aberta === c.tel ? 'ativo' : ''}`} onClick={() => abrirConversa(c.tel)}>
                        <div className="wa-avatar">{iniciais(c.nome, c.tel)}</div>
                        <div className="wa-item-corpo">
                          <div className="wa-item-linha">
                            <span className="wa-item-nome">{nomeOuTel(c)}</span>
                            <span className={`wa-item-hora ${c.nao_lidas || (c.marcada_nao_lida && aberta !== c.tel) ? 'verde' : ''}`}>{horaLista(c.ultima_em)}</span>
                          </div>
                          <div className="wa-item-linha">
                            <span className="wa-item-previa">
                              {c.ultima_origem === 'ia' && <span className="wa-prefixo">IA: </span>}
                              {c.ultima_origem === 'humano' && <span className="wa-prefixo">Você: </span>}
                              {previaTexto(c.ultima)}
                            </span>
                            <span className="wa-item-selos">
                              {c.nao_lidas > 0 && aberta !== c.tel && <span className="wa-badge">{c.nao_lidas}</span>}
                              {!c.nao_lidas && c.marcada_nao_lida && aberta !== c.tel && <span className="wa-badge wa-badge-ponto" aria-label="Marcada como não lida" />}
                            </span>
                          </div>
                          <div className="wa-item-linha wa-item-tags">
                            {c.prioridade && <span className={`wa-tag-prioridade ${c.prioridade}`}>{c.prioridade === 'pendente' ? 'Pendente' : 'Prioridade'}</span>}
                            <span className="wa-tag-etapa" style={{ color: et.cor, background: `${et.cor}1a` }}>{et.nome}</span>
                            {c.instagram && <span className="wa-tag-ig">@{c.instagram}</span>}
                            {comprasLead[c.tel] && <span className="wa-tag-valor" title={`${comprasLead[c.tel].compras} ${comprasLead[c.tel].compras === 1 ? 'compra' : 'compras'}`}>{din(comprasLead[c.tel].total)}</span>}
                            {variosNumeros && <span className="wa-tag-numero">{nomeNumero(numeroDe(c))}</span>}
                            {c.ia_pausada && <span className="wa-selo-pausa">IA pausada</span>}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </aside>

              {/* ===== Chat ===== */}
              <main className="wa-chat">
                {!conversaAtual ? (
                  <div className="wa-boasvindas">
                    <div className="wa-boasvindas-icone"><IconeChat /></div>
                    <h2>Atendimento ao vivo</h2>
                    <p>Escolha uma conversa para acompanhar a IA, mover o lead no pipeline ou responder. Se você responder, a IA pausa naquela conversa.</p>
                  </div>
                ) : (
                  <>
                    <header className="wa-topo wa-topo-chat">
                      <button className="wa-voltar" onClick={fecharConversa} aria-label="Voltar"><IconeVoltar /></button>
                      <div className="wa-avatar">{iniciais(conversaAtual.nome, conversaAtual.tel)}</div>
                      <div className="wa-topo-info">
                        <div className="wa-topo-nome">{nomeOuTel(conversaAtual)}</div>
                        <div className="wa-topo-sub">
                          {conversaAtual.nome ? formatarTel(conversaAtual.tel) : 'Sem nome ainda'}
                          {variosNumeros && <span> · via {nomeNumero(numeroDe(conversaAtual))}</span>}
                          {proximoTexto(conversaAtual) && <span className="so-desktop"> · Próximo: {proximoTexto(conversaAtual)}</span>}
                        </div>
                      </div>
                      <button className="wa-botao-icone" onClick={marcarNaoLida} aria-label="Marcar como não lida" title="Marcar como não lida">
                        <IconeNaoLida />
                      </button>
                      {papel !== 'espectador' && (
                        <button className="wa-botao-ia wa-botao-pedido" onClick={() => setPedidoChat(true)} title="Ver os pedidos deste cliente ou criar um novo">
                          <span aria-hidden="true">🧾</span>
                          <span className="so-desktop">Pedidos</span>
                        </button>
                      )}
                      <div className="pau-caixa">
                        <button
                          className={`wa-botao-ia ${pausa.ia_pausada ? 'pausada' : ''}`}
                          onClick={alternarIA}
                          aria-label={pausa.ia_pausada ? 'Reativar IA' : 'Pausar IA'}
                          aria-expanded={menuPausa}
                        >
                          <IconeRobo />
                          <span className="so-desktop">{pausa.ia_pausada ? 'Reativar IA' : 'Pausar IA'}</span>
                          <span className="so-celular">{pausa.ia_pausada ? 'Ativar' : 'Pausar'}</span>
                        </button>
                        {menuPausa && !pausa.ia_pausada && (
                          <div className="pau-menu" role="menu">
                            <small>Pausar a IA nesta conversa por</small>
                            <button role="menuitem" onClick={() => pausarIA(true, 30)}>30 minutos</button>
                            <button role="menuitem" onClick={() => pausarIA(true, 120)}>2 horas</button>
                            <button role="menuitem" onClick={() => pausarIA(true, 480)}>8 horas</button>
                            <button role="menuitem" onClick={() => pausarIA(true, 1440)}>24 horas</button>
                            <button role="menuitem" className="pau-sempre" onClick={() => pausarIA(true)}>Até eu retomar</button>
                          </div>
                        )}
                      </div>
                    </header>

                    {pedidoChat && (
                      <PedidosDoLead senha={senha} tel={conversaAtual.tel} onErro={tratarErro}
                        linkInicial={mensagens.slice().reverse().map((m) => m.conteudo.match(/https?:\/\/(?:www\.)?(?:instagram\.com|tiktok\.com|kwai\.com|vm\.tiktok\.com)\/\S+/i)?.[0]).find(Boolean)?.replace(/[),.;!?]+$/, '') ?? ''}
                        onFechar={() => setPedidoChat(false)}
                        onAviso={(t) => setAviso(t)} />
                    )}

                    <FaixaPrioridade senha={senha} conversa={conversaAtual} onErro={tratarErro}
                      onResolvido={(tel, r) => {
                        setConversas((cs) => cs.map((c) => (c.tel === tel ? (r === 'pendente' ? { ...c, prioridade: 'pendente' } : { ...c, prioridade: null, prioridade_motivo: null, prioridade_em: null }) : c)));
                        setAviso(r === 'nao_problema' ? 'Anotado. A IA vai aprender que isso não é um problema.' : r === 'pendente' ? 'Marcado como pendente.' : 'Prioridade resolvida.');
                      }} />
                    <FaixaLead conversa={conversaAtual} onSalvar={(n, i) => salvarPerfil(conversaAtual.tel, n, i)} />
                    <FichaCliente senha={senha} tel={conversaAtual.tel} />
                    <FaixaPedidosCliente senha={senha} tel={conversaAtual.tel} onAbrir={() => setPedidoChat(true)} />

                    <div className="wa-faixa-etapa">
                      <span className="wa-faixa-etapa-rotulo">Etapa</span>
                      <SeletorEtapa atual={conversaAtual.etapa} onMudar={(e) => moverEtapa(conversaAtual.tel, e)} />
                    </div>

                    <FaixaTerco senha={senha} tel={conversaAtual.tel} versao={compraVersao} onErro={tratarErro} />
                    <FaixaCompra senha={senha} tel={conversaAtual.tel} versao={compraVersao} onErro={tratarErro} />

                    {proximoTexto(conversaAtual) && (
                      <div className="wa-faixa wa-faixa-proximo so-celular">📅 Próximo: {proximoTexto(conversaAtual)}</div>
                    )}
                    {textoPausa && <div className="wa-faixa wa-faixa-pausa">{textoPausa}</div>}

                    <div className="wa-mensagens">
                      {blocos.map((b) => (
                        <div key={b.dia}>
                          <div className="wa-dia"><span>{rotuloDia(b.itens[0].criado_em)}</span></div>
                          {b.itens.map((m) => {
                            const saida = m.papel === 'assistant';
                            const tplMatch = saida ? m.conteudo.match(/^\[Template ([^\]]+)\]\n?/) : null;
                            const rotulo = !saida ? null : tplMatch ? `Template · ${tplMatch[1]}` : m.origem === 'humano' ? 'Você' : 'Assistente';
                            const semTpl = tplMatch ? m.conteudo.slice(tplMatch[0].length) : m.conteudo;
                            const { midia, resto: conteudo } = separarMidia(semTpl);
                            return (
                              <div key={m.id} className={`wa-linha ${saida ? 'saida' : 'entrada'}`}>
                                <div className={`wa-balao ${saida ? 'saida' : 'entrada'} ${m.origem === 'humano' ? 'humano' : ''}`}>
                                  {rotulo && (
                                    <div className={`wa-rotulo ${m.origem === 'humano' ? 'humano' : ''}`}>
                                      {rotulo}
                                      {m.origem === 'ia' && marcasIA[m.id]?.modelo && (
                                        <span className="wa-marca-ia" title={`Respondido pela chave ${marcasIA[m.id].chave ?? ''} (${marcasIA[m.id].modelo}). Só aparece no painel.`}>
                                          {marcasIA[m.id].chave ?? marcasIA[m.id].modelo}
                                        </span>
                                      )}
                                    </div>
                                  )}
                                  {midia && <MidiaNoBalao midia={midia} />}
                                  {conteudo && <span className="wa-texto"><TextoWhats texto={conteudo} /></span>}
                                  <span className="wa-hora">{horaCurta(m.criado_em)}{saida && <Tiques entrega={m.entrega} erro={m.entrega_erro} />}</span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ))}
                      <div ref={fimRef} />
                    </div>

                    {aviso && <div className="wa-faixa wa-faixa-erro" onClick={() => setAviso('')}>{aviso}</div>}

                    <div className="wa-compositor">
                      {janela.aberta && (menuRR || filtroRR !== null) && (
                        <div className="wa-rr-menu">
                          {respostasFiltradas.length === 0 ? (
                            <div className="wa-rr-vazio">
                              {respostas.length ? 'Nenhum atalho com esse nome.' : 'Você ainda não criou respostas rápidas.'}
                            </div>
                          ) : (
                            respostasFiltradas.map((r) => (
                              <button key={r.id} className="wa-rr-op" onMouseDown={(e) => e.preventDefault()} onClick={() => escolherResposta(r)}>
                                <b>/{r.atalho}</b>
                                <span>{r.midia_tipo && <i className="rr-midia">{NOME_TIPO[r.midia_tipo]}</i>}{aplicarNome(r.texto, conversaAtual.nome)}</span>
                              </button>
                            ))
                          )}
                          <button className="wa-rr-gerenciar" onClick={() => { setMenuRR(false); setGerenciarRR(true); }}>
                            Criar e editar respostas rápidas
                          </button>
                        </div>
                      )}
                      {janela.aberta && (anexo || subindo) && (
                        <div className="wa-anexo-barra">
                          {subindo || !anexo ? (
                            <span className="wa-anexo-info">Enviando arquivo…</span>
                          ) : (
                            <>
                              <div className={`wa-anexo-previa tipo-${anexo.tipo}`}><MidiaNoBalao midia={anexo} /></div>
                              <span className="wa-anexo-info">
                                <b>{NOME_TIPO[anexo.tipo]}</b>
                                {anexo.tipo !== 'image' && anexo.nome ? ` · ${anexo.nome}` : ''}
                                <small>{anexo.tipo === 'audio' ? 'O texto, se tiver, vai numa mensagem separada.' : 'O texto vai como legenda.'}</small>
                              </span>
                              <button className="wa-modal-x" onClick={() => setAnexo(null)} aria-label="Remover anexo">✕</button>
                            </>
                          )}
                        </div>
                      )}
                      <footer className="wa-rodape">
                        {papel === 'espectador' ? (
                          <div className="wa-fechada">Modo demonstração: espectadores não enviam mensagens.</div>
                        ) : janela.aberta ? (
                          gravandoDesde ? (
                            <div className="wa-gravando">
                              <button className="wa-icone-botao" onClick={() => pararGravacao(false)} aria-label="Cancelar gravação"><IconeLixo /></button>
                              <span className="wa-rec-ponto" />
                              <span className="wa-rec-tempo">{segundosTexto(segundosGravando)}</span>
                              <span className="wa-rec-texto">Gravando áudio…</span>
                              <button className="wa-enviar wa-enviar-ativo" onClick={() => pararGravacao(true)} aria-label="Enviar áudio"><IconeEnviar /></button>
                            </div>
                          ) : (
                            <>
                              <button className={`wa-icone-botao ${menuRR ? 'ativo' : ''}`} onClick={() => setMenuRR((v) => !v)} aria-label="Respostas rápidas" title="Respostas rápidas">
                                <IconeRaio />
                              </button>
                              <button className="wa-icone-botao" onClick={() => arquivoRef.current?.click()} disabled={subindo} aria-label="Anexar arquivo" title="Foto, áudio, vídeo ou documento">
                                <IconeClipe />
                              </button>
                              <input ref={arquivoRef} type="file" accept={ACEITA_ARQUIVO} hidden
                                onChange={(e) => { anexarArquivo(e.target.files?.[0]); e.target.value = ''; }} />
                              <textarea
                                ref={campoRef}
                                rows={1}
                                placeholder={anexo ? 'Legenda (opcional)' : 'Mensagem ou / para respostas rápidas'}
                                defaultValue={textoRef.current}
                                onChange={(e) => { setTexto(e.target.value); ajustarAltura(e.target); }}
                                onPaste={(e) => {
                                  const f = Array.from(e.clipboardData.files ?? [])[0];
                                  if (f) { e.preventDefault(); anexarArquivo(f); }
                                }}
                                onKeyDown={(e) => {
                                  if (filtroRR !== null && respostasFiltradas.length && (e.key === 'Enter' || e.key === 'Tab')) {
                                    e.preventDefault();
                                    escolherResposta(respostasFiltradas[0]);
                                    return;
                                  }
                                  if (e.key === 'Escape') setMenuRR(false);
                                  if (e.key === 'Enter' && !e.shiftKey && !ehCelular()) {
                                    e.preventDefault();
                                    enviar();
                                  }
                                }}
                              />
                              {!texto.trim() && !anexo && formatoAudio ? (
                                <button className="wa-enviar" onClick={iniciarGravacao} disabled={enviando || subindo} aria-label="Gravar áudio" title="Gravar áudio">
                                  <IconeMic />
                                </button>
                              ) : (
                                <button className="wa-enviar" onClick={enviar} disabled={(!texto.trim() && !anexo) || enviando || subindo} aria-label="Enviar">
                                  <IconeEnviar />
                                </button>
                              )}
                            </>
                          )
                        ) : (
                          <div className="wa-fechada">
                            Passou de 24h desde a última mensagem do cliente. Texto livre só quando ele escrever de novo.
                            <button className="wa-botao-pri wa-fechada-botao" onClick={() => { setTelDisparo(conversaAtual.tel); setAba('disparos'); }}>
                              Enviar template
                            </button>
                          </div>
                        )}
                      </footer>
                    </div>
                  </>
                )}
              </main>
            </>
          )}

          {/* ===== Pipeline em colunas ===== */}
          {aba === 'pipeline' && (
            <section className="wa-pipeline">
              <header className="wa-topo">
                <div className="wa-topo-titulo">Pipeline</div>
                <span className="wa-topo-contador">{doNumero.length} leads</span>
                <button className="wa-link so-celular" onClick={() => sair()}>Sair</button>
              </header>
              {variosNumeros && (
                <div className="wa-filtros-linha wa-pipe-numeros">
                  <SeletorNumeros numeros={numeros} escolhidos={filtroNumeros} onMudar={setFiltroNumeros} qtd={qtdPorNumero} total={conversas.length} />
                </div>
              )}
              {aviso && <div className="wa-faixa wa-faixa-erro" onClick={() => setAviso('')}>{aviso}</div>}
              <div className="wa-quadro">
                {ETAPAS.map((e) => {
                  const itens = doNumero.filter((c) => c.etapa === e.id);
                  return (
                    <div
                      key={e.id}
                      className={`wa-coluna ${colunaAlvo === e.id ? 'alvo' : ''}`}
                      onDragOver={(ev) => { ev.preventDefault(); setColunaAlvo(e.id); }}
                      onDragLeave={() => setColunaAlvo((a) => (a === e.id ? null : a))}
                      onDrop={(ev) => {
                        ev.preventDefault();
                        const tel = ev.dataTransfer.getData('text/plain') || arrastando;
                        setColunaAlvo(null);
                        setArrastando(null);
                        if (tel && conversas.find((c) => c.tel === tel)?.etapa !== e.id) moverEtapa(tel, e.id);
                      }}
                    >
                      <div className="wa-coluna-topo" style={{ borderTopColor: e.cor }}>
                        <span className="wa-coluna-nome"><i style={{ background: e.cor }} />{e.nome}</span>
                        <span className="wa-coluna-qtd">{itens.length}</span>
                        {(() => {
                          const soma = itens.reduce((t, c) => t + (comprasLead[c.tel]?.total ?? 0), 0);
                          return soma > 0 ? <span className="wa-coluna-valor" title="Total já comprado pelos leads desta etapa">{din(soma)}</span> : null;
                        })()}
                      </div>
                      <div className="wa-coluna-itens">
                        {itens.length === 0 && <div className="wa-coluna-vazia">Arraste um lead para cá</div>}
                        {itens.map((c) => (
                          <div
                            key={c.tel}
                            className={`wa-cartao ${arrastando === c.tel ? 'arrastando' : ''}`}
                            draggable
                            onDragStart={(ev) => { ev.dataTransfer.setData('text/plain', c.tel); setArrastando(c.tel); }}
                            onDragEnd={() => { setArrastando(null); setColunaAlvo(null); }}
                          >
                            <button className="wa-cartao-abrir" onClick={() => abrirConversa(c.tel)}>
                              <div className="wa-avatar">{iniciais(c.nome, c.tel)}</div>
                              <div className="wa-cartao-corpo">
                                <div className="wa-cartao-linha">
                                  <strong>{nomeOuTel(c)}</strong>
                                  <span>{horaLista(c.ultima_em)}</span>
                                </div>
                                {(c.nome || c.instagram) && (
                                  <div className="wa-cartao-tel">
                                    {c.nome ? formatarTel(c.tel) : ''}
                                    {c.instagram && <span className="wa-tag-ig">@{c.instagram}</span>}
                                  </div>
                                )}
                                <div className="wa-cartao-previa">{previaTexto(c.ultima)}</div>
                                <div className="wa-cartao-selos">
                                  {comprasLead[c.tel] && <span className="wa-tag-valor">{din(comprasLead[c.tel].total)}</span>}
                                  {variosNumeros && !filtroNumero && <span className="wa-tag-numero">{nomeNumero(numeroDe(c))}</span>}
                                  {c.nao_lidas > 0 && <span className="wa-badge">{c.nao_lidas}</span>}
                                  {c.ia_pausada && <span className="wa-selo-pausa">IA pausada</span>}
                                </div>
                              </div>
                            </button>
                            <select
                              className="wa-cartao-mover"
                              value={c.etapa}
                              onChange={(ev) => moverEtapa(c.tel, ev.target.value as EtapaId)}
                              aria-label="Mover para etapa"
                            >
                              {ETAPAS.map((op) => <option key={op.id} value={op.id}>{op.nome}</option>)}
                            </select>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* ===== Disparos ===== */}
          {aba === 'disparos' && (
            <section className="wa-secao-prompt">
              <header className="wa-topo">
                <div className="wa-topo-titulo">Disparos</div>
                <button className="wa-link so-celular" onClick={() => sair()}>Sair</button>
              </header>
              <AbaDisparos
                senha={senha}
                conversas={conversas}
                telInicial={telDisparo}
                onErro={tratarErro}
                onAbrirConversa={(tel) => abrirConversa(tel)}
              />
            </section>
          )}

          {/* ===== Prompt ===== */}
          {aba === 'prompt' && (
            <section className="wa-secao-prompt">
              <header className="wa-topo">
                <div className="wa-topo-titulo">Estratégias</div>
                <button className="wa-link so-celular" onClick={() => sair()}>Sair</button>
              </header>
              <AbaEstrategias senha={senha} onErro={tratarErro} />
            </section>
          )}


          {/* ===== Aprovar ===== */}
          {aba === 'aprovar' && (
            <section className="wa-secao-prompt">
              <header className="wa-topo">
                <div className="wa-topo-titulo">Aprovar pedidos</div>
                <button className="wa-link so-celular" onClick={() => sair()}>Sair</button>
              </header>
              <AbaAprovar senha={senha} onErro={tratarErro} onAbrirConversa={(tel) => abrirConversa(tel)} onContagem={setPedidosAprovar} />
            </section>
          )}

          {/* ===== Loja ===== */}
          {aba === 'loja' && (
            <section className="wa-secao-prompt">
              <header className="wa-topo">
                <div className="wa-topo-titulo">Loja</div>
                <button className="wa-link so-celular" onClick={() => sair()}>Sair</button>
              </header>
              <AbaLoja senha={senha} onErro={tratarErro} />
            </section>
          )}


          {/* ===== Assistente ===== */}
          {aba === 'assistente' && (
            <section className="wa-secao-prompt">
              <header className="wa-topo">
                <div className="wa-topo-titulo">Assistente</div>
                <button className="wa-link so-celular" onClick={() => sair()}>Sair</button>
              </header>
              <AbaAssistenteOperacao senha={senha} papel={papel ?? ""} onErro={tratarErro} />
            </section>
          )}

          {/* ===== Indicação ===== */}
          {aba === 'indicacao' && (
            <section className="wa-secao-prompt">
              <header className="wa-topo">
                <div className="wa-topo-titulo">Indicação</div>
                <button className="wa-link so-celular" onClick={() => sair()}>Sair</button>
              </header>
              <AbaIndicacao senha={senha} onErro={tratarErro} onAbrirConversa={(tel) => abrirConversa(tel)} />
            </section>
          )}

          {/* ===== Comercial ===== */}
          {aba === 'comercial' && (
            <section className="wa-secao-prompt">
              <header className="wa-topo">
                <div className="wa-topo-titulo">Comercial</div>
                <button className="wa-link so-celular" onClick={() => sair()}>Sair</button>
              </header>
              <AbaComercial senha={senha} onErro={tratarErro} onAbrirConversa={(tel) => abrirConversa(tel)} numeros={numeros} />
            </section>
          )}

          {/* ===== Esteira de aquecimento ===== */}
          {aba === 'esteira' && papel === 'dono' && <AbaEsteira senha={senha} onErro={tratarErro} />}

          {/* ===== Contingência ===== */}
          {aba === 'contingencia' && papel === 'dono' && (
            <section className="wa-secao-prompt">
              <header className="wa-topo">
                <div className="wa-topo-titulo">Contingência</div>
                <button className="wa-link so-celular" onClick={() => sair()}>Sair</button>
              </header>
              <AbaContingencia senha={senha} onErro={tratarErro} onIrEsteira={() => setAba('esteira')} />
            </section>
          )}

          {/* ===== Insights ===== */}
          {aba === 'insights' && (
            <section className="wa-secao-prompt">
              <header className="wa-topo">
                <div className="wa-topo-titulo">Insights</div>
                <button className="wa-link so-celular" onClick={() => sair()}>Sair</button>
              </header>
              <AbaInsights senha={senha} onErro={tratarErro} />
            </section>
          )}

          {/* ===== Financeiro ===== */}
          {aba === 'financeiro' && (
            <section className="wa-secao-prompt">
              <header className="wa-topo">
                <div className="wa-topo-titulo">Financeiro</div>
                <button className="wa-link so-celular" onClick={() => sair()}>Sair</button>
              </header>
              <AbaFinanceiro senha={senha} onErro={tratarErro} />
            </section>
          )}

          {/* ===== Ads ===== */}
          {aba === 'ads' && (
            <section className="wa-secao-prompt">
              <header className="wa-topo">
                <div className="wa-topo-titulo">Ads</div>
                <button className="wa-link so-celular" onClick={() => sair()}>Sair</button>
              </header>
              <AbaAds senha={senha} onErro={tratarErro} />
            </section>
          )}

          {/* ===== Adm ===== */}
          {aba === 'adm' && (
            <section className="wa-secao-prompt">
              <header className="wa-topo">
                <div className="wa-topo-titulo">Adm</div>
                <button className="wa-link so-celular" onClick={() => sair()}>Sair</button>
              </header>
              <AbaAdm senha={senha} onErro={tratarErro} />
            </section>
          )}

          {gerenciarRR && (
            <GerenciarRespostas
              senha={senha}
              respostas={respostas}
              onMudou={carregarRespostas}
              onFechar={() => setGerenciarRR(false)}
              onErro={tratarErro}
            />
          )}


          {/* ===== Abas embaixo (celular) ===== */}
          <nav className="wa-abas-baixo">{navegacao}</nav>
        </div>
      </div>
    </PapelCtx.Provider>
  );
}

/* ===== Estilos (layout de chat, identidade visual da Inner) ===== */

function Estilos() {
  return (
    <style>{`
      @import url('https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700&display=swap');
      :root {
        /* Identidade Inner: preto, branco e vermelho; roxo só como apoio */
        --wa-verde: #e3262f;
        --wa-verde-escuro: #b8161e;
        --wa-fundo-app: #f4f4f5;
        --wa-painel: #ffffff;
        --wa-topo: #ffffff;
        --wa-borda: #e7e7ea;
        --wa-texto: #0f0f11;
        --wa-texto-2: #6b6b74;
        --wa-chat: #f6f6f7;
        --wa-saida: #fff0ef;
        --wa-entrada: #ffffff;
        --wa-hover: #f6f6f7;
        --wa-ativo: #fdf1f1;
        --wa-sombra: 0 1px 2px rgba(15, 15, 17, 0.08);
        --in-preto: #0f0f11;
        --in-preto-2: #1c1c20;
        --in-vermelho: #e3262f;
        --in-vermelho-escuro: #b8161e;
        --in-roxo: #7b2ff7;
        --in-roxo-suave: #f3edff;
        --in-rosa: #e3262f;
        --in-laranja: #ff5a3c;
        --in-grad: linear-gradient(135deg, #ff4b3e 0%, #e3262f 50%, #b8161e 100%);
        --in-grad-botao: linear-gradient(135deg, #ec3a33 0%, #d61f28 100%);
        --in-suave: #f6f6f7;
      }
      * { box-sizing: border-box; }
      html, body { margin: 0; height: 100%; }
      body { background: var(--wa-fundo-app); color: var(--wa-texto);
        font-family: Poppins, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
      .wa-fundo, .wa-login { font-family: Poppins, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
      button { font: inherit; cursor: pointer; }

      /* position fixed cobre o cabeçalho e o rodapé do layout do site */
      .wa-fundo, .wa-login { position: fixed; inset: 0; z-index: 2147483000; overflow: auto; }

      /* Tema claro sempre: o site pode estar em modo escuro e pintar campos de preto */
      .wa-fundo, .wa-login { color-scheme: light; color: var(--wa-texto); }
      .wa-fundo input, .wa-fundo textarea, .wa-fundo select,
      .wa-login input {
        background-color: #fff; color: var(--wa-texto); -webkit-text-fill-color: var(--wa-texto); caret-color: var(--wa-texto);
      }
      .wa-fundo input::placeholder, .wa-fundo textarea::placeholder, .wa-login input::placeholder {
        color: #8696a0; -webkit-text-fill-color: #8696a0; opacity: 1;
      }
      .wa-fundo .wa-busca-campo input { background-color: transparent; }
      .wa-fundo .wa-cartao-mover { background-color: #f7f8fa; }

      /* Mídia, gravação e respostas rápidas */
      .wa-compositor { position: relative; flex: none; }
      .wa-icone-botao { width: 38px; height: 42px; flex: none; border: 0; background: transparent; color: #54656f; border-radius: 50%;
        display: flex; align-items: center; justify-content: center; cursor: pointer; }
      .wa-icone-botao:hover:not(:disabled) { color: var(--wa-texto); }
      .wa-icone-botao.ativo { color: var(--wa-verde); }
      .wa-icone-botao:disabled { opacity: .45; }
      .wa-midia-img { display: block; margin: -2px -3px 4px; }
      .wa-midia-img img { display: block; max-width: 100%; width: 320px; max-height: 340px; object-fit: cover; border-radius: 6px; }
      .wa-midia-video { display: block; width: 320px; max-width: 100%; max-height: 340px; border-radius: 6px; margin: -2px -3px 4px; background: #000; }
      .wa-midia-audio { display: block; width: 280px; max-width: 100%; height: 40px; margin: 2px 0 4px; }
      button.wa-midia-img { display: block; padding: 0; border: 0; background: none; cursor: zoom-in; }
      .wa-midia-audio-falha { display: flex; flex-wrap: wrap; gap: 6px 12px; align-items: center; font-size: 13px; color: var(--wa-texto-2); padding: 6px 2px; }
      .wa-foto-tela { position: fixed; inset: 0; z-index: 1000; background: rgba(10, 6, 20, .88); display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 16px; gap: 12px; }
      .wa-foto-tela img { max-width: 100%; max-height: calc(100vh - 90px); object-fit: contain; border-radius: 8px; cursor: default; }
      .wa-foto-acoes { display: flex; gap: 10px; }
      .wa-foto-acoes a, .wa-foto-acoes button { background: #fff; color: #1d1530; border: 0; border-radius: 999px; padding: 8px 16px; font: inherit; font-size: 14px; font-weight: 600; text-decoration: none; cursor: pointer; }
      .wa-midia-doc { display: flex; align-items: center; gap: 8px; background: rgba(0,0,0,.05); border-radius: 6px; padding: 10px; margin-bottom: 4px;
        color: inherit; text-decoration: none; min-width: 200px; }
      .wa-midia-doc svg { color: #e0533d; flex: none; }
      .wa-midia-doc span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; }
      .wa-anexo-barra { display: flex; align-items: center; gap: 12px; padding: 8px 16px; background: #fff; border-top: 1px solid var(--wa-borda); }
      .wa-anexo-previa { flex: none; max-width: 140px; }
      .wa-anexo-previa .wa-midia-img img, .wa-anexo-previa .wa-midia-video { width: 72px; height: 72px; object-fit: cover; margin: 0; }
      .wa-anexo-previa.tipo-audio { max-width: 240px; flex: 1; }
      .wa-anexo-previa .wa-midia-audio { width: 100%; margin: 0; }
      .wa-anexo-previa .wa-midia-doc { min-width: 0; margin: 0; padding: 8px; }
      .wa-anexo-info { flex: 1; min-width: 0; font-size: 13.5px; display: flex; flex-direction: column; gap: 2px; color: var(--wa-texto); }
      .wa-anexo-info small { color: var(--wa-texto-2); font-size: 12px; }
      .wa-modal-x { flex: none; width: 32px; height: 32px; border: 0; border-radius: 50%; background: #f0f2f5; color: #54656f; cursor: pointer; font-size: 14px; }
      .wa-rr-menu { position: absolute; left: 12px; right: 12px; bottom: 100%; margin-bottom: 6px; background: #fff; border-radius: 10px;
        box-shadow: 0 4px 22px rgba(11,20,26,.18); max-height: 300px; overflow-y: auto; z-index: 5; display: flex; flex-direction: column; padding: 4px; }
      .wa-rr-op { display: flex; flex-direction: column; gap: 2px; text-align: left; border: 0; background: transparent; padding: 8px 10px; border-radius: 6px;
        cursor: pointer; font: inherit; color: inherit; }
      .wa-rr-op:hover, .wa-rr-op:focus { background: #f0f2f5; outline: 0; }
      .wa-rr-op b { font-size: 13.5px; color: var(--wa-verde-escuro); }
      .wa-rr-op span { font-size: 13.5px; color: var(--wa-texto-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .wa-rr-vazio { padding: 10px; font-size: 13.5px; color: var(--wa-texto-2); }
      .wa-rr-gerenciar { border: 0; border-top: 1px solid #f0f2f5; background: transparent; padding: 10px; color: var(--wa-verde-escuro); font: inherit;
        font-size: 13.5px; font-weight: 600; cursor: pointer; text-align: left; }
      .rr-midia { font-style: normal; font-size: 11px; font-weight: 600; background: #e7f6f2; color: #075e54; border-radius: 4px; padding: 1px 5px; margin-right: 6px; }
      .wa-gravando { flex: 1; display: flex; align-items: center; gap: 10px; }
      .wa-rec-ponto { width: 10px; height: 10px; border-radius: 50%; background: #e53935; animation: wa-pisca 1s infinite; }
      @keyframes wa-pisca { 50% { opacity: .2; } }
      .wa-rec-tempo { font-variant-numeric: tabular-nums; font-size: 15px; }
      .wa-rec-texto { flex: 1; color: var(--wa-texto-2); font-size: 14px; }
      .wa-enviar.wa-enviar-ativo { color: var(--wa-verde); }
      .wa-modal-fundo { position: fixed; inset: 0; background: rgba(11,20,26,.45); z-index: 50; display: flex; align-items: center; justify-content: center; padding: 16px; }
      .wa-modal { background: #fff; border-radius: 12px; width: 100%; max-width: 560px; max-height: calc(100dvh - 32px); display: flex; flex-direction: column;
        box-shadow: 0 10px 40px rgba(0,0,0,.25); color: var(--wa-texto); }
      .wa-modal-topo { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 14px 16px; border-bottom: 1px solid var(--wa-borda); }
      .wa-modal-topo b { font-size: 16px; font-weight: 600; }
      .wa-modal-corpo { padding: 16px; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; }
      .rr-lista { display: flex; flex-direction: column; gap: 6px; }
      .rr-item { display: flex; align-items: center; gap: 10px; border: 1px solid #e9edef; border-radius: 8px; padding: 8px 10px; }
      .rr-item-corpo { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
      .rr-item-corpo b { font-size: 14px; color: var(--wa-verde-escuro); }
      .rr-item-corpo span { font-size: 13px; color: var(--wa-texto-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .rr-item-acoes { display: flex; gap: 2px; flex: none; }
      .wa-fundo .wa-modal .wa-link { color: var(--wa-verde-escuro); }
      .wa-fundo .wa-modal .wa-link.rr-apagar { color: #b42318; }
      .rr-ia { font-style: normal; font-size: 11px; font-weight: 600; background: #eef2ff; color: #4338ca; border-radius: 4px; padding: 1px 6px; margin-left: 8px; vertical-align: 1px; }
      .rr-ia-check { flex-direction: row !important; align-items: center; gap: 10px !important; cursor: pointer; }
      .rr-ia-check input { width: 18px; height: 18px; accent-color: var(--wa-verde); flex: none; }
      .rr-ia-check span { font-weight: 500 !important; color: var(--wa-texto) !important; }
      .rr-anexo { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
      .rr-anexo-previa { max-width: 260px; }
      .rr-anexo-previa .wa-midia-img img { width: 160px; height: 120px; margin: 0; }
      @media (max-width: 760px) {
        .wa-icone-botao { width: 34px; height: 46px; }
        .wa-anexo-barra { padding: 8px 10px; border-top: 0; border-radius: 12px; margin: 0 6px 4px; box-shadow: var(--wa-sombra); }
        .wa-rr-menu { left: 6px; right: 6px; }
        .wa-gravando { background: #fff; border-radius: 24px; padding-left: 6px; box-shadow: var(--wa-sombra); }
        .wa-modal-fundo { align-items: flex-end; padding: 0; }
        .wa-modal { border-radius: 14px 14px 0 0; max-height: 92dvh; }
        .rr-item { flex-wrap: wrap; }
      }
      /* Assistente */
      .as-tela { flex: 1; min-height: 0; display: flex; flex-direction: column; background: #f7f8fa; }
      .as-rolagem { flex: 1; min-height: 0; overflow-y: auto; }
      .as-conteudo { max-width: 820px; margin: 0 auto; padding: 20px 16px 12px; display: flex; flex-direction: column; gap: 12px; }
      .as-cabecalho { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; }
      .as-cabecalho h2 { margin: 0 0 4px; font-size: 20px; font-weight: 600; }
      .as-cabecalho p { margin: 0; color: var(--wa-texto-2); font-size: 14px; }
      .as-sugestoes { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 8px; }
      .as-sugestao { text-align: left; background: #fff; border: 1px solid #e3e7ea; border-radius: 10px; padding: 12px; font: inherit; font-size: 14px;
        color: var(--wa-texto); cursor: pointer; }
      .as-sugestao:hover { border-color: var(--wa-verde); }
      .as-msg { display: flex; }
      .as-msg > div { max-width: 88%; border-radius: 12px; padding: 10px 14px; font-size: 14.5px; line-height: 1.5; }
      .as-eu { justify-content: flex-end; }
      .as-eu > div { background: var(--wa-verde-escuro); color: #fff; white-space: pre-wrap; border-bottom-right-radius: 4px; }
      .as-claude > div { background: #fff; color: var(--wa-texto); box-shadow: 0 1px 2px rgba(0,0,0,.06); border-bottom-left-radius: 4px; }
      .as-texto p { margin: 0 0 6px; } .as-texto p:last-child { margin-bottom: 0; }
      .as-item { padding-left: 16px; position: relative; margin-bottom: 3px; }
      .as-item::before { content: '•'; position: absolute; left: 4px; color: var(--wa-verde-escuro); }
      .as-titulo { font-weight: 700; margin: 6px 0 4px; }
      .as-espaco { height: 4px; }
      .as-consultas { display: block; font-size: 11.5px; color: var(--wa-texto-2); margin-bottom: 4px; }
      .as-pensando { display: flex; gap: 4px; padding: 14px 16px !important; }
      .as-pensando i { width: 7px; height: 7px; border-radius: 50%; background: #9aa5ab; animation: as-pula 1s infinite ease-in-out; }
      .as-pensando i:nth-child(2) { animation-delay: .15s; } .as-pensando i:nth-child(3) { animation-delay: .3s; }
      @keyframes as-pula { 0%, 80%, 100% { opacity: .3; transform: translateY(0); } 40% { opacity: 1; transform: translateY(-3px); } }
      .as-proposta { background: #fff; border: 1.5px solid #c4ebd3; border-radius: 12px; padding: 12px 14px; display: flex; flex-direction: column; gap: 10px; }
      .as-proposta.status-aplicada { border-color: #e3e7ea; opacity: .85; }
      .as-proposta.status-descartada, .as-proposta.status-falhou { border-color: #e3e7ea; opacity: .7; }
      .as-proposta-topo { display: flex; flex-direction: column; gap: 3px; }
      .as-proposta-topo i { font-style: normal; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: #1a7f4b; }
      .as-proposta-topo b { font-size: 14.5px; font-weight: 600; }
      .as-diff { display: flex; flex-direction: column; gap: 6px; }
      .as-bloco { border-radius: 8px; padding: 8px 10px; }
      .as-bloco small { display: block; font-size: 11px; font-weight: 700; text-transform: uppercase; margin-bottom: 4px; }
      .as-bloco pre { margin: 0; white-space: pre-wrap; word-break: break-word; font: inherit; font-size: 13.5px; max-height: 260px; overflow-y: auto; }
      .as-bloco.as-antes { background: #fdecea; color: #7a1c14; }
      .as-bloco.as-depois { background: #e7f6ee; color: #0b3d24; }
      .as-tabela { border-collapse: collapse; font-size: 13.5px; }
      .as-tabela td { padding: 3px 8px 3px 0; }
      span.as-antes, td.as-antes { color: #b42318; text-decoration: line-through; }
      span.as-depois, td.as-depois { color: #1a7f4b; font-weight: 700; }
      .as-linha { font-size: 14px; }
      .as-nota { color: var(--wa-texto-2); font-size: 12.5px; }
      .as-proposta-acoes { display: flex; justify-content: flex-end; gap: 8px; }
      .as-proposta-status { font-size: 13px; font-weight: 600; color: var(--wa-texto-2); }
      .as-proposta-status.aplicada { color: #1a7f4b; }
      .as-proposta-status.falhou { color: #b42318; }
      .as-soltas { display: flex; flex-direction: column; gap: 8px; }
      .as-soltas > small { font-size: 12px; font-weight: 700; color: var(--wa-texto-2); text-transform: uppercase; }
      .as-rodape { flex: none; display: flex; align-items: flex-end; gap: 8px; padding: 10px 16px; background: #f0f2f5; border-top: 1px solid var(--wa-borda); }
      .as-rodape textarea { flex: 1; resize: none; border: 0; border-radius: 10px; padding: 11px 14px; font: inherit; font-size: 15px; line-height: 1.4;
        max-height: 160px; outline: none; background: #fff; color: var(--wa-texto); -webkit-text-fill-color: var(--wa-texto); }
      @media (max-width: 760px) {
        .as-sugestoes { grid-template-columns: 1fr; }
        .as-msg > div { max-width: 94%; }
        .as-rodape { padding: 8px; }
        .as-rodape textarea { font-size: 16px; border-radius: 22px; }
      }
      /* Comercial */
      .com-hoje { background: linear-gradient(135deg, #e7f6ee, #f3fbf6); border: 1px solid #c4ebd3; border-radius: 12px; padding: 16px; display: flex; flex-direction: column; gap: 12px; }
      .com-hoje-topo { display: flex; justify-content: space-between; gap: 16px; flex-wrap: wrap; align-items: flex-end; }
      .com-hoje-rotulo { font-size: 13px; font-weight: 700; color: #1a7f4b; text-transform: uppercase; letter-spacing: .04em; }
      .com-hoje-numeros { display: flex; gap: 28px; flex-wrap: wrap; margin-top: 6px; }
      .com-hoje-numeros > div { display: flex; flex-direction: column; }
      .com-hoje-numeros strong { font-size: 36px; line-height: 1.05; font-weight: 700; color: #0b3d24; font-variant-numeric: tabular-nums; }
      .com-hoje-numeros > div:first-child strong { font-size: 44px; }
      .com-hoje-numeros span { font-size: 13px; color: #3b5a48; }
      .com-hoje-comp { display: flex; flex-direction: column; align-items: flex-end; font-size: 22px; font-weight: 700; text-align: right; }
      .com-hoje-comp.pos { color: #1a7f4b; } .com-hoje-comp.neg { color: #b42318; }
      .com-hoje-comp small { font-size: 12px; font-weight: 400; color: #3b5a48; max-width: 220px; }
      .com-hoje-lista { display: flex; flex-direction: column; gap: 4px; max-height: 260px; overflow-y: auto; }
      .com-lead { display: flex; align-items: center; gap: 10px; background: #fff; border: 0; border-radius: 8px; padding: 8px 10px; font: inherit; color: inherit;
        cursor: pointer; text-align: left; box-shadow: 0 1px 1px rgba(0,0,0,.04); }
      .com-lead:hover { background: #f7f8fa; }
      .com-lead-hora { font-variant-numeric: tabular-nums; font-size: 13px; color: var(--wa-texto-2); flex: none; width: 42px; }
      .com-lead-nome { flex: 1; min-width: 0; font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .com-lead i, .com-cliente i { font-style: normal; }
      .com-tag-ad { font-style: normal; font-size: 11px; font-weight: 700; background: #eef2ff; color: #4338ca; border-radius: 4px; padding: 2px 6px; flex: none; }
      .com-lead .wa-tag-etapa { flex: none; }
      .com-cards { grid-template-columns: repeat(4, minmax(0, 1fr)); }
      .com-tabela { font-variant-numeric: tabular-nums; }
      .com-tabela td:nth-child(n+3), .com-tabela th:nth-child(n+3) { text-align: right; }
      .com-tabela tfoot td { font-weight: 700; border-top: 2px solid #e9edef; }
      .com-tabela th:nth-child(2) { text-align: left; }
      .com-linha-hoje td { background: #f0faf4; }
      .com-linha-hoje td:first-child { box-shadow: inset 3px 0 0 #25d366; }
      .com-barra-celula { display: flex; align-items: center; gap: 8px; min-width: 140px; }
      .com-barra { display: block; height: 10px; border-radius: 3px; background: #25d366; min-width: 2px; max-width: 75%; }
      .com-cliente { width: 100%; background: #fff; cursor: pointer; font: inherit; color: inherit; text-align: left; }
      .com-cliente:hover { background: #f7f8fa; }
      .com-cliente .wa-tag-ig { margin-left: 8px; }
      .com-funil { display: flex; flex-direction: column; gap: 8px; }
      .com-funil-linha { display: grid; grid-template-columns: 190px 1fr 40px; align-items: center; gap: 10px; font-size: 14px; }
      .com-funil-nome { display: flex; align-items: center; gap: 8px; }
      .com-funil-nome i { width: 8px; height: 8px; border-radius: 50%; flex: none; }
      .com-funil-trilho { height: 10px; background: #f0f2f5; border-radius: 3px; overflow: hidden; }
      .com-funil-trilho i { display: block; height: 100%; border-radius: 3px; min-width: 2px; }
      .com-funil-linha b { text-align: right; font-variant-numeric: tabular-nums; }
      @media (max-width: 900px) { .com-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
      @media (max-width: 560px) {
        .com-hoje-numeros { gap: 18px; }
        .com-hoje-numeros strong { font-size: 30px; }
        .com-hoje-numeros > div:first-child strong { font-size: 38px; }
        .com-hoje-comp { align-items: flex-start; text-align: left; }
        .com-funil-linha { grid-template-columns: 130px 1fr 32px; font-size: 13px; }
      }
      /* Financeiro */
      .fin-periodos { display: flex; flex-wrap: wrap; gap: 6px; }
      .fin-datas { display: flex; gap: 10px; flex-wrap: wrap; }
      .fin-datas label, .fin-campos label { display: flex; flex-direction: column; gap: 4px; }
      .fin-datas span { font-size: 12.5px; font-weight: 600; color: #3b4a54; }
      .fin-datas input { height: 38px; border: 1px solid #d1d7db; border-radius: 6px; padding: 0 10px; font: inherit; background: #fff; color: var(--wa-texto); }
      .fin-lancar-topo { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; flex-wrap: wrap; }
      .fin-ultimos { display: flex; gap: 14px; flex-wrap: wrap; font-size: 12.5px; color: var(--wa-texto-2); }
      .fin-botoes { display: flex; gap: 8px; flex-wrap: wrap; }
      .fin-form { display: flex; flex-direction: column; gap: 12px; }
      .fin-tipo { display: inline-flex; background: #f0f2f5; border-radius: 10px; padding: 3px; align-self: flex-start; }
      .fin-tipo button { border: 0; background: transparent; padding: 7px 14px; border-radius: 8px; font: inherit; font-size: 14px; font-weight: 600; color: #54656f; cursor: pointer; }
      .fin-tipo button.ativo { background: #fff; color: var(--wa-verde-escuro); box-shadow: 0 1px 2px rgba(0,0,0,.12); }
      .fin-atalhos { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
      .fin-atalhos > span { font-size: 13px; color: var(--wa-texto-2); }
      .fin-campos { display: grid !important; grid-template-columns: 1fr 1fr; gap: 10px; }
      .fin-campos .fin-obs { grid-column: 1 / -1; }
      .fin-alerta { background: #fff7e6; border: 1px solid #f5d38a; border-radius: 10px; padding: 10px 14px; display: flex; flex-direction: column; gap: 6px; font-size: 13.5px; color: #6b4a00; }
      .fin-alerta > div { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; }
      .wa-fundo .fin-alerta .wa-link { color: #8a5a00; font-weight: 600; padding: 0; text-decoration: underline; }
      .fin-cards { grid-template-columns: repeat(5, minmax(0, 1fr)) !important; }
      .fin-pos { color: #1a7f4b !important; }
      .fin-neg { color: #b42318 !important; }
      .est-novo { padding: 6px 12px; font-size: 13px; }
      .esq-editar-etapas { margin-left: auto; padding: 6px 12px; font-size: 13px; }
      .esq-dica-etapas { margin: 0; font-size: 13px; color: var(--wa-texto-2); }
      .esq-etapa-linha { display: grid; grid-template-columns: auto auto 1fr auto auto; gap: 8px; align-items: center; padding-bottom: 8px; border-bottom: 1px solid var(--wa-borda); }
      .esq-etapa-linha input { font: inherit; font-size: 14px; padding: 7px 10px; border: 1px solid var(--wa-borda); border-radius: 8px; min-width: 0; }
      .esq-ordem { display: flex; flex-direction: column; gap: 2px; }
      .esq-ordem button { border: 1px solid var(--wa-borda); background: #fff; border-radius: 5px; width: 24px; height: 18px; font-size: 11px; line-height: 1; cursor: pointer; padding: 0; }
      .esq-ordem button:disabled { opacity: .3; cursor: default; }
      .esq-cores { display: grid; grid-template-columns: repeat(5, 14px); gap: 4px; }
      .esq-cores button { width: 14px; height: 14px; border-radius: 50%; border: 0; cursor: pointer; padding: 0; }
      .esq-cores button.ativo { box-shadow: 0 0 0 2px #fff, 0 0 0 4px #111b21; }
      .esq-etapa-qtd { font-size: 12px; color: var(--wa-texto-2); background: #f0f2f5; border-radius: 10px; padding: 1px 8px; }
      .esq-barra { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; padding: 10px 14px 0; }
      .esq-busca { flex: 0 1 300px; font: inherit; font-size: 14px; padding: 8px 12px; border: 1px solid var(--wa-borda); border-radius: 18px; background: #fff; }
      .esq-resumo { display: flex; gap: 12px; flex-wrap: wrap; font-size: 12.5px; color: var(--wa-texto-2); }
      .esq-resumo span { display: flex; align-items: center; gap: 5px; }
      .esq-resumo i { width: 8px; height: 8px; border-radius: 50%; }
      .esq-cartao { padding: 10px 12px; cursor: pointer; }
      .esq-cartao-topo { display: flex; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
      .esq-cartao-topo strong { font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .esq-cartao-topo span { font-size: 11.5px; color: var(--wa-texto-2); flex: none; }
      .esq-dados { display: grid; grid-template-columns: auto 1fr; gap: 3px 8px; margin: 0; font-size: 12.5px; }
      .esq-dados dt { color: var(--wa-texto-2); }
      .esq-dados dd { margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--wa-texto); }
      .esq-status { font-style: normal; font-size: 11.5px; font-weight: 600; padding: 1px 7px; border-radius: 99px; background: #eef0f2; color: #54656f; }
      .esq-status.ok { background: #dcfce7; color: #166534; }
      .esq-status.meio { background: #fef3c7; color: #92400e; }
      .esq-status.ruim { background: #fee2e2; color: #991b1b; }
      .esq-obs { margin: 6px 0 0; font-size: 12px; color: var(--wa-texto-2); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
      .esq-form .est-campo input, .esq-form .est-campo select, .esq-obs-campo { font: inherit; font-size: 14px; padding: 8px 10px; border: 1px solid var(--wa-borda); border-radius: 8px; background: #fff; color: var(--wa-texto); }
      .esq-duas { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
      .esq-apagar { margin-right: auto; color: #b42318; }
      .esq-email { font-size: 12px; color: var(--wa-texto-2); margin: -4px 0 6px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .esq-grupo { margin-top: 6px; }
      .esq-grupo > small { display: block; font-size: 10.5px; text-transform: uppercase; letter-spacing: .04em; color: var(--wa-texto-2); margin-bottom: 2px; }
      .esq-linha { display: flex; justify-content: space-between; align-items: center; gap: 6px; font-size: 12.5px; padding: 1px 0; }
      .esq-linha span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .esq-linha em { flex: none; }
      .esq-vazio { color: #8696a0; font-style: italic; }
      .esq-bloco { display: flex; flex-direction: column; gap: 6px; padding: 10px; border: 1px solid var(--wa-borda); border-radius: 10px; }
      .esq-bloco-topo { display: flex; justify-content: space-between; align-items: center; font-size: 14px; }
      .esq-item { display: grid; grid-template-columns: 1fr 150px 30px; gap: 6px; align-items: center; }
      .esq-item-num { grid-template-columns: 1fr 1fr 1fr 30px; padding-bottom: 8px; border-bottom: 1px dashed var(--wa-borda); }
      .esq-item-num > input { grid-column: 1 / -1; }
      .esq-dd-bm { display: flex; justify-content: space-between; gap: 6px; }
      .esq-dd-bm span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
      .esq-irmaos { display: block; margin-top: 6px; font-size: 11.5px; color: var(--wa-texto-2); }
      .esq-item input, .esq-item select, .esq-etapa input:not([type=color]) { font: inherit; font-size: 14px; padding: 7px 9px; border: 1px solid var(--wa-borda); border-radius: 8px; background: #fff; color: var(--wa-texto); min-width: 0; }
      .esq-tirar { width: 30px; height: 30px; border: 0; border-radius: 8px; background: #f0f2f5; color: #54656f; cursor: pointer; font-size: 13px; }
      .esq-tirar:disabled { opacity: .35; cursor: default; }
      .esq-etapa { display: grid; grid-template-columns: 34px 1fr 28px 30px 30px 30px; gap: 6px; align-items: center; }
      .esq-etapa input[type=color] { width: 34px; height: 32px; padding: 0; border: 1px solid var(--wa-borda); border-radius: 8px; background: #fff; cursor: pointer; }
      .esq-add-etapa { align-self: flex-start; }
      @media (max-width: 760px) { .esq-item { grid-template-columns: 1fr 1fr 30px; } .esq-item-num { grid-template-columns: 1fr 1fr 30px; } .esq-item-num > select:nth-of-type(3) { grid-column: 1 / 3; } .esq-etapa .esq-etapa-qtd { display: none; } .esq-etapa { grid-template-columns: 34px 1fr 30px 30px 30px; } }
      @media (max-width: 760px) { .esq-etapa-linha { grid-template-columns: auto 1fr auto; } .esq-cores { grid-column: 1 / -1; grid-row: 2; grid-template-columns: repeat(10, 18px); } .esq-cores button { width: 18px; height: 18px; } .esq-etapa-qtd { display: none; } .esq-contador, .esq-so-pc { display: none; } .est-novo { white-space: nowrap; } .esq-duas { grid-template-columns: 1fr; } .esq-form input, .esq-form select, .esq-obs-campo { font-size: 16px !important; } }
      .fup-bloco { display: flex; flex-direction: column; gap: 6px; margin-top: 4px; }
      .fup-bloco > b { font-size: 14px; }
      .fup-editor { display: flex; flex-direction: column; gap: 6px; }
      .fu-grade { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 14px; margin: 12px 0; }
      .fu-cartao { border: 1px solid var(--wa-borda); border-radius: 12px; padding: 14px; display: grid; gap: 10px; align-content: start; background: var(--wa-fundo-card, #fff); }
      .fu-cartao.desligado { opacity: .65; }
      .fu-cartao-topo { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; }
      .fu-cartao-topo b { font-size: 16px; display: block; }
      .fu-cartao-topo small { color: var(--wa-texto-2); font-size: 12.5px; }
      .wa-interruptor.compacto { padding: 0; border: 0; }
      .fu-tipos { display: flex; flex-wrap: wrap; gap: 6px; }
      .fu-tempos { margin: 0; }
      .fu-texto { width: 100%; box-sizing: border-box; padding: 9px 10px; border: 1px solid var(--wa-borda); border-radius: 8px; font: inherit; resize: vertical; background: var(--wa-fundo-card, #fff); color: inherit; }
      .fu-audio { display: grid; gap: 8px; }
      .fu-audio audio { width: 100%; height: 40px; }
      .fu-audio-botoes { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
      .fu-gravando { animation: fu-pulso 1.2s ease-in-out infinite; }
      @keyframes fu-pulso { 50% { opacity: .7; } }
      .fu-arquivo { position: relative; overflow: hidden; display: inline-flex; align-items: center; cursor: pointer; }
      .fu-arquivo input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
      .fu-arquivo.desativado { opacity: .5; pointer-events: none; }
      .fu-teste { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding-top: 6px; border-top: 1px dashed var(--wa-borda); }
      .fu-teste input { flex: 1 1 200px; min-width: 0; padding: 8px 10px; border: 1px solid var(--wa-borda); border-radius: 8px; font: inherit; background: var(--wa-fundo-card, #fff); color: inherit; }
      .fu-teste small { flex-basis: 100%; color: var(--wa-texto-2); font-size: 12px; }
      .fu-resumo { margin-top: 2px; }
      .com-pipeline td { vertical-align: middle; }
      .com-pct { color: var(--wa-texto-2, #6b6280); font-weight: 500; font-size: 12px; margin-left: 4px; }
      .com-pipeline td:last-child { display: flex; align-items: center; gap: 8px; }
      .com-funil-mini { flex: 1; min-width: 60px; max-width: 220px; }
      .com-sub { margin: 16px 0 8px; font-size: 14px; }
      .fin-num { padding: 4px 6px; border: 1px solid var(--wa-borda); border-radius: 6px; font: inherit; font-size: 12.5px; background: var(--wa-fundo-card, #fff); color: inherit; max-width: 130px; }
      .adm-topo > .wa-botao-sec { white-space: nowrap; }
      .ins-quando { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; color: var(--wa-texto-2); font-size: 13px; margin-bottom: 10px; }
      .ins-grade { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 14px; }
      .ins-cartao { border: 1px solid var(--wa-borda); border-left: 4px solid #7b2ff7; border-radius: 12px; padding: 14px 16px; background: var(--wa-fundo-card, #fff); display: grid; gap: 6px; align-content: start; }
      .ins-cartao.alerta { border-left-color: #ea580c; }
      .ins-cartao.positivo { border-left-color: #16a34a; }
      .ins-topo { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; }
      .ins-tipo { font-size: 12px; font-weight: 600; color: var(--wa-texto-2); text-transform: uppercase; letter-spacing: .03em; }
      .ins-destaque { font-size: 20px; color: #7b2ff7; white-space: nowrap; }
      .ins-cartao.alerta .ins-destaque { color: #ea580c; }
      .ins-cartao.positivo .ins-destaque { color: #16a34a; }
      .ins-cartao h3 { margin: 0; font-size: 16px; }
      .ins-cartao p { margin: 0; font-size: 14px; line-height: 1.5; color: var(--wa-texto, inherit); }
      .ins-acao { padding: 8px 10px; background: #f6f2fd; border-radius: 8px; font-size: 13.5px !important; }
      .ins-anteriores { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-top: 16px; font-size: 13px; color: var(--wa-texto-2); }
      .fup-editor textarea { font: inherit; font-size: 13.5px; line-height: 1.45; padding: 10px 12px; border: 1px solid var(--wa-borda); border-radius: 10px; resize: vertical; min-height: 150px; background: #fff; color: var(--wa-texto); }
      .fup-acoes { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
      .fup-acoes small { flex: 1; min-width: 200px; font-size: 12px; color: var(--wa-texto-2); }
      .fup-previa { background: #f5f3ff; border: 1px solid #ddd6fe; border-radius: 10px; padding: 10px 12px; font-size: 14px; }
      .fup-previa small { display: block; font-size: 12px; color: var(--wa-texto-2); margin-bottom: 4px; }
      .fup-previa p { margin: 0; white-space: pre-wrap; }
      .fup-previa.erro { background: #fef2f2; border-color: #fecaca; color: #991b1b; }
      .btn-abrir-link { display: inline-flex; align-items: center; gap: 5px; padding: 5px 10px; border-radius: 99px; border: 1px solid var(--wa-borda); background: #fff; color: var(--wa-verde-escuro, #7b2ff7); font-size: 12.5px; font-weight: 600; text-decoration: none; white-space: nowrap; cursor: pointer; }
      .btn-abrir-link:hover { background: #f5f3ff; }
      .btn-abrir-link.compacto { padding: 2px 8px; font-size: 11.5px; }
      .wa-links-msg { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 6px; }
      .wa-link-texto { color: #2563eb; word-break: break-all; }
      .apr-nome-edit { display: flex; gap: 6px; align-items: center; }
      .apr-nome-edit input { font: inherit; font-size: 14px; padding: 6px 8px; border: 1px solid var(--wa-borda); border-radius: 8px; background: #fff; color: var(--wa-texto); min-width: 0; width: 100%; }
      .apr-add-itens { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; font-size: 13px; color: var(--wa-texto-2); }
      .apr-topo-acoes { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
      .apr-link-fixo { align-items: center; }
      .ped-modal { max-width: 640px; }
      .ped-link { display: flex; gap: 8px; align-items: center; }
      .ped-link input { flex: 1; min-width: 0; }
      .ped-linha { display: grid; grid-template-columns: 22px 1fr 90px 100px; gap: 6px; align-items: center; }
      .ped-linha input:not([type=checkbox]) { font: inherit; font-size: 14px; padding: 7px 9px; border: 1px solid var(--wa-borda); border-radius: 8px; background: #fff; color: var(--wa-texto); min-width: 0; }
      .ped-linha input[type=checkbox] { width: 18px; height: 18px; accent-color: #7b2ff7; }
      .ped-linha.desmarcada input:not([type=checkbox]) { opacity: .45; }
      .ped-serv { grid-column: 2 / -1; font-size: 11.5px; color: var(--wa-texto-2); margin-top: -2px; }
      .wa-botao-pedido span[aria-hidden] { font-weight: 700; font-size: 16px; line-height: 1; }
      @media (max-width: 760px) { .ped-linha { grid-template-columns: 22px 1fr 70px 80px; } .ped-linha input:not([type=checkbox]) { font-size: 16px; } }
      .adm-nota-franquia { margin: -4px 0 0; font-size: 13px; color: var(--wa-texto-2); }
      .adm-franquia { display: flex; flex-direction: column; gap: 6px; padding-bottom: 10px; border-bottom: 1px solid var(--wa-borda); }
      .adm-franquia-nome { margin-right: 6px; }
      .adm-franquia-extra { font-size: 12px; color: var(--wa-texto-2); }
      .roi-aviso { background: #fff7e6; border: 1px solid #f5c26b; color: #7a4b00; border-radius: 10px; padding: 10px 14px; font-size: 14px; }
      .roi-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 10px; }
      .roi-card { gap: 2px !important; }
      .roi-card.melhor { outline: 2px solid var(--wa-verde); }
      .roi-card-topo { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; margin-bottom: 6px; }
      .roi-card-topo b { display: block; font-size: 16px; }
      .roi-card-topo small { color: var(--wa-texto-2); font-size: 12px; }
      .roi-card > strong { font-size: 26px; }
      .roi-selo { font-style: normal; font-size: 11px; font-weight: 600; padding: 3px 8px; border-radius: 99px; background: #ede9fe; color: #5b21b6; white-space: nowrap; }
      .roi-mini { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--wa-borda, #e9edef); }
      .roi-mini div { display: flex; flex-direction: column; }
      .roi-mini span { font-size: 11px; color: var(--wa-texto-2); }
      .roi-mini b { font-size: 14px; }
      .roi-tabela th:first-child { text-align: left; font-weight: 500; color: var(--wa-texto-2); white-space: nowrap; }
      .roi-tabela td, .roi-tabela thead th { text-align: right; white-space: nowrap; }
      .roi-tabela .melhor { background: #f5f3ff; }
      .roi-form { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; align-items: end; }
      .roi-form label, .est-campo { display: flex; flex-direction: column; gap: 4px; font-size: 13px; color: var(--wa-texto-2); }
      .roi-form input, .roi-form select, .est-campo input, .est-campo select { font: inherit; font-size: 14px; color: var(--wa-texto, #111b21); padding: 8px 10px; border: 1px solid var(--wa-borda, #d1d7db); border-radius: 8px; background: #fff; }
      .roi-form-largo { grid-column: span 3; }
      .roi-sem-numero { border-color: #f5c26b !important; background: #fff7e6 !important; }
      .roi-inativo { opacity: .6; }
      .roi-bloco-topo { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
      .roi-bloco-topo h3 { margin: 0; }
      .est-abas { display: flex; gap: 8px; flex-wrap: wrap; padding: 12px 20px 0; max-width: 1020px; width: 100%; margin: 0 auto; box-sizing: border-box; }
      .est-tel, .est-dica { color: var(--wa-texto-2); font-size: 12px; }
      .est-prompt textarea { min-height: 260px; }
      .est-pacotes { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 8px; }
      .est-pacote { display: grid; grid-template-columns: auto 1fr; column-gap: 8px; align-items: center; padding: 10px; border: 1px solid var(--wa-borda, #d1d7db); border-radius: 10px; cursor: pointer; color: var(--wa-texto, #111b21); }
      .est-pacote.ativo { border-color: #7c3aed; background: #f5f3ff; }
      .est-pacote input { grid-row: span 3; }
      .est-pacote span { font-size: 13px; }
      .est-pacote small { font-size: 12px; color: #067647; }
      .est-resumo { display: flex; gap: 12px; align-items: baseline; font-size: 14px; color: var(--wa-texto-2); }
      .est-preco { max-width: 200px; }
      .est-nome { flex: 1; max-width: 320px; }
      .est-itens input { font: inherit; font-size: 14px; padding: 6px 8px; border: 1px solid var(--wa-borda, #d1d7db); border-radius: 6px; width: 100%; min-width: 70px; box-sizing: border-box; }
      .est-itens .est-serv { max-width: 90px; }
      .est-serv-nome { display: block; font-size: 11px; color: var(--wa-texto-2); max-width: 260px; white-space: normal; margin-top: 2px; }
      @media (max-width: 760px) {
        .roi-form { grid-template-columns: 1fr 1fr; }
        .roi-form-largo { grid-column: span 2; }
        .est-abas { padding: 10px 10px 0; }
        .roi-form input, .roi-form select, .est-campo input, .est-campo select { font-size: 16px; }
      }
      .fin-tabela-rolagem { overflow-x: auto; margin: 0 -4px; padding: 0 4px; }
      .ads-barra { display: flex; gap: 10px; align-items: center; justify-content: space-between; flex-wrap: wrap; }
      .ads-periodos { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
      .ads-datas { display: inline-flex; gap: 6px; }
      .ads-datas input { padding: 5px 8px; border: 1px solid var(--wa-borda); border-radius: 8px; background: transparent; color: var(--wa-texto); }
      .ads-niveis { display: flex; border-bottom: 1px solid var(--wa-borda); margin-top: 16px; overflow-x: auto; }
      .ads-niveis button { background: none; border: 0; border-bottom: 3px solid transparent; padding: 10px 16px; font-weight: 600; color: var(--wa-texto-2); cursor: pointer; white-space: nowrap; font-size: 14px; }
      .ads-niveis button.ativo { color: var(--wa-texto); border-bottom-color: #1877f2; }
      .ads-niveis button i { font-style: normal; margin-left: 8px; font-size: 11px; background: #1877f2; color: #fff; border-radius: 10px; padding: 1px 7px; }
      .ads-niveis button small { font-weight: 400; }
      .ads-filtros { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; margin: 10px 0; }
      .ads-busca { flex: 1; min-width: 180px; max-width: 320px; padding: 7px 10px; border: 1px solid var(--wa-borda); border-radius: 8px; background: transparent; color: var(--wa-texto); }
      .ads-check { display: inline-flex; gap: 6px; align-items: center; font-size: 13px; color: var(--wa-texto-2); }
      .ads-tabela { min-width: 1350px; font-variant-numeric: tabular-nums; font-size: 13px; }
      .ads-tabela th { cursor: pointer; user-select: none; white-space: nowrap; }
      .ads-tabela td, .ads-tabela th { text-align: right; white-space: nowrap; }
      .ads-tabela .ads-nome, .ads-tabela .ads-esq { text-align: left; }
      .ads-tabela td.ads-nome { display: flex; align-items: center; gap: 8px; min-width: 300px; max-width: 420px; white-space: normal; }
      .ads-tabela .ads-sel { width: 28px; text-align: center; }
      .ads-tabela tr.sel td { background: rgba(24,119,242,.07); }
      .ads-tabela tfoot td { font-weight: 700; }
      .ads-nome-txt { display: flex; flex-direction: column; min-width: 0; }
      .ads-nome-txt .wa-link { text-align: left; padding: 0; font-weight: 600; color: #1877f2; }
      .ads-nome-txt small { color: var(--wa-texto-2); font-size: 11px; }
      .ads-mini { width: 34px; height: 34px; border-radius: 4px; object-fit: cover; flex: none; }
      .ads-chave { flex: none; width: 28px; height: 16px; border-radius: 8px; background: #bcc0c4; position: relative; }
      .ads-chave::after { content: ''; position: absolute; top: 2px; left: 2px; width: 12px; height: 12px; border-radius: 50%; background: #fff; transition: left .2s; }
      .ads-chave.on { background: #1877f2; }
      .ads-chave.on::after { left: 14px; }
      .ads-entrega { display: inline-flex; align-items: center; gap: 6px; text-align: left; }
      .ads-entrega::before { content: ''; width: 8px; height: 8px; border-radius: 50%; background: #bcc0c4; }
      .ads-entrega.ok::before { background: #31a24c; }
      .ads-entrega.erro::before { background: #e41e3f; }
      .ads-entrega.espera::before { background: #f7b928; }
      .ads-tabela td.ads-real { font-weight: 600; }
      .ads-vazio { text-align: center !important; color: var(--wa-texto-2); padding: 24px !important; }
      .fin-tabela { min-width: 720px; font-variant-numeric: tabular-nums; }
      .fin-tabela td:nth-child(n+2), .fin-tabela th:nth-child(n+2) { text-align: right; white-space: nowrap; }
      .fin-tabela td:nth-child(2) { position: relative; }
      .fin-barra { position: absolute; left: 6px; bottom: 3px; height: 3px; border-radius: 2px; background: #25d366; opacity: .55; max-width: calc(100% - 12px); }
      .fin-tabela tfoot td { font-weight: 700; border-top: 2px solid #e9edef; }
      .fin-semana { color: var(--wa-texto-2); font-size: 12px; }
      .fin-falta { color: #b0b8bd; font-size: 12.5px; font-style: italic; }
      .fin-lista { display: flex; flex-direction: column; gap: 6px; }
      .fin-lanc { display: flex; align-items: center; gap: 10px; border: 1px solid #e9edef; border-radius: 8px; padding: 8px 10px; }
      .fin-lanc-corpo { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
      .fin-lanc-corpo b { font-size: 14.5px; }
      .fin-lanc-corpo span { font-size: 12.5px; color: var(--wa-texto-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .fin-tag { font-style: normal; font-size: 11px; font-weight: 700; border-radius: 4px; padding: 2px 6px; flex: none; }
      .fin-tag.faturamento { background: #e7f6ee; color: #1a7f4b; }
      .fin-tag.ads { background: #eef2ff; color: #4338ca; }
      .fin-tag.entrega { background: #fff1e6; color: #b45309; }
      .wa-fundo .fin-lanc .wa-link.rr-apagar { color: #b42318; }
      @media (max-width: 1100px) { .fin-cards { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; } .fin-cards > :last-child { grid-column: 1 / -1; } }
      @media (max-width: 560px) {
        .fin-campos { grid-template-columns: 1fr; }
        .fin-tipo { align-self: stretch; }
        .fin-tipo button { flex: 1; padding: 8px 6px; font-size: 13px; line-height: 1.2; }
        .fin-datas input, .fin-campos input { font-size: 16px; }
      }
      /* Disparos */
      .dsp-templates { display: flex; flex-wrap: wrap; gap: 8px; }
      .dsp-tpl { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; border: 1.5px solid #d1d7db; background: #fff;
        border-radius: 10px; padding: 8px 12px; cursor: pointer; text-align: left; font: inherit; color: inherit; }
      .dsp-tpl b { font-size: 14px; font-weight: 600; }
      .dsp-tpl span { font-size: 12px; color: var(--wa-texto-2); }
      .dsp-tpl.ativo { border-color: var(--wa-verde); background: #e7f6f2; }
      .dsp-tpl:disabled { opacity: .5; cursor: default; }
      .dsp-montagem { display: grid; grid-template-columns: 1fr 300px; gap: 16px; align-items: start; }
      .dsp-campos { display: flex; flex-direction: column; gap: 10px; }
      .dsp-campos label { display: flex; flex-direction: column; gap: 4px; }
      .dsp-campos span { font-size: 13px; font-weight: 600; color: #3b4a54; }
      .dsp-campos input { height: 40px; border: 1px solid #d1d7db; border-radius: 6px; padding: 0 10px; font: inherit; font-size: 15px; outline: 0; }
      .dsp-campos input:focus { border-color: var(--wa-verde); box-shadow: 0 0 0 1px var(--wa-verde); }
      .dsp-campos small { font-size: 12px; color: var(--wa-texto-2); word-break: break-all; }
      .dsp-nota { margin: 0; font-size: 13px; color: var(--wa-texto-2); line-height: 1.45; }
      .dsp-previa { background: #efeae2; border-radius: 10px; padding: 12px; }
      .dsp-previa-rotulo { font-size: 11.5px; font-weight: 600; color: var(--wa-texto-2); text-transform: uppercase; letter-spacing: .03em; margin-bottom: 8px; }
      .dsp-balao { background: #fff; border-radius: 0 8px 8px 8px; box-shadow: 0 1px .5px rgba(11,20,26,.13); overflow: hidden; max-width: 270px; }
      .dsp-midia { height: 90px; background: #d1d7db; display: grid; place-items: center; font-size: 13px; color: #54656f; }
      .dsp-cab { padding: 8px 10px 0; font-weight: 600; font-size: 14.5px; }
      .dsp-corpo { padding: 8px 10px; font-size: 14.2px; line-height: 1.4; white-space: pre-wrap; word-break: break-word; }
      .dsp-rodape { padding: 0 10px 8px; font-size: 12.5px; color: var(--wa-texto-2); }
      .dsp-botao { border-top: 1px solid #e9edef; padding: 9px; text-align: center; color: #027eb5; font-size: 14px; font-weight: 500; }
      .dsp-etapas { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
      .dsp-etapas > span { font-size: 13px; color: var(--wa-texto-2); margin-right: 2px; }
      .dsp-lista { width: 100%; box-sizing: border-box; border: 1px solid #d1d7db; border-radius: 8px; padding: 10px; font: inherit; font-size: 14.5px;
        line-height: 1.45; resize: vertical; outline: 0; font-variant-numeric: tabular-nums; }
      .dsp-lista:focus { border-color: var(--wa-verde); box-shadow: 0 0 0 1px var(--wa-verde); }
      .dsp-contagem { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 13px; }
      .dsp-ok { color: #1a7f4b; }
      .dsp-ruim { color: #b42318; }
      .wa-botao-pri.dsp-confirmar { background: #c2410c; }
      .dsp-historico { display: flex; flex-direction: column; gap: 8px; }
      .dsp-item { border: 1px solid #e9edef; border-radius: 8px; padding: 8px 10px; display: flex; flex-direction: column; gap: 6px; }
      .dsp-item-topo { display: flex; justify-content: space-between; gap: 10px; align-items: center; background: transparent; border: 0;
        padding: 0; cursor: pointer; text-align: left; font: inherit; color: inherit; width: 100%; }
      .dsp-item-topo > div:first-child { display: flex; flex-direction: column; }
      .dsp-item-topo b { font-size: 14px; font-weight: 600; }
      .dsp-item-topo span { font-size: 12.5px; color: var(--wa-texto-2); }
      .dsp-item-num { display: flex; gap: 10px; flex-wrap: wrap; justify-content: flex-end; }
      .dsp-item-num .dsp-ok { color: #1a7f4b; } .dsp-item-num .dsp-ruim { color: #b42318; }
      .dsp-detalhe { border-top: 1px solid #f0f2f5; padding-top: 6px; display: flex; flex-direction: column; gap: 4px; max-height: 260px; overflow-y: auto; }
      .dsp-res { display: flex; justify-content: space-between; gap: 10px; font-size: 13px; }
      .wa-fundo .dsp-res .wa-link { padding: 0; font-size: 13px; color: var(--wa-verde-escuro); text-align: left; }
      .wa-fechada { display: flex; flex-direction: column; align-items: center; gap: 8px; }
      .wa-fechada-botao { height: 34px !important; font-size: 13.5px !important; }
      @media (max-width: 760px) {
        .dsp-montagem { grid-template-columns: 1fr; }
        .dsp-campos input, .dsp-lista { font-size: 16px; }
        .dsp-balao { max-width: none; }
      }
      /* Aba Adm */
      .adm { max-width: 980px; margin: 0 auto; display: flex; flex-direction: column; gap: 14px; }
      .adm-topo { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
      .adm-topo h2 { margin: 0 0 4px; font-size: 20px; font-weight: 600; text-transform: none; }
      .adm-topo h2::first-letter { text-transform: uppercase; }
      .adm-topo p { margin: 0; color: var(--wa-texto-2); font-size: 14px; }
      .adm-resumo { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; }
      .adm-card { background: #fff; border-radius: 10px; box-shadow: var(--wa-sombra); padding: 14px; display: flex; flex-direction: column; gap: 4px; }
      .adm-card span { font-size: 13px; color: var(--wa-texto-2); }
      .adm-card strong { font-size: 22px; font-weight: 600; font-variant-numeric: tabular-nums; }
      .adm-card small { font-size: 12px; color: var(--wa-texto-2); line-height: 1.35; }
      .adm-card.destaque { background: var(--wa-verde-escuro); }
      .adm-card.destaque span, .adm-card.destaque small { color: rgba(255,255,255,.85); }
      .adm-card.destaque strong { color: #fff; }
      .adm-bloco { background: #fff; border-radius: 10px; box-shadow: var(--wa-sombra); padding: 16px; display: flex; flex-direction: column; gap: 10px; }
      .adm-bloco h3 { margin: 0; font-size: 15.5px; font-weight: 600; }
      .adm-linha-barra { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; font-size: 14px; }
      .adm-linha-barra strong { font-variant-numeric: tabular-nums; }
      .adm-linha-barra span { font-size: 12.5px; color: var(--wa-texto-2); flex: none; }
      .adm-barra { height: 8px; background: #e9edef; border-radius: 4px; overflow: hidden; margin-top: -4px; }
      .adm-barra span { display: block; height: 100%; border-radius: 4px; }
      .adm-grade { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
      .adm-grade > div { background: #f7f8fa; border-radius: 8px; padding: 9px 11px; display: flex; flex-direction: column; gap: 2px; }
      .adm-grade span { font-size: 12px; color: var(--wa-texto-2); }
      .adm-grade b { font-size: 16px; font-weight: 600; font-variant-numeric: tabular-nums; }
      .adm-tabela { width: 100%; border-collapse: collapse; font-size: 13.5px; }
      .adm-tabela th { text-align: left; font-weight: 600; color: var(--wa-texto-2); font-size: 12px; padding: 6px 8px; border-bottom: 1px solid var(--wa-borda); }
      .adm-tabela td { padding: 7px 8px; border-bottom: 1px solid #f0f2f5; font-variant-numeric: tabular-nums; }
      .adm-tabela th:not(:first-child), .adm-tabela td:not(:first-child) { text-align: right; }
      .adm-vazio { color: var(--wa-texto-2); font-size: 13.5px; margin: 0; }
      td.adm-vazio { text-align: left !important; }
      .adm-nota { margin: 0; font-size: 12.5px; color: var(--wa-texto-2); line-height: 1.45; }
      .iak-lista { display: flex; flex-direction: column; gap: 8px; }
      .iak-item { display: flex; align-items: center; gap: 12px; background: #f7f8fa; border-radius: 8px; padding: 9px 11px; }
      .iak-ordem { display: flex; flex-direction: column; align-items: center; gap: 0; flex: none; }
      .iak-ordem .wa-link { padding: 0 4px; font-size: 11px; line-height: 1.2; }
      .iak-ordem .wa-link:disabled { opacity: .25; }
      .iak-ordem b { font-size: 14px; font-variant-numeric: tabular-nums; }
      .iak-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
      .iak-nome { font-weight: 600; font-size: 14px; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
      .iak-info small { font-size: 12px; color: var(--wa-texto-2); overflow-wrap: anywhere; }
      .iak-info small.iak-erro { color: #b42318; }
      .iak-status { font-size: 11.5px; font-weight: 500; border-radius: 10px; padding: 1px 8px; background: #e9edef; color: var(--wa-texto-2); }
      .iak-status.uso { background: #d9fdd3; color: #0a7a3d; }
      .iak-status.parada { background: #fff4e5; color: #8a5a00; }
      .iak-status.off { background: #eee; color: #888; }
      .iak-acoes { display: flex; flex-wrap: wrap; gap: 4px 10px; justify-content: flex-end; flex: none; max-width: 45%; }
      .iak-acoes .wa-link { padding: 0; font-size: 13px; }
      @media (max-width: 700px) { .iak-item { flex-wrap: wrap; } .iak-acoes { max-width: 100%; justify-content: flex-start; } }
      .adm-detalhes summary { cursor: pointer; font-size: 13.5px; color: var(--wa-verde-escuro); font-weight: 500; }
      .adm-detalhes[open] summary { margin-bottom: 6px; }
      .adm-campos { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
      .adm-campos label { display: flex; flex-direction: column; gap: 5px; }
      .adm-campos span { font-size: 13px; font-weight: 600; color: #3b4a54; }
      .adm-campos input { height: 40px; border: 1px solid #d1d7db; border-radius: 6px; padding: 0 10px; font: inherit; font-size: 15px; outline: 0; max-width: 220px; }
      .adm-campos input:focus { border-color: var(--wa-verde); box-shadow: 0 0 0 1px var(--wa-verde); }
      .adm-campos small { font-size: 12px; color: var(--wa-texto-2); line-height: 1.4; }
      .adm-campos select { height: 40px; border: 1px solid #d1d7db; border-radius: 6px; padding: 0 8px; font: inherit; font-size: 15px; background: #fff; color: inherit; max-width: 360px; }
      .adm-campos input.largo { max-width: none; }
      .wa-demo { position: fixed; left: 80px; bottom: 12px; z-index: 60; pointer-events: none;
        background: #fff4ce; color: #6b4f00; border: 1px solid #f0d77a; border-radius: 999px; padding: 4px 12px;
        font-size: 12.5px; font-weight: 600; white-space: nowrap; box-shadow: 0 2px 6px rgba(0,0,0,.12); }
      @media (max-width: 760px) {
        .wa-demo { left: 50%; transform: translateX(-50%); bottom: calc(76px + env(safe-area-inset-bottom)); font-size: 12px; }
        .com-chat ~ .wa-demo, .wa-fundo:has(.com-chat) .wa-demo { bottom: calc(70px + env(safe-area-inset-bottom)); }
      }
      .mel-check.travado { cursor: not-allowed; opacity: .55; }
      .loja-pedido { display: flex; flex-direction: column; gap: 6px; }
      .loja-linha { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
      .loja-codigo { font-size: 16px; letter-spacing: .03em; }
      .loja-status { border: 1px solid; border-radius: 999px; padding: 1px 9px; font-size: 12px; font-weight: 600; }
      .loja-valor { margin-left: auto; font-weight: 700; }
      .loja-desc { font-size: 14.5px; }
      .loja-dados { display: flex; flex-wrap: wrap; gap: 4px 16px; font-size: 13px; color: var(--wa-texto-2); }
      .loja-cli-busca { flex: 1 1 220px; min-width: 180px; height: 34px; border-radius: 18px; border: 1px solid var(--wa-borda, #d1d7db); padding: 0 14px; font: inherit; font-size: 13.5px; background: transparent; color: inherit; }
      .loja-cli-pedidos { list-style: none; margin: 10px 0 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
      .loja-cli-pedidos > li { border: 1px solid var(--wa-borda, #e9edef); border-radius: 12px; padding: 10px 12px; display: flex; flex-direction: column; gap: 6px; }
      .loja-dados a { color: #027eb5; word-break: break-all; }
      .loja-acoes { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 4px; }
      .loja-acoes select { height: 36px; border: 1px solid #d1d7db; border-radius: 6px; padding: 0 8px; font: inherit; font-size: 14px; background: #fff; color: inherit; }
      .loja-acoes .wa-link, .loja-pacote .wa-link, .adm-bloco .wa-prompt-acoes .wa-link { color: #008069; }
      .loja-tabela { display: flex; flex-direction: column; }
      .loja-pacote { display: grid; grid-template-columns: 1fr 110px 110px 60px; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--wa-borda); font-size: 14.5px; }
      .loja-pacote:last-child { border-bottom: 0; }
      .loja-pacote.inativo { opacity: .5; }
      .loja-pac-nome i { font-style: normal; font-size: 11px; background: #fff4ce; color: #6b4f00; border-radius: 8px; padding: 1px 6px; margin-left: 8px; }
      .loja-ativo { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: var(--wa-texto-2); cursor: pointer; }
      .loja-ativo input { accent-color: var(--wa-verde); }
      .loja-itens { width: 100%; border: 1px solid #d1d7db; border-radius: 6px; padding: 8px; font: inherit; font-size: 14px; resize: vertical; box-sizing: border-box; }
      @media (max-width: 560px) { .loja-pacote { grid-template-columns: 1fr auto; } .loja-ativo { grid-column: 1; } }
      .compra-faixa { display: flex; align-items: center; justify-content: space-between; gap: 10px 14px; flex-wrap: wrap;
        background: #e7f6f2; color: #0b4f45; border-bottom: 1px solid #c6e9df; padding: 8px 16px; font-size: 14px; text-align: left; }
      .compra-faixa.erro { background: #fdecea; color: #8a1c13; border-color: #f5c6c1; }
      .compra-pergunta { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; min-width: 0; flex: 1 1 260px; text-align: left; }
      .compra-pergunta small { font-size: 12px; color: #4a7a70; }
      .compra-botoes { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .compra-botoes .wa-botao-pri, .compra-botoes .wa-botao-sec { padding: 6px 14px; font-size: 13.5px; min-height: 0; }
      .compra-botoes select { height: 32px; border: 1px solid #b9ddd3; border-radius: 6px; padding: 0 6px; font: inherit; font-size: 13.5px; background: #fff; color: inherit; }
      .compra-outro { width: 96px; height: 32px; border: 1px solid #b9ddd3; border-radius: 6px; padding: 0 8px; font: inherit; font-size: 13.5px; text-align: right; box-sizing: border-box; }
      .compra-nao { background: none; border: 0; color: #4a7a70; font-size: 13px; cursor: pointer; text-decoration: underline; padding: 4px; }
      .mel-check.travado input { cursor: not-allowed; }
      .mel-form { display: flex; flex-direction: column; gap: 8px; }
      .mel-form input, .mel-form textarea, .mel-comentar textarea { width: 100%; border: 1px solid #d1d7db; border-radius: 6px; padding: 9px 11px;
        font: inherit; font-size: 15px; color: inherit; background: #fff; resize: vertical; box-sizing: border-box; }
      .mel-form input:focus, .mel-form textarea:focus, .mel-comentar textarea:focus { outline: 0; border-color: var(--wa-verde); }
      .mel-filtros { display: flex; gap: 8px; flex-wrap: wrap; }
      .mel-vazio { padding: 28px; text-align: center; color: var(--wa-texto-2); background: #fff; border-radius: 10px; }
      .mel-lista { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
      .mel-item { background: #fff; border: 1px solid var(--wa-borda); border-radius: 10px; padding: 14px 16px; }
      .mel-linha { display: flex; gap: 12px; align-items: flex-start; }
      .mel-check { position: relative; flex: none; width: 24px; height: 24px; margin-top: 1px; cursor: pointer; }
      .mel-check input { position: absolute; opacity: 0; inset: 0; cursor: pointer; margin: 0; }
      .mel-check span { display: block; width: 22px; height: 22px; border: 2px solid #aebac1; border-radius: 6px; box-sizing: border-box; transition: all .15s; }
      .mel-check input:checked + span { background: var(--wa-verde); border-color: var(--wa-verde); }
      .mel-check input:checked + span::after { content: ''; position: absolute; left: 8px; top: 3px; width: 6px; height: 12px;
        border: solid #fff; border-width: 0 2px 2px 0; transform: rotate(45deg); }
      .mel-check input:focus-visible + span { box-shadow: 0 0 0 3px rgba(0,168,132,.3); }
      .mel-corpo { flex: 1; min-width: 0; }
      .mel-corpo strong { display: block; font-size: 15px; font-weight: 600; line-height: 1.35; overflow-wrap: anywhere; }
      .mel-corpo p { margin: 4px 0 0; font-size: 14px; color: var(--wa-texto); white-space: pre-wrap; overflow-wrap: anywhere; }
      .mel-corpo small { display: block; margin-top: 6px; font-size: 12.5px; color: var(--wa-texto-2); }
      .mel-corpo em { font-style: normal; color: #008069; }
      .mel-item.feita .mel-corpo strong { text-decoration: line-through; color: var(--wa-texto-2); }
      .mel-acoes { display: flex; gap: 16px; align-items: center; margin: 8px 0 0 36px; font-size: 13.5px; }
      .mel-acoes .wa-link { color: #008069; padding: 2px 0; }
      .mel-acoes .wa-link:hover { background: none; text-decoration: underline; }
      .mel-apagar { color: var(--wa-texto-2) !important; }
      .mel-confirma { display: inline-flex; gap: 10px; align-items: center; color: var(--wa-texto-2); }
      .wa-link.perigo { color: #d93025 !important; }
      .mel-comentarios { margin: 10px 0 0 36px; display: flex; flex-direction: column; gap: 8px; }
      .mel-comentario { background: #f5f6f6; border-radius: 8px; padding: 8px 11px; }
      .mel-comentario div { display: flex; gap: 8px; align-items: baseline; font-size: 13px; }
      .mel-comentario small { color: var(--wa-texto-2); font-size: 12px; }
      .mel-comentario p { margin: 3px 0 0; font-size: 14px; white-space: pre-wrap; overflow-wrap: anywhere; }
      .mel-comentar { display: flex; gap: 8px; align-items: flex-end; }
      .mel-comentar .wa-botao-pri { flex: none; }
      @media (max-width: 700px) { .mel-acoes, .mel-comentarios { margin-left: 0; } .mel-comentar { flex-direction: column; align-items: stretch; } }
      .fu-duracao { display: flex; align-items: center; gap: 6px; }
      .fu-duracao input { width: 72px !important; text-align: center; }
      .fu-duracao span { color: var(--wa-texto-2); font-size: 14px; }
      .wa-tag-numero { font-size: 11.5px; padding: 1px 7px; border-radius: 10px; background: #e7f0fd; color: #2f6fd6; white-space: nowrap; }
      .wa-fundo { height: 100dvh; display: flex; justify-content: center; background:
        linear-gradient(var(--wa-verde) 0 127px, var(--wa-fundo-app) 127px); }
      .wa-app { width: 100%; max-width: 1600px; height: 100%; display: flex; background: var(--wa-painel);
        box-shadow: 0 6px 18px rgba(11,20,26,.05); position: relative; }
      @media (min-width: 1441px) { .wa-app { height: calc(100% - 38px); margin-top: 19px; } }

      /* Trilho de navegação */
      .wa-trilho { width: 68px; flex: none; background: var(--wa-topo); border-right: 1px solid var(--wa-borda);
        display: flex; flex-direction: column; align-items: center; padding: 10px 0; gap: 6px; }
      .wa-trilho-logo { width: 40px; height: 40px; border-radius: 50%; background: var(--wa-verde); color: #fff;
        display: flex; align-items: center; justify-content: center; margin-bottom: 8px; }
      .wa-trilho-logo svg { width: 22px; height: 22px; }
      .wa-trilho-espaco { flex: 1; }
      .wa-nav-botao { position: relative; width: 58px; border: 0; background: transparent; color: #54656f; border-radius: 12px;
        display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 8px 0; font-size: 10.5px; }
      .wa-nav-botao:hover { background: rgba(0,0,0,.05); }
      .wa-nav-botao.ativo { background: #d9fdd3; color: var(--wa-verde-escuro); font-weight: 600; }
      .wa-nav-badge { position: absolute; top: 3px; right: 9px; background: #25d366; color: #fff; font-style: normal; font-size: 10px;
        font-weight: 700; min-width: 17px; height: 17px; border-radius: 9px; display: flex; align-items: center; justify-content: center; padding: 0 4px; }
      .wa-sair { font-size: 12px; }
      .wa-abas-baixo { display: none; }

      /* Lista */
      .wa-lista { width: 30%; min-width: 320px; max-width: 480px; display: flex; flex-direction: column;
        border-right: 1px solid var(--wa-borda); background: var(--wa-painel); }
      .wa-topo { height: 59px; flex: none; display: flex; align-items: center; gap: 12px; padding: 0 16px; background: var(--wa-topo); }
      .wa-topo-titulo { flex: 1; font-size: 18px; font-weight: 600; }
      .wa-topo-contador { font-size: 13px; color: var(--wa-texto-2); }
      .wa-link { background: none; border: 0; color: var(--wa-texto-2); font-size: 14px; padding: 6px 8px; border-radius: 6px; }
      .wa-link:hover { background: rgba(0,0,0,.05); }
      .wa-busca { padding: 7px 12px 4px; }
      .wa-busca-campo { display: flex; align-items: center; gap: 12px; background: var(--wa-topo); border-radius: 8px;
        height: 35px; padding: 0 14px; color: var(--wa-texto-2); }
      .wa-busca-campo input { flex: 1; border: 0; outline: 0; background: transparent; font: inherit; font-size: 14px; color: var(--wa-texto); min-width: 0; }

      /* Barra do pipeline */
      .wa-barra-pipeline { display: flex; gap: 6px; padding: 6px 12px 8px; overflow-x: auto; scrollbar-width: none;
        border-bottom: 1px solid var(--wa-borda); flex: none; }
      .wa-barra-pipeline::-webkit-scrollbar { display: none; }
      .wa-chip { flex: none; display: inline-flex; align-items: center; gap: 6px; border: 1px solid #d1d7db; background: #fff;
        color: #3b4a54; border-radius: 16px; padding: 4px 11px; font-size: 13px; white-space: nowrap; }
      .wa-chip i { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
      .wa-chip b { font-weight: 600; color: var(--wa-texto-2); }
      .wa-chip:hover { background: var(--wa-hover); }
      .wa-chip.ativo { background: var(--wa-verde-escuro); border-color: var(--wa-verde-escuro); color: #fff; }
      .wa-chip.ativo b { color: rgba(255,255,255,.85); }
      .wa-chip.ativo i { background: #fff !important; }
      .wa-chip-naolida.ativo { background: #25d366; border-color: #25d366; }

      .wa-itens { flex: 1; overflow-y: auto; }
      .wa-vazio-lista { padding: 32px 16px; text-align: center; color: var(--wa-texto-2); font-size: 14px; }
      .wa-item { width: 100%; display: flex; align-items: center; gap: 13px; padding: 0 0 0 13px; border: 0;
        background: transparent; text-align: left; min-height: 84px; }
      .wa-item:hover { background: var(--wa-hover); }
      .wa-item.ativo { background: var(--wa-ativo); }
      .wa-item-corpo { flex: 1; min-width: 0; align-self: stretch; display: flex; flex-direction: column; justify-content: center;
        gap: 3px; border-bottom: 1px solid var(--wa-borda); padding: 10px 15px 10px 0; }
      .wa-item-linha { display: flex; align-items: center; gap: 6px; min-width: 0; }
      .wa-item-nome { flex: 1; font-size: 16.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .wa-item-hora { font-size: 12px; color: var(--wa-texto-2); flex: none; }
      .wa-item-hora.verde { color: #1fa855; }
      .wa-item-previa { flex: 1; font-size: 14px; color: var(--wa-texto-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .wa-prefixo { color: var(--wa-texto-2); font-weight: 500; }
      .wa-item-selos { display: flex; align-items: center; gap: 6px; flex: none; }
      .wa-item-tags { gap: 6px; }
      .wa-tag-etapa { font-size: 11.5px; font-weight: 600; border-radius: 4px; padding: 1px 7px; }
      .wa-badge { background: #25d366; color: #fff; font-size: 12px; font-weight: 600; min-width: 20px; height: 20px;
        border-radius: 10px; display: inline-flex; align-items: center; justify-content: center; padding: 0 6px; }
      .wa-selo-pausa { font-size: 11px; color: #a15c07; background: #fdf3dc; border-radius: 4px; padding: 1px 6px; }

      .wa-avatar { width: 49px; height: 49px; flex: none; border-radius: 50%; color: #fff;
        display: flex; align-items: center; justify-content: center; font-weight: 600; font-size: 17px;
        background: linear-gradient(135deg, #8696a0, #aebac1); }
      .wa-topo .wa-avatar { width: 40px; height: 40px; font-size: 15px; }

      /* Chat */
      .wa-chat { flex: 1; min-width: 0; display: flex; flex-direction: column; background: var(--wa-chat); position: relative; }
      .wa-topo-chat { border-left: 1px solid var(--wa-borda); }
      .wa-botao-icone { flex: none; width: 38px; height: 38px; border: 0; border-radius: 50%; background: transparent; color: #54656f;
        display: flex; align-items: center; justify-content: center; cursor: pointer; }
      .wa-botao-icone:hover { background: rgba(0,0,0,.06); }
      .wa-badge.wa-badge-ponto { min-width: 12px; width: 12px; height: 12px; padding: 0; }
      .wa-voltar { display: none; background: none; border: 0; color: var(--wa-texto-2); padding: 4px; margin-left: -6px; }
      .wa-topo-info { flex: 1; min-width: 0; }
      .wa-topo-nome { font-size: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .wa-topo-sub { font-size: 13px; color: var(--wa-texto-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .wa-botao-ia { display: inline-flex; align-items: center; gap: 6px; flex: none; border: 1px solid var(--wa-borda);
        background: #fff; color: var(--wa-verde-escuro); border-radius: 18px; padding: 6px 12px; font-size: 13px; font-weight: 500; }
      .wa-botao-ia:hover { background: #f7f8fa; }
      .wa-botao-ia.pausada { background: var(--wa-verde); color: #fff; border-color: var(--wa-verde); }

      .ped-site { margin-bottom: 14px; padding: 10px 12px; border: 1px solid #e0f2fe; background: #f5fbff; border-radius: 12px; }
      .ped-site ul { list-style: none; margin: 6px 0; padding: 0; display: grid; gap: 6px; }
      .ped-site li { display: flex; align-items: center; gap: 8px; font-size: 13px; flex-wrap: wrap; }
      .ped-site li em { margin-left: auto; font-style: normal; font-weight: 600; color: #0369a1; }
      .wa-faixa-pedidos { flex: none; display: flex; align-items: center; gap: 6px; padding: 6px 16px; background: #faf7ff; border: 0; border-bottom: 1px solid var(--wa-borda, #ece6f7); overflow-x: auto; white-space: nowrap; cursor: pointer; font: inherit; text-align: left; scrollbar-width: none; }
      .wa-faixa-pedidos::-webkit-scrollbar { display: none; }
      .wa-origem { flex: none; font-size: 11.5px; font-weight: 700; border-radius: 999px; padding: 3px 9px; }
      .wa-origem.site { background: #e0f2fe; color: #0369a1; }
      .wa-origem.whats { background: #dcfce7; color: #15803d; }
      .wa-ped-chip { flex: none; display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: #3b3150; background: #fff; border: 1px solid #ece6f7; border-radius: 8px; padding: 3px 8px; }
      .wa-ped-chip b { font-size: 10.5px; text-transform: uppercase; letter-spacing: .03em; }
      .wa-ped-chip b.site { color: #0369a1; }
      .wa-ped-chip b.whats { color: #15803d; }
      .wa-ped-mais { flex: none; font-size: 12px; color: #6b6280; }
      .wa-faixa-lead { flex: none; display: flex; align-items: center; gap: 10px; padding: 7px 16px; background: #fff;
        border-bottom: 1px solid var(--wa-borda); min-width: 0; }
      .wa-lead-dados { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; font-size: 13.5px; overflow: hidden; white-space: nowrap; }
      .wa-lead-nome { font-weight: 600; overflow: hidden; text-overflow: ellipsis; }
      .wa-lead-ig { display: inline-flex; align-items: center; gap: 4px; color: #c13584; text-decoration: none; font-weight: 500;
        overflow: hidden; text-overflow: ellipsis; }
      .wa-lead-ig:hover { text-decoration: underline; }
      .wa-lead-vazio { color: var(--wa-texto-2); font-style: italic; }
      .wa-lead-editar { flex: none; border: 1px solid var(--wa-borda); background: #fff; color: var(--wa-verde-escuro); border-radius: 14px;
        padding: 3px 12px; font-size: 12.5px; font-weight: 600; cursor: pointer; }
      .wa-lead-editar:hover { background: #f7f8fa; }
      .wa-faixa-lead.editando { flex-direction: column; align-items: stretch; gap: 8px; padding: 10px 16px; }
      .wa-lead-campos { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
      .wa-lead-campos label { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
      .wa-lead-campos span { font-size: 12px; font-weight: 600; color: var(--wa-texto-2); }
      .wa-lead-campos input { border: 1px solid var(--wa-borda); border-radius: 8px; padding: 8px 10px; font-size: 15px; outline: none; min-width: 0; }
      .wa-lead-campos input:focus { border-color: var(--wa-verde); }
      .wa-lead-acoes { display: flex; justify-content: flex-end; gap: 8px; }
      .wa-lead-erro { color: #b42318; font-size: 13px; }
      .wa-lead-dica { color: var(--wa-texto-2); font-size: 12px; }
      .wa-tag-ig { font-size: 11.5px; color: #c13584; margin-left: 6px; white-space: nowrap; }
      .wa-item-tags .wa-tag-ig { margin-left: 0; }
      @media (max-width: 560px) { .wa-lead-campos { grid-template-columns: 1fr; } }
      .repo-qtd { background: #dc2626; color: #fff; border-radius: 9px; padding: 0 6px; margin-left: 6px; font-size: 11px; }
      .repo-cartao { border: 1px solid var(--wa-borda); border-radius: 12px; padding: 12px 14px; margin-bottom: 10px; display: flex; flex-direction: column; gap: 6px; background: var(--wa-fundo-card, #fff); }
      .repo-cartao.aberta { border-left: 4px solid #f59e0b; }
      .repo-cartao.solicitada { border-left: 4px solid #3b82f6; }
      .repo-topo { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
      .repo-topo small { color: var(--wa-texto2, #667781); }
      .repo-status { font-size: 12px; font-weight: 700; padding: 2px 9px; border-radius: 10px; background: #fef3c7; color: #92400e; }
      .repo-status.solicitada { background: #dbeafe; color: #1e40af; }
      .repo-status.feita { background: #dcfce7; color: #166534; }
      .repo-status.recusada { background: #f1f5f9; color: #475569; }
      .repo-linha { display: flex; gap: 8px; align-items: baseline; font-size: 13.5px; flex-wrap: wrap; }
      .repo-linha > span, .repo-ids > span { color: var(--wa-texto2, #667781); font-size: 12px; min-width: 92px; }
      .repo-linha a { word-break: break-all; }
      .repo-ids { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; font-size: 13px; }
      .repo-id { border: 1px dashed var(--wa-borda); background: transparent; border-radius: 8px; padding: 3px 8px; font: inherit; font-size: 12.5px; cursor: pointer; color: inherit; }
      .repo-serv { color: var(--wa-texto2, #667781); font-size: 11px; margin-left: 4px; }
      .repo-refill { color: var(--wa-texto2, #667781); font-size: 12px; }
      .repo-botoes { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 4px; }
      /* Alertas de saúde */
      .sau-faixas { position: fixed; right: 16px; bottom: 16px; z-index: 75; width: min(400px, calc(100% - 24px)); display: flex; flex-direction: column; gap: 8px; pointer-events: none; }
      .sau-faixa { pointer-events: auto; display: flex; align-items: flex-start; gap: 10px; padding: 12px 12px 12px 14px; font-size: 13px; line-height: 1.4;
        background: #fff; color: var(--wa-texto); border: 1px solid var(--wa-borda); border-left: 4px solid #3a78d8; border-radius: 12px; box-shadow: 0 12px 32px -12px rgba(15,15,17,.35); }
      .sau-faixa.critico { border-left-color: var(--in-vermelho); }
      .sau-faixa.atencao { border-left-color: #e08a1e; }
      .sau-texto span { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; color: var(--wa-texto-2); }
      .sau-faixa .wa-link { align-self: center; color: var(--in-vermelho); }
      .sau-resumo { pointer-events: auto; align-self: flex-end; display: flex; align-items: center; gap: 10px; max-width: 100%; border: 1px solid var(--wa-borda); border-left: 4px solid #3a78d8; border-radius: 12px; background: #fff; padding: 10px 14px; box-shadow: 0 12px 32px -12px rgba(15,15,17,.35); cursor: pointer; text-align: left; }
      .sau-resumo.critico { border-left-color: var(--in-vermelho); }
      .sau-resumo.atencao { border-left-color: #e08a1e; }
      .sau-resumo-txt { display: flex; flex-direction: column; min-width: 0; }
      .sau-resumo-txt b { font-size: 13.5px; color: var(--wa-texto); }
      .sau-resumo-txt small { font-size: 12px; color: var(--wa-texto-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 240px; }
      .sau-resumo i { font-style: normal; font-weight: 600; font-size: 13px; color: var(--in-vermelho); margin-left: 4px; }
      .sau-recolher { pointer-events: auto; align-self: flex-end; border: 0; background: var(--in-preto); color: #fff; border-radius: 999px; padding: 6px 12px; font-size: 12.5px; font-weight: 600; cursor: pointer; }
      @media (max-width: 760px) {
        .wa-filtros-linha { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; padding-bottom: 2px; }
        .wa-filtros-linha::-webkit-scrollbar { display: none; }
        .wa-filtros-linha .fc { flex-wrap: nowrap; flex: none; }
        .sn { flex: none; }
        .sn-lista { position: fixed; left: 12px; right: 12px; top: auto; width: auto; max-height: 60vh; }
      }
      @media (max-width: 760px) { .sau-faixas { right: 12px; bottom: calc(84px + env(safe-area-inset-bottom)); } .sau-faixa { padding: 10px 10px 10px 12px; } }
      .sau-icone { font-size: 16px; flex: none; }
      .sau-texto { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
      .sau-faixa .wa-link { white-space: nowrap; font-weight: 600; }
      .sau-fechar { flex: none; width: 30px; height: 30px; border-radius: 8px; border: 0; background: rgba(0,0,0,.06); color: inherit; font-size: 15px; cursor: pointer; }
      .sau-fechar:hover { background: rgba(0,0,0,.14); }
      .sau-ok { font-size: 13px; font-weight: 600; color: #137a4b; }
      /* Sem resposta */
      .sr-botao { height: 32px; padding: 0 10px; font-size: 13px; }
      .sr-modal { max-width: 640px; width: 100%; }
      .sr-lista { list-style: none; margin: 8px 0 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
      .sr-item { display: flex; gap: 10px; align-items: center; border: 1px solid var(--wa-borda); border-radius: 12px; padding: 10px 12px; background: #fff; }
      .sr-item.feito { opacity: .55; }
      .sr-corpo { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
      .sr-msg { font-size: 13.5px; color: var(--wa-texto); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .sr-corpo small { color: var(--wa-texto-2); font-size: 12px; }
      .sr-botoes { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }
      @media (max-width: 700px) { .sr-item { flex-direction: column; align-items: stretch; } .sr-msg { white-space: normal; } }
      /* Busca única */
      .bus-fundo { align-items: flex-start; padding-top: 8vh; }
      .bus-modal { max-width: 640px; width: 100%; }
      .bus-campo { display: flex; align-items: center; gap: 10px; padding: 12px 14px; border-bottom: 1px solid var(--wa-borda); }
      .bus-campo input { flex: 1; border: 0; outline: 0; font: inherit; font-size: 16px; background: transparent; }
      .bus-corpo { max-height: 65vh; overflow-y: auto; }
      .bus-corpo h4 { margin: 12px 0 6px; font-size: 12px; text-transform: uppercase; letter-spacing: .04em; color: var(--wa-texto-2); }
      .bus-item { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; width: 100%; text-align: left; border: 1px solid var(--wa-borda); border-radius: 10px; padding: 9px 12px; margin-bottom: 6px; background: #fff; font: inherit; color: inherit; }
      button.bus-item { cursor: pointer; }
      button.bus-item:hover { background: var(--wa-hover); }
      .bus-item small { flex-basis: 100%; color: var(--wa-texto-2); font-size: 12.5px; }
      .bus-acoes { display: flex; gap: 12px; }
      /* Ficha do cliente */
      .fic-faixa { display: flex; flex-wrap: wrap; gap: 6px; padding: 6px 16px; background: #fff; border-bottom: 1px solid var(--wa-borda); font-size: 12.5px; }
      .fic-item { padding: 3px 9px; border-radius: 99px; background: var(--wa-ativo); color: var(--wa-texto); white-space: nowrap; }
      .fic-total { background: #e6f6ee; color: #0d5c37; }
      .fic-alerta { background: #fff1de; color: #7a4300; }
      .fic-lead { background: #f1f1f4; color: #555; }
      /* Pausa com tempo */
      .pau-caixa { position: relative; }
      .pau-menu { position: absolute; right: 0; top: calc(100% + 6px); z-index: 30; background: #fff; border: 1px solid var(--wa-borda); border-radius: 12px; box-shadow: 0 8px 24px rgba(40, 10, 90, .16); padding: 6px; min-width: 200px; display: flex; flex-direction: column; }
      .pau-menu small { padding: 6px 10px 4px; color: var(--wa-texto-2); font-size: 12px; }
      .pau-menu button { border: 0; background: transparent; text-align: left; padding: 9px 10px; border-radius: 8px; font: inherit; font-size: 14px; color: var(--wa-texto); cursor: pointer; }
      .pau-menu button:hover { background: var(--wa-hover); }
      .pau-menu .pau-sempre { border-top: 1px solid var(--wa-borda); border-radius: 0 0 8px 8px; font-weight: 600; }
      /* Gráficos */
      .wa-fundo { --gr-cor: #7b2ff7; --gr-cor2: #1f9e89; --gr-c1: #7b2ff7; --gr-c2: #d6407a; --gr-c3: #e08a1e; --gr-c4: #1f9e89; --gr-c5: #3a78d8; --gr-c6: #6b7280; }
      .gr-caixa { width: 100%; }
      .gr-svg { width: 100%; height: auto; display: block; touch-action: manipulation; }
      .gr-eixo { stroke: #d9d0ea; stroke-width: 1; }
      .gr-grade { stroke: #f0ebf8; stroke-width: 1; stroke-dasharray: 3 4; }
      .gr-txt { font-size: 11px; fill: #7a6e94; }
      .gr-dica { min-height: 20px; font-size: 13px; color: var(--wa-texto); padding-top: 4px; }
      .gr-dica span { color: var(--wa-texto-2); font-size: 12px; }
      .grh { display: flex; flex-direction: column; gap: 8px; }
      .grh-linha { display: grid; grid-template-columns: minmax(90px, 150px) 1fr auto; gap: 10px; align-items: center; font-size: 13px; }
      .grh-nome { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--wa-texto); }
      .grh-trilho { height: 12px; background: #f3eefb; border-radius: 6px; overflow: hidden; }
      .grh-trilho i { display: block; height: 100%; border-radius: 0 4px 4px 0; min-width: 2px; }
      .grh-valor { text-align: right; white-space: nowrap; }
      .grh-valor small { color: var(--wa-texto-2); font-size: 11.5px; }
      @media (max-width: 700px) { .grh-linha { grid-template-columns: 1fr auto; } .grh-trilho { grid-column: 1 / -1; grid-row: 2; } }
      /* Comercial novo */
      .com2-hoje { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 22px; background: linear-gradient(135deg, #7b2ff7, #c13584); color: #fff; border-radius: 16px; padding: 14px 18px; margin-bottom: 14px; }
      .com2-hoje > div { display: flex; flex-direction: column; }
      .com2-hoje b { font-size: 22px; line-height: 1.1; }
      .com2-hoje small { font-size: 12px; opacity: .85; }
      .com2-hoje .fin-pos { color: #fff; }
      .com2-hoje-rot { font-weight: 700; font-size: 14px; margin-right: 4px; }
      .com2-var b { font-size: 16px; }
      .com2-var.neg b { color: #ffd5d5; }
      .com2-filtros { display: flex; flex-direction: column; gap: 8px; margin-bottom: 6px; }
      .com2-titulo { font-size: 15px; margin: 18px 0 10px; color: var(--wa-texto); }
      .com2-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px; }
      .com2-card { background: #fff; border: 1px solid var(--wa-borda); border-radius: 14px; padding: 12px 14px; display: flex; flex-direction: column; gap: 2px; }
      .com2-card span { font-size: 12px; color: var(--wa-texto-2); }
      .com2-card strong { font-size: 20px; color: var(--wa-texto); }
      .com2-card small { font-size: 11.5px; color: var(--wa-texto-2); }
      .com2-card.destaque { border-color: #cdb6fb; background: #faf6ff; }
      .com2-card.bom strong { color: #137a4b; }
      .com2-card.ruim strong { color: #b42318; }
      .com2-graficos { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 12px; margin-top: 12px; }
      .com2-graf h4, .com2 .adm-bloco h4 { margin: 0 0 8px; font-size: 13.5px; }
      .com-lista { display: flex; flex-direction: column; max-height: 460px; overflow-y: auto; border-top: 1px solid var(--wa-borda); }
      .com-lista-linha { display: flex; align-items: center; gap: 12px; padding: 10px 4px; border: 0; border-bottom: 1px solid var(--wa-borda); background: none; text-align: left; cursor: pointer; font: inherit; color: inherit; }
      .com-lista-linha:hover { background: rgba(123,47,247,.05); }
      .com-lista-quem { flex: 1; min-width: 0; display: flex; flex-direction: column; }
      .com-lista-quem b { font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .com-lista-quem small { font-size: 12px; opacity: .65; }
      .com-lista-tags { display: flex; flex-wrap: wrap; gap: 4px; justify-content: flex-end; }
      .com-tag { font-style: normal; font-size: 11px; font-weight: 600; padding: 3px 8px; border-radius: 10px; background: rgba(214,36,159,.1); color: #b01d82; white-space: nowrap; }
      .com-tag.cinza { background: rgba(120,120,140,.12); color: #5c5870; }
      .com-tag.verde { background: rgba(22,163,74,.12); color: #15803d; }
      .com-tag.roxo { background: rgba(123,47,247,.12); color: #6d28d9; }
      .com-lista-hora { flex: none; font-size: 12px; opacity: .6; min-width: 44px; text-align: right; }
      .com-lista-busca { width: 100%; box-sizing: border-box; margin: 0 0 8px; padding: 8px 12px; border: 1px solid var(--wa-borda); border-radius: 10px; font: inherit; font-size: 14px; }
      @media (max-width: 600px) { .com-lista-linha { flex-wrap: wrap; } .com-lista-quem { flex-basis: calc(100% - 100px); } .com-lista-tags { justify-content: flex-start; flex-basis: 100%; order: 3; } }
      .com2-mais { margin-top: 16px; background: #fff; border: 1px solid var(--wa-borda); border-radius: 14px; padding: 10px 14px; }
      .com2-mais summary { cursor: pointer; font-weight: 600; font-size: 14px; }
      .com2-mais[open] summary { margin-bottom: 10px; }
      .esq-tag-dono { font-style: normal; font-size: 10.5px; font-weight: 700; border-radius: 6px; padding: 1px 6px; margin-left: 6px; }
      .esq-tag-dono.inner { background: #f1e9fe; color: #6420d8; }
      .esq-tag-dono.status { background: #e0f2fe; color: #075985; }
      .esq-dono.inner { color: #6420d8; font-weight: 600; }
      .esq-dono.status { color: #075985; font-weight: 600; }
      .cont-tipos { display: flex; gap: 6px; margin-bottom: 8px; flex-wrap: wrap; }
      .cont-form .est-campo { margin-bottom: 8px; }
      .cont-sub { font-weight: 400; color: var(--wa-texto-2); font-size: 13px; margin-left: 6px; }
      .cont-lista { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; font-size: 13px; }
      .cont-lista li { display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
      .cont-acoes { display: flex; gap: 12px; }
      .cont-apagar { color: #b42318 !important; }
      .rep-check { display: flex; align-items: center; gap: 10px; margin-top: 12px; padding: 12px 14px; border-radius: 12px; border: 1px solid var(--wa-borda); background: #fff; font-weight: 600; cursor: pointer; }
      .rep-check input { width: 20px; height: 20px; accent-color: #16a34a; }
      .rep-check.feito { background: #e8f7ee; border-color: #b7e4c7; color: #0d5c37; }
      .disp-campos { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; align-items: end; }
      .disp-ativo { margin-top: 0; grid-column: 1 / -1; }
      .ped-atalho { width: 100%; height: 38px; border-radius: 10px; border: 1px dashed #a78bfa; background: #faf5ff; color: #5b21b6; font: inherit; font-size: 13px; padding: 0 10px; margin: 2px 0 8px; cursor: pointer; }
      .loja-busca { display: flex; gap: 8px; align-items: center; margin: 8px 0 12px; }
      .loja-do-zap ul { margin: 6px 0 0; padding-left: 18px; }
      .loja-do-zap li { margin: 2px 0; }
      .loja-busca input { flex: 1; height: 40px; border-radius: 10px; border: 1px solid var(--wa-borda); padding: 0 12px; font: inherit; font-size: 14px; background: #fff; }
      .loja-teste { margin-left: 6px; font-size: 11px; font-weight: 700; color: #3730a3; background: #eef2ff; border: 1px dashed #818cf8; border-radius: 6px; padding: 1px 6px; }
      .repo-todos { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; margin: 4px 0 12px; }
      .repo-todos small { color: var(--wa-texto2, #667781); font-size: 12px; }
      .com-aviso-gasto { background: #fff7e0; border: 1px solid #f1d58a; border-radius: 10px; padding: 8px 12px; color: #7a5a00; }
      .com-hoje-split { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; margin-top: 12px; }
      .com-hoje-split > div { background: rgba(255,255,255,.6); border: 1px solid var(--wa-borda); border-radius: 10px; padding: 8px 10px; display: flex; flex-direction: column; gap: 2px; }
      .com-hoje-split span { font-size: 12px; color: var(--wa-texto2, #667781); }
      .com-hoje-split b { font-size: 17px; }
      .com-hoje-split small { font-size: 11.5px; color: var(--wa-texto2, #667781); }
      .wa-faixa-prioridade { margin: 8px 12px 0; border: 1.5px solid #f87171; background: #fef2f2; border-radius: 12px; padding: 10px 12px; display: flex; flex-direction: column; gap: 6px; color: #7f1d1d; }
      .wa-faixa-prioridade.pendente { border-color: #fbbf24; background: #fffbeb; color: #78350f; }
      .wa-faixa-prioridade p { margin: 0; font-size: 14px; line-height: 1.4; }
      .wa-prio-topo { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
      .wa-prio-topo small { opacity: .75; font-size: 12px; }
      .wa-prio-botoes { display: flex; flex-wrap: wrap; gap: 6px; }
      .wa-prio-botoes button { border: 1px solid currentColor; background: #fff; border-radius: 18px; padding: 6px 12px; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
      .wa-prio-botoes button:disabled { opacity: .6; cursor: default; }
      .wa-prio-ok { color: #15803d; } .wa-prio-nao { color: #475569; } .wa-prio-pend { color: #b45309; }
      .wa-prio-nota { border: 1px solid #fca5a5; border-radius: 10px; padding: 7px 10px; font: inherit; font-size: 13.5px; background: #fff; color: #111; }
      .wa-chip-prioridade.ativo { background: #dc2626 !important; border-color: #dc2626 !important; color: #fff !important; }
      .wa-tag-prioridade { font-size: 11px; font-weight: 700; padding: 1px 7px; border-radius: 8px; color: #b91c1c; background: #fee2e2; margin-right: 4px; }
      .wa-tag-prioridade.pendente { color: #b45309; background: #fef3c7; }
      .wa-faixa-etapa { flex: none; display: flex; align-items: center; gap: 10px; padding: 7px 16px; background: #fff;
        border-bottom: 1px solid var(--wa-borda); }
      .wa-faixa-etapa-rotulo { font-size: 12px; font-weight: 600; color: var(--wa-texto-2); text-transform: uppercase; letter-spacing: .03em; flex: none; }
      .wa-etapas { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; }
      .wa-etapas::-webkit-scrollbar { display: none; }
      .wa-etapa-pilula { flex: none; border: 1.5px solid; background: #fff; border-radius: 14px; padding: 3px 10px; font-size: 12.5px;
        font-weight: 500; white-space: nowrap; }
      .wa-etapa-pilula.ativa { color: #fff; font-weight: 600; }
      .wa-etapa-pilula:not(.ativa):hover { background: #f7f8fa; }

      .wa-faixa { font-size: 13px; padding: 8px 16px; text-align: center; flex: none; }
      .wa-faixa-pausa { background: #fdf3dc; color: #6b4a07; }
      .wa-faixa-erro { background: #fde2e1; color: #8a1f17; cursor: pointer; }
      .so-celular { display: none; }
      .wa-faixa-proximo { background: #e7f6f2; color: #075e54; text-align: left; }

      .wa-mensagens { flex: 1; overflow-y: auto; padding: 12px 6% 8px; background-color: var(--wa-chat);
        background-image: radial-gradient(rgba(0,0,0,.035) 1px, transparent 1px); background-size: 18px 18px; }
      .wa-dia { display: flex; justify-content: center; margin: 12px 0 10px; }
      .wa-dia span { background: #fff; color: #54656f; font-size: 12.5px; padding: 5px 12px; border-radius: 7.5px;
        box-shadow: var(--wa-sombra); text-transform: uppercase; }
      .wa-linha { display: flex; margin-bottom: 2px; }
      .wa-linha.saida { justify-content: flex-end; }
      .wa-linha.entrada + .wa-linha.saida, .wa-linha.saida + .wa-linha.entrada { margin-top: 10px; }
      .wa-balao { max-width: 65%; padding: 6px 7px 8px 9px; border-radius: 7.5px; box-shadow: var(--wa-sombra);
        font-size: 14.2px; line-height: 19px; position: relative; word-wrap: break-word; white-space: pre-wrap; }
      .wa-balao.entrada { background: var(--wa-entrada); border-top-left-radius: 0; }
      .wa-balao.saida { background: var(--wa-saida); border-top-right-radius: 0; }
      .wa-balao.saida.humano { background: #cfe9ff; }
      .wa-rotulo { font-size: 12.8px; font-weight: 600; color: var(--wa-verde-escuro); margin-bottom: 2px; }
      .wa-rotulo.humano { color: #1a6bb3; }
      .wa-marca-ia { margin-left: 6px; font-size: 10.5px; font-weight: 500; color: #54656f; background: rgba(0,0,0,.06); border-radius: 8px; padding: 1px 6px; vertical-align: 1px; }
      .wa-hora { float: right; font-size: 11px; color: var(--wa-texto-2); margin: 8px 0 -5px 10px; line-height: 15px; }

      .wa-rodape { min-height: 62px; flex: none; display: flex; align-items: flex-end; gap: 8px; padding: 10px 16px; background: var(--wa-topo); }
      .wa-rodape textarea { flex: 1; resize: none; border: 0; outline: 0; border-radius: 8px; padding: 9px 12px;
        font: inherit; font-size: 15px; line-height: 20px; max-height: 120px; background: #fff; color: var(--wa-texto); }
      .wa-enviar { width: 42px; height: 42px; border: 0; border-radius: 50%; background: transparent; color: #54656f;
        display: flex; align-items: center; justify-content: center; }
      .wa-enviar:not(:disabled) { color: var(--wa-verde); }
      .wa-enviar:disabled { opacity: .5; cursor: default; }
      .wa-fechada { flex: 1; text-align: center; font-size: 13px; color: var(--wa-texto-2); padding: 10px; }

      .wa-boasvindas { margin: auto; text-align: center; max-width: 460px; padding: 24px; color: var(--wa-texto-2); }
      .wa-boasvindas-icone { width: 80px; height: 80px; margin: 0 auto 20px; border-radius: 50%; background: #d9fdd3;
        color: var(--wa-verde); display: flex; align-items: center; justify-content: center; }
      .wa-boasvindas-icone svg { width: 40px; height: 40px; }
      .wa-boasvindas h2 { color: #41525d; font-weight: 300; font-size: 30px; margin: 0 0 12px; }
      .wa-boasvindas p { font-size: 14px; line-height: 20px; margin: 0; }
      .wa-chat:has(.wa-boasvindas) { background: #f0f2f5; border-bottom: 6px solid #25d366; }

      /* Pipeline em colunas */
      .wa-pipeline, .wa-secao-prompt { flex: 1; min-width: 0; display: flex; flex-direction: column; background: #f0f2f5; }
      .wa-quadro { flex: 1; display: flex; gap: 12px; padding: 14px; overflow-x: auto; overflow-y: hidden; }
      .wa-coluna { flex: 1 0 250px; max-width: 340px; display: flex; flex-direction: column; background: #e9edef; border-radius: 10px;
        min-height: 0; transition: background .15s, box-shadow .15s; }
      .wa-coluna.alvo { background: #d9fdd3; box-shadow: inset 0 0 0 2px var(--wa-verde); }
      .wa-coluna-topo { display: flex; align-items: center; justify-content: space-between; padding: 10px 12px; border-top: 4px solid;
        border-radius: 10px 10px 0 0; background: #fff; }
      .wa-coluna-nome { display: flex; align-items: center; gap: 7px; font-weight: 600; font-size: 14px; }
      .wa-coluna-nome i { width: 9px; height: 9px; border-radius: 50%; }
      .wa-coluna-qtd { font-size: 13px; color: var(--wa-texto-2); background: var(--wa-topo); border-radius: 10px; padding: 1px 8px; }
      .wa-coluna-itens { flex: 1; overflow-y: auto; padding: 8px; display: flex; flex-direction: column; gap: 8px; }
      .wa-coluna-vazia { border: 1.5px dashed #c5ccd0; border-radius: 8px; padding: 18px 10px; text-align: center; color: #8696a0; font-size: 13px; }
      .wa-cartao { background: #fff; border-radius: 8px; box-shadow: var(--wa-sombra); cursor: grab; }
      .wa-cartao.arrastando { opacity: .45; }
      .wa-cartao-abrir { width: 100%; display: flex; gap: 10px; align-items: flex-start; border: 0; background: transparent; text-align: left;
        padding: 10px 10px 6px; }
      .wa-cartao-abrir .wa-avatar { width: 36px; height: 36px; font-size: 13px; }
      .wa-cartao-corpo { flex: 1; min-width: 0; }
      .wa-cartao-linha { display: flex; justify-content: space-between; gap: 6px; }
      .wa-cartao-linha strong { font-size: 14px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .wa-cartao-linha span { font-size: 11.5px; color: var(--wa-texto-2); flex: none; }
      .wa-cartao-tel { font-size: 12px; color: var(--wa-texto-2); }
      .wa-cartao-previa { font-size: 13px; color: #3b4a54; margin-top: 3px; display: -webkit-box; -webkit-line-clamp: 2;
        -webkit-box-orient: vertical; overflow: hidden; }
      .wa-cartao-selos { display: flex; gap: 6px; margin-top: 6px; }
      .wa-cartao-selos:empty { display: none; }
      .wa-cartao-mover { display: block; width: calc(100% - 20px); margin: 0 10px 10px; border: 1px solid var(--wa-borda); border-radius: 6px;
        background: #f7f8fa; font: inherit; font-size: 12.5px; color: #3b4a54; padding: 5px 6px; }

      /* Prompt */
      .ast { flex: 1; display: flex; flex-direction: column; min-height: 0; background: #f6f6f7; position: relative; }
      .ast-solte { position: absolute; inset: 10px; z-index: 5; border: 2px dashed #e3262f; border-radius: 12px; background: rgba(255,255,255,.88); display: flex; align-items: center; justify-content: center; font-weight: 700; color: #e3262f; font-size: 16px; pointer-events: none; }
      .ast-lista { flex: 1; overflow-y: auto; padding: 16px; display: flex; flex-direction: column; gap: 10px; }
      .ast-vazio { background: #fff; border-radius: 10px; padding: 16px; max-width: 560px; color: #333; font-size: 14px; }
      .ast-vazio ul { margin: 6px 0; padding-left: 18px; display: flex; flex-direction: column; gap: 4px; }
      .ast-obs { color: #777; font-size: 12.5px; }
      .ast-msg { max-width: 760px; border-radius: 10px; padding: 10px 12px; font-size: 14px; line-height: 1.45; display: flex; flex-direction: column; gap: 8px; }
      .ast-msg.eu { align-self: flex-end; background: #0f0f11; color: #fff; }
      .ast-msg.ia { align-self: flex-start; background: #fff; color: #111; border: 1px solid #e5e5e8; }
      .ast-texto { white-space: pre-wrap; word-break: break-word; }
      .ast-print { max-width: 260px; max-height: 320px; border-radius: 8px; object-fit: contain; }
      .ast-acao { border: 1px solid #e3262f55; background: #fff5f5; border-radius: 8px; padding: 10px; display: flex; flex-direction: column; gap: 8px; font-size: 13.5px; }
      .ast-acao.executada { border-color: #2e7d5b55; background: #eef8f2; }
      .ast-acao.cancelada { opacity: .6; background: #f3f3f3; border-color: #ddd; }
      .ast-acao.erro { border-color: #e3262f; }
      .ast-acao-botoes { display: flex; gap: 12px; align-items: center; }
      .ast-entrada { border-top: 1px solid #e5e5e8; background: #fff; padding: 10px 12px; display: flex; flex-direction: column; gap: 6px; }
      .ast-linha { display: flex; gap: 8px; align-items: flex-end; }
      .ast-linha textarea { flex: 1; resize: none; border: 1px solid #ddd; border-radius: 8px; padding: 9px 10px; font: inherit; font-size: 14px; min-height: 40px; max-height: 140px; }
      .ast-clip { border: 0; background: transparent; font-size: 20px; cursor: pointer; padding: 6px; }
      .ast-anexo { display: flex; align-items: center; gap: 10px; }
      .ast-anexo img { height: 56px; border-radius: 6px; }
      .ast-nova { align-self: flex-start; font-size: 12.5px; }
      .wa-prompt { flex: 1; overflow-y: auto; padding: 20px; }
      .wa-carregando { padding: 40px; text-align: center; color: var(--wa-texto-2); }
      .wa-prompt-cartao { max-width: 920px; margin: 0 auto; background: #fff; border-radius: 10px; box-shadow: var(--wa-sombra);
        padding: 22px; display: flex; flex-direction: column; gap: 16px; }
      .wa-prompt-topo { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
      .wa-prompt-topo h2 { margin: 0 0 4px; font-size: 19px; font-weight: 600; }
      .wa-prompt-topo p { margin: 0; color: var(--wa-texto-2); font-size: 14px; }
      .wa-selo-alterado { flex: none; font-size: 12px; font-weight: 600; color: #a15c07; background: #fdf3dc; border-radius: 4px; padding: 3px 8px; }
      .wa-prompt-campos { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
      .wa-prompt-campos label, .wa-prompt-texto { display: flex; flex-direction: column; gap: 5px; }
      .wa-prompt-campos span, .wa-prompt-texto > span { font-size: 13px; font-weight: 600; color: #3b4a54; }
      .wa-prompt-campos input { height: 40px; border: 1px solid #d1d7db; border-radius: 6px; padding: 0 10px; font: inherit; font-size: 15px; outline: 0; }
      .wa-prompt-campos input:focus, .wa-prompt-texto textarea:focus { border-color: var(--wa-verde); box-shadow: 0 0 0 1px var(--wa-verde); }
      .wa-prompt-texto textarea { min-height: 52vh; resize: vertical; border: 1px solid #d1d7db; border-radius: 6px; padding: 12px;
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 13.5px; line-height: 1.55; outline: 0; color: var(--wa-texto); }
      .wa-prompt-texto small { color: var(--wa-texto-2); font-size: 12px; text-align: right; }
      .wa-interruptor { display: flex; align-items: center; gap: 12px; cursor: pointer; padding: 10px 12px; border: 1px solid var(--wa-borda); border-radius: 8px; }
      .wa-interruptor input { position: absolute; opacity: 0; pointer-events: none; }
      .wa-interruptor-trilho { width: 40px; height: 22px; border-radius: 11px; background: #c5ccd0; position: relative; flex: none; transition: background .15s; }
      .wa-interruptor-trilho span { position: absolute; top: 2px; left: 2px; width: 18px; height: 18px; border-radius: 50%; background: #fff;
        box-shadow: 0 1px 2px rgba(0,0,0,.2); transition: left .15s; }
      .wa-interruptor input:checked + .wa-interruptor-trilho { background: var(--wa-verde); }
      .wa-interruptor input:checked + .wa-interruptor-trilho span { left: 20px; }
      .wa-interruptor input:focus-visible + .wa-interruptor-trilho { box-shadow: 0 0 0 2px #fff, 0 0 0 4px var(--wa-verde); }
      .wa-interruptor-texto { display: flex; flex-direction: column; }
      .wa-interruptor-texto strong { font-size: 14px; font-weight: 600; }
      .wa-interruptor-texto small { font-size: 13px; color: var(--wa-texto-2); }
      .wa-prompt-msg { font-size: 13.5px; border-radius: 6px; padding: 9px 12px; }
      .wa-prompt-msg.ok { background: #e7f6f2; color: #075e54; }
      .wa-prompt-msg.erro { background: #fde2e1; color: #8a1f17; }
      .wa-prompt-acoes { display: flex; justify-content: flex-end; gap: 8px; flex-wrap: wrap; }
      .wa-botao-pri, .wa-botao-sec { height: 40px; border-radius: 20px; padding: 0 18px; font-size: 14px; font-weight: 500; }
      .wa-botao-pri { border: 0; background: var(--wa-verde); color: #fff; }
      .wa-botao-pri:hover:not(:disabled) { background: var(--wa-verde-escuro); }
      .wa-botao-sec { border: 1px solid #d1d7db; background: #fff; color: #3b4a54; }
      .wa-botao-sec:hover:not(:disabled) { background: #f7f8fa; }
      .wa-botao-pri:disabled, .wa-botao-sec:disabled { opacity: .5; cursor: default; }

      /* Login */
      .wa-login { min-height: 100dvh; background: var(--wa-fundo-app); display: flex; flex-direction: column; align-items: center; }
      .wa-login-faixa { width: 100%; height: 222px; background: var(--wa-verde); flex: none; }
      .wa-login-cartao { margin: -150px 16px 0; width: calc(100% - 32px); max-width: 420px; background: #fff; border-radius: 6px;
        box-shadow: 0 17px 50px rgba(11,20,26,.19); padding: 40px 32px 32px; display: flex; flex-direction: column; gap: 14px; }
      .wa-login-logo { width: 56px; height: 56px; border-radius: 50%; background: var(--wa-verde); color: #fff; display: flex; align-items: center; justify-content: center; }
      .wa-login-logo svg { width: 28px; height: 28px; }
      .wa-login h1 { margin: 6px 0 0; font-size: 24px; font-weight: 400; color: #41525d; }
      .wa-login p { margin: 0; color: var(--wa-texto-2); font-size: 14px; line-height: 20px; }
      .wa-login input { height: 44px; border: 1px solid #d1d7db; border-radius: 6px; padding: 0 12px; font: inherit; font-size: 16px; outline: 0; }
      .wa-login input:focus { border-color: var(--wa-verde); box-shadow: 0 0 0 1px var(--wa-verde); }
      .wa-login button { height: 44px; border: 0; border-radius: 22px; background: var(--wa-verde); color: #fff; font-weight: 500; font-size: 15px; }
      .wa-login button:hover { background: var(--wa-verde-escuro); }
      .wa-login-erro { color: #c0392b; font-size: 13px; }

      /* ===== Celular ===== */
      @media (max-width: 760px) {
        .so-desktop { display: none; }
        .so-celular { display: inline; }
        .wa-faixa.so-celular { display: block; }

        .wa-fundo { background: var(--wa-painel); }
        .wa-app { box-shadow: none; flex-direction: column; }
        .wa-trilho { display: none; }
        .wa-app > aside, .wa-app > main, .wa-app > section { flex: 1; min-height: 0; }
        .wa-lista { width: 100%; max-width: none; min-width: 0; border-right: 0; }
        .wa-chat { display: none; }
        .wa-app.com-chat .wa-lista { display: none; }
        .wa-app.com-chat .wa-chat { display: flex; }

        /* Abas embaixo, escondidas dentro da conversa */
        .wa-abas-baixo { display: flex; flex: none; background: #fff; border-top: 1px solid var(--wa-borda);
          padding: 4px 6px calc(4px + env(safe-area-inset-bottom)); justify-content: space-around; }
        .wa-app.aba-conversas.com-chat .wa-abas-baixo { display: none; }
        .wa-abas-baixo { overflow-x: auto; scrollbar-width: none; scroll-snap-type: x proximity; }
        .wa-abas-baixo::-webkit-scrollbar { display: none; }
        .wa-abas-baixo .wa-nav-botao { flex: 1 0 64px; min-width: 64px; width: auto; font-size: 11.5px; padding: 6px 2px; border-radius: 16px; white-space: nowrap; scroll-snap-align: start; }
        .wa-abas-baixo .wa-nav-botao.ativo { background: transparent; }
        .wa-abas-baixo .wa-nav-botao.ativo svg { background: #d9fdd3; border-radius: 14px; padding: 2px 16px; width: 56px; height: 28px; box-sizing: border-box; }
        .wa-abas-baixo .wa-nav-badge { right: calc(50% - 26px); }

        .wa-topo { background: var(--wa-verde-escuro); color: #fff; padding: 0 8px 0 14px;
          padding-top: env(safe-area-inset-top); height: calc(56px + env(safe-area-inset-top)); }
        .wa-topo-titulo { font-size: 20px; font-weight: 500; }
        .wa-topo-contador { color: rgba(255,255,255,.8); }
        .wa-link { color: #fff; }
        .wa-link:hover { background: rgba(255,255,255,.12); }
        .wa-topo .wa-avatar { width: 38px; height: 38px; }
        .wa-topo-chat { border-left: 0; gap: 6px; padding-left: 4px; }
        .wa-voltar { display: inline-flex; color: #fff; padding: 8px; margin: 0; border-radius: 50%; }
        .wa-voltar:active { background: rgba(255,255,255,.15); }
        .wa-topo-nome { font-size: 17px; font-weight: 500; }
        .wa-topo-sub { color: rgba(255,255,255,.8); font-size: 12.5px; }
        .wa-botao-ia { background: rgba(255,255,255,.15); color: #fff; border: 0; padding: 8px 12px; min-height: 36px; }
        .wa-botao-icone { color: #fff; }
        .wa-botao-icone:hover { background: rgba(255,255,255,.15); }
        .wa-botao-ia.pausada { background: #fff; color: var(--wa-verde-escuro); }

        .wa-busca { padding: 8px 12px 4px; }
        .wa-busca-campo { height: 40px; border-radius: 20px; }
        .wa-busca-campo input { font-size: 16px; }
        .wa-barra-pipeline { padding: 6px 12px 10px; }
        .wa-chip { padding: 6px 12px; font-size: 13.5px; }
        .wa-item:active { background: var(--wa-ativo); }
        .wa-item-nome { font-size: 16.5px; font-weight: 500; }
        .wa-avatar { width: 50px; height: 50px; }

        .wa-faixa-etapa { padding: 7px 10px; }
        .wa-faixa-etapa-rotulo { display: none; }
        .wa-etapa-pilula { padding: 5px 11px; font-size: 13px; }
        .wa-faixa { font-size: 12.5px; padding: 7px 12px; }
        .wa-mensagens { padding: 8px 10px; overscroll-behavior: contain; }
        .wa-balao { max-width: 86%; font-size: 15.5px; line-height: 21px; }
        .wa-dia span { font-size: 12px; }

        .wa-rodape { padding: 6px 6px calc(6px + env(safe-area-inset-bottom)); background: var(--wa-chat); gap: 6px; min-height: 0; }
        .wa-rodape textarea { font-size: 16px; border-radius: 22px; padding: 11px 16px; min-height: 44px; box-shadow: var(--wa-sombra); }
        .wa-enviar { width: 46px; height: 46px; flex: none; background: var(--wa-verde-escuro); color: #fff !important; }
        .wa-enviar:disabled { opacity: 1; background: #8fbfb6; }
        .wa-fechada { background: #fff; border-radius: 10px; margin: 2px 4px; }

        .wa-quadro { padding: 12px; gap: 10px; scroll-snap-type: x mandatory; }
        .wa-coluna { flex: 0 0 84%; max-width: none; scroll-snap-align: start; }
        .wa-cartao-mover { font-size: 16px; padding: 7px; }

        .wa-prompt { padding: 10px; }
        .wa-prompt-cartao { padding: 16px; gap: 14px; }
        .wa-prompt-campos { grid-template-columns: 1fr; }
        .wa-prompt-campos input { font-size: 16px; }
        .wa-prompt-texto textarea { font-size: 16px; min-height: 45vh; }
        .wa-prompt-acoes { justify-content: stretch; }
        .wa-prompt-acoes button { flex: 1 1 auto; }

        .adm-resumo { grid-template-columns: 1fr 1fr; }
        .adm-card.destaque { grid-column: 1 / -1; }
        .adm-card strong { font-size: 19px; }
        .adm-grade { grid-template-columns: 1fr 1fr; }
        .adm-campos { grid-template-columns: 1fr; }
        .adm-campos input { font-size: 16px; max-width: none; }
        .adm-bloco { padding: 14px; }
        .adm-tabela { font-size: 13px; }
        .adm-tabela th, .adm-tabela td { padding: 6px 4px; }
        .wa-abas-baixo .wa-nav-botao { font-size: 11px; }
        .wa-abas-baixo .wa-nav-botao.ativo svg { padding: 2px 12px; width: 48px; }
        .wa-abas-baixo .wa-nav-badge { right: calc(50% - 22px); }
      }
      .acesso-ultimo { color: var(--in-rosa, #d6249f) !important; font-weight: 600; }

      .wa-filtro-numeros, .com-numeros { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
      .wa-filtro-numeros { padding: 6px 12px 0; }
      .wa-pipe-numeros { padding: 10px 16px 0; }
      .wa-filtro-numeros > span, .com-numeros > span { font-size: 12px; font-weight: 600; color: var(--wa-texto-2); text-transform: uppercase; letter-spacing: .04em; margin-right: 2px; }
      .com-numeros small { flex-basis: 100%; color: var(--wa-texto-2); font-size: 12.5px; }
      .wa-filtros-linha { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 8px 12px 0; }
      .wa-pipe-numeros.wa-filtros-linha { padding: 10px 16px 0; }
      .sn { position: relative; }
      .sn-botao { display: inline-flex; align-items: center; gap: 8px; border: 1px solid #d1d7db; background: #fff; border-radius: 999px; padding: 6px 12px; font: inherit; font-size: 13.5px; color: var(--wa-texto); cursor: pointer; max-width: 240px; }
      .sn-botao span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .sn-botao b { font-size: 12px; color: var(--wa-texto-2); font-weight: 600; }
      .sn-botao i { font-style: normal; font-size: 11px; color: var(--wa-texto-2); }
      .sn-botao.ativo { border-color: var(--wa-verde); background: #f4edff; color: var(--wa-verde-escuro); font-weight: 600; }
      .sn-lista { position: absolute; z-index: 60; top: calc(100% + 6px); left: 0; width: 250px; max-height: 360px; overflow-y: auto; background: #fff; border: 1px solid var(--wa-borda); border-radius: 14px; box-shadow: 0 14px 40px rgba(40,10,90,.18); padding: 6px; }
      .sn-acoes { display: flex; justify-content: space-between; padding: 4px 6px 6px; border-bottom: 1px solid var(--wa-borda); margin-bottom: 4px; position: sticky; top: -6px; background: #fff; }
      .sn-acoes button { border: 0; background: none; color: var(--wa-verde); font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; padding: 4px; }
      .sn-item { display: flex; align-items: center; gap: 10px; padding: 8px 8px; border-radius: 10px; font-size: 14px; cursor: pointer; }
      .sn-item:hover { background: #f8f4ff; }
      .sn-item input { width: 17px; height: 17px; accent-color: var(--wa-verde); margin: 0; }
      .sn-item span { flex: 1; }
      .sn-item b { font-size: 12px; color: var(--wa-texto-2); font-weight: 600; }
      .fc { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
      .fc > span { font-size: 12px; font-weight: 600; color: var(--wa-texto-2); text-transform: uppercase; letter-spacing: .04em; margin-right: 2px; }
      .fc-data { position: relative; cursor: pointer; }
      .fc-data input { position: absolute; left: 0; bottom: 0; width: 100%; height: 0; opacity: 0; border: 0; padding: 0; pointer-events: none; }

      /* ===== Tiques de entrega e alerta de número ===== */
      .wa-tique { display: inline-block; vertical-align: -1px; margin-left: 4px; color: #8a7fa6; }
      .wa-tique.lido { color: #34b7f1; }
      .wa-tique.enviando { opacity: .7; }
      i.wa-tique.falhou { font-style: normal; font-weight: 700; color: #fff; background: #dc2626; border-radius: 50%; width: 14px; height: 14px; line-height: 14px; text-align: center; font-size: 10px; cursor: help; }
      .wa-alerta-numero { position: fixed; top: 10px; left: 50%; transform: translateX(-50%); z-index: 80; max-width: min(760px, calc(100% - 24px));
        background: #dc2626; color: #fff; border-radius: 12px; padding: 10px 16px; box-shadow: 0 12px 30px -12px rgba(220,38,38,.6);
        display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: center; font-size: 13.5px; }
      .wa-alerta-numero b { font-size: 14px; }
      .wa-alerta-numero { padding-right: 40px; }
      .wa-alerta-fechar { position: absolute; top: 6px; right: 8px; background: none; border: 0; color: #fff; font-size: 22px; line-height: 1; cursor: pointer; padding: 4px 6px; border-radius: 6px; }
      .wa-alerta-fechar:hover { background: rgba(255,255,255,.15); }
      .wa-alerta-numero span { opacity: .95; }
      .wa-alerta-numero .wa-link { color: #fff; text-decoration: underline; font-weight: 600; }
      .wa-alerta-numero + .wa-alerta-numero { top: 76px; }
      .av-opcoes { display: flex; flex-wrap: wrap; gap: 10px 24px; margin: 10px 0 4px; }
      .av-opcoes .wa-interruptor { display: inline-flex; align-items: center; gap: 8px; font-size: 14px; }
      .apr-saldo-alerta { background: #fef2f2; border: 1px solid #fecaca; color: #991b1b; border-radius: 12px; padding: 10px 14px; font-size: 14px; }

      /* ===== Valores de venda ===== */
      .wa-tag-valor { font-size: 11.5px; padding: 1px 7px; border-radius: 10px; background: #e7f6ee; color: #1a7f4b; font-weight: 600; white-space: nowrap; font-style: normal; }
      .wa-coluna-valor { font-size: 12px; font-weight: 600; color: #1a7f4b; margin-left: auto; margin-right: 6px; }
      .adm-resumo.com-cards { grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); }
      .fin-auto { font-style: normal; font-size: 10.5px; padding: 0 5px; border-radius: 6px; background: #f1e9fe; color: #6420d8; font-weight: 600; vertical-align: 1px; }
      /* ===== Aprovar ===== */
      .apr-aviso { background: #fff7ed; border: 1px solid #fed7aa; color: #7c2d12; border-radius: 12px; padding: 10px 14px; font-size: 14px; }
      .apr-pedido { display: flex; flex-direction: column; gap: 8px; border-left: 4px solid var(--wa-borda); }
      .apr-pacote { font-size: 16px; }
      .apr-nome { background: none; border: 0; padding: 0; font: inherit; font-weight: 600; color: var(--wa-verde-escuro); cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
      .apr-saldo { white-space: nowrap; flex-shrink: 0; }
      .apr-campos { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 10px 14px; }
      .apr-campos label { display: flex; flex-direction: column; gap: 4px; font-size: 12.5px; color: #4b3d6b; }
      .apr-campos input, .apr-num, .apr-busca { border: 1px solid #ddd0f3; border-radius: 8px; padding: 8px 10px; font: inherit; font-size: 14px; color: var(--wa-texto); background: #fff; min-width: 0; }
      .apr-campos input:focus, .apr-num:focus, .apr-busca:focus { outline: 2px solid rgba(123,47,247,.35); border-color: var(--wa-verde); }
      .apr-link { flex: 1 1 320px; }
      .apr-valor { flex: 0 0 130px; }
      .apr-abrir { padding-bottom: 9px; }
      .apr-falta { color: #c2410c; font-size: 12px; }
      .apr-itens { display: flex; flex-direction: column; border: 1px solid var(--wa-borda); border-radius: 10px; overflow: hidden; }
      .apr-item { display: grid; grid-template-columns: minmax(110px, 1.1fr) 110px minmax(150px, 1.6fr) minmax(140px, 1.4fr); gap: 10px; align-items: center; padding: 8px 12px; border-top: 1px solid var(--wa-borda); font-size: 14px; }
      .apr-item:first-child { border-top: 0; }
      .apr-item-topo { background: var(--in-suave); font-size: 11.5px; text-transform: uppercase; letter-spacing: .04em; color: #6a5c88; font-weight: 600; }
      .apr-item.com-erro { background: #fff7ed; }
      .apr-item-nome { font-weight: 500; }
      .apr-item .apr-num { width: 100%; max-width: 120px; }
      .apr-servico { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
      .apr-servico small { color: #6a5c88; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .apr-andamento { font-size: 12.5px; color: #4b3d6b; }
      .apr-item.com-erro .apr-andamento { color: #c2410c; }
      .apr-confirma { font-weight: 600; color: #3d1a78; }
      .apr-ajuda { margin: 0 0 10px; color: var(--wa-texto-2); font-size: 13.5px; }
      .auto-conf { margin: 10px 0 4px; padding: 10px 12px; border-radius: 10px; font-size: 13.5px; border: 1px solid; }
      .auto-conf.ok { background: #f0fdf4; border-color: #bbf7d0; color: #14532d; }
      .auto-conf.atencao { background: #fff7ed; border-color: #fed7aa; color: #7c2d12; }
      .auto-conf-topo { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
      .auto-regras { margin: 6px 0 0; padding: 0; list-style: none; display: grid; gap: 3px; }
      .auto-regras li.sim { color: #166534; }
      .auto-regras li.nao { color: #9a3412; }
      .auto-comp { margin-top: 6px; display: flex; flex-wrap: wrap; gap: 6px; align-items: baseline; color: var(--wa-texto-2); }
      .auto-comp a { color: #7b2ff7; }
      .auto-ponto { margin-left: 6px; font-size: 11px; padding: 1px 7px; border-radius: 999px; background: #eee9f7; color: #6b5f86; font-weight: 600; }
      .auto-ponto.on { background: #dcfce7; color: #166534; }
      .auto-regras-tela { display: grid; gap: 14px; }
      .auto-chave { display: flex; justify-content: space-between; align-items: center; gap: 16px; padding: 16px 18px; border-radius: 14px; border: 1px solid var(--wa-borda); background: var(--wa-fundo-card, #fff); flex-wrap: wrap; }
      .auto-chave.ligada { border-color: #86efac; background: #f0fdf4; }
      .auto-chave p { margin: 4px 0; color: var(--wa-texto-2); font-size: 13.5px; max-width: 640px; }
      .auto-chave small { color: var(--wa-texto-2); }
      .auto-grade { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
      .auto-num small { color: var(--wa-texto-2); font-size: 12px; line-height: 1.35; }
      .auto-num-in { display: flex; align-items: center; gap: 6px; }
      .auto-num-in i { font-style: normal; color: var(--wa-texto-2); font-size: 13px; }
      .auto-num-in input { width: 100%; min-width: 0; }
      .auto-check { display: flex; gap: 8px; align-items: flex-start; margin-top: 10px; font-size: 13.5px; }
      .auto-oferta { border: 1px solid var(--wa-borda); border-radius: 10px; padding: 10px; margin-bottom: 10px; display: grid; gap: 6px; }
      .auto-oferta input { padding: 7px 9px; border: 1px solid var(--wa-borda); border-radius: 8px; font: inherit; background: var(--wa-fundo-card, #fff); color: inherit; min-width: 0; }
      .auto-oferta-topo { display: grid; grid-template-columns: 1fr 120px 34px; gap: 8px; align-items: center; }
      .auto-oferta-topo input:first-child { font-weight: 600; }
      .auto-oferta-item { display: grid; grid-template-columns: 110px 1fr 34px; gap: 8px; align-items: center; }
      .auto-fixas { margin: 0; padding-left: 18px; display: grid; gap: 6px; font-size: 13.5px; color: var(--wa-texto-2); }
      .auto-fixas b { color: var(--wa-texto, inherit); }
      .apr-grupo { display: flex; flex-direction: column; gap: 6px; padding: 10px 0; border-top: 1px solid var(--wa-borda); }
      .apr-grupo:first-of-type { border-top: 0; }
      .apr-linha-serv { display: grid; grid-template-columns: minmax(150px, 1fr) 110px 140px minmax(0, 2fr); gap: 10px; align-items: center; font-size: 14px; padding: 4px 0; }
      .adm-bloco > .apr-linha-serv { grid-template-columns: minmax(200px, 1.2fr) 140px minmax(0, 2fr); }
      .apr-linha-edit { grid-template-columns: minmax(140px, 1fr) 100px 130px 34px minmax(0, 2fr); }
      .apr-nome { min-width: 0; padding: 7px 9px; border: 1px solid var(--wa-borda); border-radius: 8px; font: inherit; background: var(--wa-fundo-card, #fff); color: inherit; }
      .apr-x { width: 32px; height: 32px; border-radius: 8px; border: 1px solid var(--wa-borda); background: transparent; color: #c2410c; cursor: pointer; font-size: 14px; }
      .apr-x:disabled { opacity: .35; cursor: not-allowed; }
      .ped-lead { max-width: 720px; }
      .ped-vazio { padding: 14px; border: 1px dashed var(--wa-borda); border-radius: 10px; text-align: center; color: #6b5f86; font-size: 14px; margin-bottom: 8px; }
      .ped-outros { margin: 10px 0; }
      .apr-grupo-topo { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
      .apr-tirar-todos { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 4px 0 8px; font-size: 13px; }
      .apr-linha-serv small { color: #6a5c88; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .apr-busca { width: 100%; margin-bottom: 6px; }
      .apr-achados { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; max-height: 420px; overflow: auto; border: 1px solid var(--wa-borda); border-radius: 10px; }
      .apr-achados li { display: grid; grid-template-columns: 70px 1fr auto; gap: 10px; align-items: center; padding: 8px 12px; border-top: 1px solid var(--wa-borda); font-size: 13.5px; }
      .apr-achados li:first-child { border-top: 0; }
      .apr-achados span { display: flex; flex-direction: column; min-width: 0; }
      .apr-achados small { color: #6a5c88; font-size: 12px; }
      @media (max-width: 760px) {
        .apr-item { grid-template-columns: 1fr 1fr; }
        .apr-item-topo { display: none; }
        .apr-item-nome { grid-column: 1 / -1; }
        .apr-andamento { grid-column: 1 / -1; }
        .apr-linha-serv, .adm-bloco > .apr-linha-serv { grid-template-columns: 1fr 1fr; }
        .apr-linha-edit { grid-template-columns: 1fr 90px 34px; }
        .apr-linha-edit .apr-num[list] { grid-column: 1 / 3; }
        .apr-linha-serv > span:first-child, .apr-linha-serv small { grid-column: 1 / -1; }
        .apr-valor { flex: 1 1 120px; }
      }
      /* ===== Identidade Inner: preto, branco e vermelho (roxo só como cor de apoio) ===== */
      .in-simbolo { display: block; width: 100%; height: auto; }
      .wa-fundo { background: linear-gradient(var(--in-preto) 0 127px, var(--wa-fundo-app) 127px); }
      .wa-app { box-shadow: 0 24px 60px -30px rgba(15,15,17,.55); }
      @media (min-width: 1441px) { .wa-app { border-radius: 14px; overflow: hidden; } }

      /* Trilho lateral escuro */
      .wa-trilho { background: var(--in-preto); border-right: 1px solid #000; min-height: 0; overflow-y: auto; overflow-x: hidden; scrollbar-width: none; }
      .wa-trilho::-webkit-scrollbar { display: none; }
      .wa-trilho .wa-nav-botao { flex: none; }
      @media (max-height: 940px) { .wa-trilho { gap: 2px; padding: 8px 0; } .wa-trilho .wa-nav-botao { padding: 6px 0; } .wa-trilho-logo { width: 42px; height: 42px; margin-bottom: 4px; } }
      .wa-trilho-logo { width: 46px; height: 46px; border-radius: 12px; background: #fff; border: 0; padding: 9px 6px; box-shadow: none; }
      .wa-trilho-logo svg { width: 100%; height: auto; }
      .wa-trilho .wa-nav-botao { color: #9b9ba3; position: relative; }
      .wa-trilho .wa-nav-botao:hover { background: var(--in-preto-2); color: #fff; }
      .wa-trilho .wa-nav-botao.ativo { background: var(--in-preto-2); color: #fff; }
      .wa-trilho .wa-nav-botao.ativo svg { color: var(--in-vermelho); }
      .wa-trilho .wa-nav-botao.ativo::before { content: ''; position: absolute; left: -5px; top: 10px; bottom: 10px; width: 3px; border-radius: 0 3px 3px 0; background: var(--in-vermelho); }
      .wa-nav-badge, .wa-badge { background: var(--in-vermelho); color: #fff; }
      .wa-trilho .wa-nav-badge { box-shadow: 0 0 0 2px var(--in-preto); }

      /* Lista de conversas */
      .wa-item-hora.verde { color: var(--in-vermelho); font-weight: 600; }
      .wa-item:hover { background: var(--wa-hover); }
      .wa-item.ativo { background: var(--wa-ativo); box-shadow: inset 3px 0 0 var(--in-vermelho); }
      .wa-item-nome { font-size: 15px; font-weight: 600; letter-spacing: -.005em; }
      .wa-topo { background: var(--wa-topo); border-bottom: 1px solid var(--wa-borda); }
      .wa-topo-titulo { font-weight: 700; letter-spacing: -.015em; color: var(--wa-texto); }
      .wa-avatar { background: linear-gradient(135deg, #3a3a40, #121214); color: #fff; }
      .wa-chip { border-color: var(--wa-borda); color: #3f3f46; background: #fff; transition: background .12s, border-color .12s; }
      .wa-chip:hover { background: #f4f4f5; }
      .wa-chip.ativo { background: var(--in-preto); border-color: var(--in-preto); color: #fff; }
      .wa-chip-naolida.ativo { background: var(--in-vermelho); border-color: var(--in-vermelho); }
      .wa-busca-campo { background: #f4f4f5; border: 1px solid transparent; transition: border-color .12s, background .12s; }
      .wa-busca-campo:focus-within { background: #fff; border-color: #c9c9ce; }
      .wa-tag-numero { background: var(--in-roxo-suave); color: #5b21b6; }

      /* Seletor de números e filtro por dia */
      .sn-botao.ativo { border-color: var(--in-preto); background: var(--in-preto); color: #fff; }
      .sn-botao.ativo b, .sn-botao.ativo i { color: rgba(255,255,255,.8); }
      .sn-item:hover { background: #f4f4f5; }
      .sn-item input { accent-color: var(--in-vermelho); }
      .sn-acoes button { color: var(--in-vermelho); }

      /* Conversa aberta */
      .wa-mensagens { background-color: var(--wa-chat); background-image: radial-gradient(rgba(15,15,17,.045) 1px, transparent 1px); }
      .wa-balao { border-radius: 12px; box-shadow: 0 1px 1.5px rgba(15,15,17,.08); }
      .wa-balao.entrada { border-top-left-radius: 4px; }
      .wa-balao.saida { border-top-right-radius: 4px; }
      .wa-balao.saida.humano { background: var(--in-roxo-suave); }
      .wa-rotulo { color: var(--in-vermelho-escuro); }
      .wa-rotulo.humano { color: #5b21b6; }
      .wa-dia span { color: #52525b; background: #fff; border-radius: 999px; font-size: 11.5px; letter-spacing: .03em; box-shadow: var(--wa-sombra); }
      .wa-botao-ia { color: var(--wa-texto); border-color: var(--wa-borda); }
      .wa-botao-ia.pausada { background: var(--in-vermelho); color: #fff; border-color: transparent; }
      .wa-lead-editar { color: var(--in-vermelho); }
      .wa-faixa-proximo, .wa-prompt-msg.ok, .compra-faixa { background: #f4f4f5; color: #27272a; border-color: var(--wa-borda); }
      .compra-pergunta small, .compra-nao { color: var(--wa-texto-2); }
      .compra-botoes select, .compra-outro { border-color: #d4d4d8; }
      .wa-rodape { background: #fff; border-top: 1px solid var(--wa-borda); }
      .wa-rodape textarea { border: 1px solid var(--wa-borda); border-radius: 12px; }
      .wa-rodape textarea:focus { outline: none; border-color: #a1a1aa; }
      .wa-enviar:not(:disabled) { color: var(--in-vermelho); }

      .wa-boasvindas-icone { background: #fdeceb; color: var(--in-vermelho); }
      .wa-boasvindas h2 { color: var(--wa-texto); font-weight: 700; font-size: 26px; letter-spacing: -.02em; }
      .wa-chat:has(.wa-boasvindas) { background: var(--wa-painel); border-bottom: 4px solid var(--in-vermelho); }

      /* Botões */
      .wa-botao-pri { background: var(--in-vermelho); color: #fff; box-shadow: 0 6px 16px -10px rgba(227,38,47,.8); font-weight: 600; transition: background .12s, transform .06s; }
      .wa-botao-pri:hover:not(:disabled) { background: var(--in-vermelho-escuro); filter: none; }
      .wa-botao-pri:active:not(:disabled) { transform: translateY(1px); }
      .wa-botao-sec { border-color: #d4d4d8; color: var(--wa-texto); background: #fff; font-weight: 500; }
      .wa-botao-sec:hover:not(:disabled) { background: #f4f4f5; border-color: #a1a1aa; }
      .wa-botao-pri.dsp-confirmar { background: #c2410c; }
      .wa-link { color: var(--in-vermelho); }
      .wa-fundo :focus-visible { outline: 2px solid rgba(227,38,47,.55); outline-offset: 2px; }

      /* Pipeline, telas de conteúdo e cartões */
      .wa-pipeline, .wa-secao-prompt, .as-tela { background: var(--wa-fundo-app); }
      .wa-coluna { background: #ececef; }
      .wa-coluna.alvo { background: #fde2e1; }
      .wa-coluna-vazia { border-color: #d4d4d8; color: #8a8a93; }
      .wa-cartao-mover, .wa-fundo .wa-cartao-mover { background: #f4f4f5; color: #3f3f46; }
      .wa-cartao-previa, .wa-prompt-campos span, .wa-prompt-texto > span, .fin-datas span, .dsp-campos span, .adm-campos span { color: #3f3f46; }
      .wa-prompt-campos input, .wa-prompt-texto textarea, .fin-datas input, .dsp-campos input, .dsp-lista, .adm-campos input, .adm-campos select,
      .loja-acoes select, .loja-itens, .mel-form input, .mel-form textarea, .mel-comentar textarea, .wa-login input { border-color: #d4d4d8; }
      .wa-prompt-cartao, .adm-card, .adm-bloco { border-radius: 14px; box-shadow: 0 1px 2px rgba(15,15,17,.05), 0 10px 28px -24px rgba(15,15,17,.45); border: 1px solid var(--wa-borda); }
      .adm-card.destaque { background: var(--in-preto); border-color: transparent; color: #fff; }
      .adm-grade > div, .fin-tipo { background: #f6f6f7; }
      .adm-barra, .com-funil-trilho { background: #ececef; }
      .com-hoje { background: #fff; border-color: var(--wa-borda); }
      .com-hoje-rotulo { color: var(--in-vermelho); }
      .com-hoje-numeros strong { color: var(--wa-texto); }
      .com-hoje-numeros span, .com-hoje-comp small { color: var(--wa-texto-2); }
      .com-linha-hoje td { background: #fdf1f1; }
      .com-linha-hoje td:first-child { box-shadow: inset 3px 0 0 var(--in-vermelho); }
      .com-barra, .fin-barra { background: var(--in-grad); }
      .com-lead:hover, .com-cliente:hover, .com-lista-linha:hover { background: #f6f6f7; }
      .com2-hoje { background: linear-gradient(135deg, #18181b, #0f0f11 60%, #2a1012); }
      .dsp-tpl { border-color: var(--wa-borda); }
      .dsp-tpl.ativo { background: #fdf1f1; border-color: #f3c4c2; }
      .rr-midia { background: var(--in-roxo-suave); color: #5b21b6; }
      .as-eu > div { background: var(--in-preto); color: #fff; }
      .as-sugestao { border-color: var(--wa-borda); }
      .as-proposta { border-color: #d4d4d8; }
      .as-proposta-topo i { color: var(--in-vermelho); }
      .mel-check input:focus-visible + span { box-shadow: 0 0 0 3px rgba(227,38,47,.3); }
      .mel-corpo em, .mel-acoes .wa-link, .loja-acoes .wa-link, .loja-pacote .wa-link, .adm-bloco .wa-prompt-acoes .wa-link { color: var(--in-vermelho-escuro); }
      .mel-item, .rr-item, .fin-lanc, .dsp-item { border-color: var(--wa-borda); }
      .mel-comentario { background: #f6f6f7; }
      .wa-interruptor { border-color: var(--wa-borda); }
      .wa-interruptor input:checked + .wa-interruptor-trilho { background: var(--in-vermelho); }
      .ins-cartao { border-left-color: var(--in-roxo); }
      .ins-destaque { color: var(--in-roxo); }
      .ped-linha input[type=checkbox] { accent-color: var(--in-vermelho); }
      .apr-campos input:focus, .apr-num:focus, .apr-busca:focus { outline: 2px solid rgba(227,38,47,.3); border-color: var(--in-vermelho); }
      .auto-comp a { color: var(--in-vermelho-escuro); }
      .wa-fundo { --gr-cor: #e3262f; --gr-c1: #e3262f; --gr-c2: #18181b; --gr-c3: #e08a1e; --gr-c4: #1f9e89; --gr-c5: #7b2ff7; --gr-c6: #6b7280; }

      /* Login */
      .wa-login { background: var(--in-preto); }
      .wa-login-faixa { background: var(--in-grad); }
      .wa-login-cartao { border-radius: 18px; box-shadow: 0 30px 80px -30px rgba(0,0,0,.8); }
      .wa-login-logo { width: 66px; height: 66px; border-radius: 16px; background: #fff; border: 1px solid var(--wa-borda); padding: 13px 9px; box-shadow: var(--wa-sombra); }
      .wa-login-logo svg { width: 100%; height: auto; }
      .wa-login h1 { color: var(--wa-texto); font-weight: 700; letter-spacing: -.02em; }
      .wa-login button { background: var(--in-vermelho); font-weight: 600; box-shadow: 0 10px 24px -12px rgba(227,38,47,.8); }
      .wa-login button:hover { background: var(--in-vermelho-escuro); filter: none; }

      @media (max-width: 760px) {
        .wa-fundo { background: var(--wa-painel); }
        .wa-topo { background: var(--in-preto); border-bottom: 0; }
        .wa-topo .wa-topo-titulo, .wa-topo .wa-link, .wa-topo .wa-topo-contador, .wa-topo .wa-botao-icone { color: #fff; }
        .wa-abas-baixo { background: #fff; border-top: 1px solid var(--wa-borda); }
        .wa-abas-baixo .wa-nav-botao { color: #71717a; }
        .wa-abas-baixo .wa-nav-botao.ativo { color: var(--wa-texto); background: transparent; }
        .wa-abas-baixo .wa-nav-botao.ativo svg { background: #fdeceb; color: var(--in-vermelho); }
        .wa-enviar { background: var(--in-vermelho); }
        .wa-enviar:disabled { background: #d4d4d8; }
        .wa-botao-ia.pausada { background: #fff; color: var(--in-vermelho); }
        .wa-busca-campo { border-radius: 20px; }
        .wa-topo .wa-botao-sec, .wa-topo .wa-botao-ia:not(.pausada) { background: rgba(255,255,255,.12); color: #fff; border-color: rgba(255,255,255,.22); }
        .wa-fundo:has(.com-chat) .sau-faixas { display: none; }
      }
    `}</style>
  );
}
