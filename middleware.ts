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
//   innersocial.com.br/acessochat    -> abre o painel
//   painel.innersocial.com.br/*      -> manda para innersocial.com.br/acessochat
// A Vercel manda innersocial.com.br para www.innersocial.com.br, então o principal é o www
const DOMINIO_LOJA = 'www.innersocial.com.br';
const DOMINIOS_LOJA = [DOMINIO_LOJA, 'innersocial.com.br', 'upfollow.com.br', 'www.upfollow.com.br'];
const DOMINIOS_PARA_LOJA = ['loja.innersocial.com.br'];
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
    // Painel de atendimento (só no endereço principal)
    if ((host === DOMINIO_LOJA || host === 'innersocial.com.br') && (caminho === '/acessochat' || caminho.startsWith('/acessochat/'))) return NextResponse.next();
    if (caminho === '/') {
      url.pathname = '/inner';
      return NextResponse.rewrite(url);
    }
    const destino = host === 'www.upfollow.com.br' ? 'upfollow.com.br' : host;
    return NextResponse.redirect(new URL('/' + url.search, `https://${destino}`), 308);
  }

  if (host === DOMINIO_PAINEL) {
    if (caminho.startsWith('/api/')) return NextResponse.next();
    const destino = caminho.startsWith('/acessochat') ? caminho : '/acessochat';
    return NextResponse.redirect(new URL(destino + url.search, `https://${DOMINIO_LOJA}`), 308);
  }

  return NextResponse.next();
}

// Não passa por aqui: arquivos do Next (/_next) e arquivos com extensão (ícones, manifesto, service worker)
export const config = {
  matcher: ['/((?!_next/|.*\\..*).*)'],
};
