import { NextResponse, type NextRequest } from 'next/server';

// Loja da Inner (endereço principal: innersocial.com.br):
//   innersocial.com.br/            -> mostra a loja (/inner), com o endereço limpo
//   innersocial.com.br/inner       -> manda para innersocial.com.br/
//   innersocial.com.br/viralize/*  -> abre as próprias páginas
//   innersocial.com.br/qualquer    -> manda para a página inicial da loja
//   www.innersocial.com.br e loja.innersocial.com.br -> mandam para innersocial.com.br com o mesmo caminho e parâmetros
//     (links antigos com ?pedido=, ?indica=, ?servico= e #/indique continuam funcionando)
// upfollow.com.br mostra a loja no próprio endereço.
//
// Painel de atendimento:
//   painel.innersocial.com.br/       -> manda para /acessochat
//   O painel não abre pelos domínios da loja.
const DOMINIO_LOJA = 'innersocial.com.br';
const DOMINIOS_LOJA = [DOMINIO_LOJA, 'upfollow.com.br', 'www.upfollow.com.br'];
const DOMINIOS_PARA_LOJA = ['www.innersocial.com.br', 'loja.innersocial.com.br'];
const DOMINIO_PAINEL = 'painel.innersocial.com.br';

export function middleware(req: NextRequest) {
  const host = (req.headers.get('host') ?? '').toLowerCase().split(':')[0];
  const url = req.nextUrl.clone();
  const caminho = url.pathname;

  if (DOMINIOS_PARA_LOJA.includes(host)) {
    if (caminho.startsWith('/api/')) return NextResponse.next();
    return NextResponse.redirect(new URL(caminho + url.search, `https://${DOMINIO_LOJA}`), 308);
  }

  if (DOMINIOS_LOJA.includes(host)) {
    if (caminho.startsWith('/api/')) return NextResponse.next();
    // Página de anúncio, pedido e acompanhamento
    if (caminho === '/viralize' || caminho.startsWith('/viralize/')) return NextResponse.next();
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
