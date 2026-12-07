import { NextResponse, type NextRequest } from 'next/server';

// Loja da Inner:
//   loja.innersocial.com.br/          -> mostra a loja (/inner), com o endereço limpo
//   loja.innersocial.com.br/inner     -> manda para loja.innersocial.com.br/
//   loja.innersocial.com.br/qualquer  -> manda para a página inicial da loja
// O mesmo vale para upfollow.com.br.
// innersocial.com.br e www.innersocial.com.br vão para a loja (mantém ?pedido= e ?servico= dos links).
//
// Painel de atendimento:
//   painel.innersocial.com.br/       -> manda para /acessochat
//   O painel não abre pelos domínios da loja.
const DOMINIOS_LOJA = ['loja.innersocial.com.br', 'upfollow.com.br', 'www.upfollow.com.br'];
const DOMINIO_LOJA = 'loja.innersocial.com.br';
const DOMINIOS_PARA_LOJA = ['innersocial.com.br', 'www.innersocial.com.br'];
const DOMINIO_PAINEL = 'painel.innersocial.com.br';

export function middleware(req: NextRequest) {
  const host = (req.headers.get('host') ?? '').toLowerCase().split(':')[0];
  const url = req.nextUrl.clone();
  const caminho = url.pathname;

  // Página de anúncio, pedido e acompanhamento: innersocial.com.br/viralize/* abre as próprias páginas (não vai para a loja)
  if ((DOMINIOS_PARA_LOJA.includes(host) || DOMINIOS_LOJA.includes(host)) && (caminho === '/viralize' || caminho.startsWith('/viralize/'))) {
    return NextResponse.next();
  }

  if (DOMINIOS_PARA_LOJA.includes(host)) {
    return NextResponse.redirect(new URL(caminho + url.search, `https://${DOMINIO_LOJA}`), 308);
  }

  if (DOMINIOS_LOJA.includes(host)) {
    if (caminho.startsWith('/api/')) return NextResponse.next();
    if (caminho === '/') {
      url.pathname = '/inner';
      return NextResponse.rewrite(url);
    }
    const destino = host === 'www.upfollow.com.br' ? 'upfollow.com.br' : host;
    return NextResponse.redirect(new URL('/' + url.search, `https://${destino}`), 308);
  }

  if (host === DOMINIO_PAINEL && caminho === '/') {
    return NextResponse.redirect(new URL('/acessochat' + url.search, req.url), 307);
  }

  return NextResponse.next();
}

// Não passa por aqui: arquivos do Next (/_next) e arquivos com extensão (ícones, manifesto, service worker)
export const config = {
  matcher: ['/((?!_next/|.*\\..*).*)'],
};
