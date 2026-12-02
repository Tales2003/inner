# Inner: loja e painel de atendimento

* Loja: `loja.innersocial.com.br` (também `upfollow.com.br`). Arquivo: `app/inner/page.tsx`
* Painel: `painel.innersocial.com.br/acessochat`. Arquivo: `app/acessochat/page.tsx`

Os dados ficam no Supabase (funções `painel`, `loja`, `central` e outras). Não precisa de variável de ambiente.

## Publicar

1. Crie um repositório novo no GitHub (por exemplo `inner`) e envie todos os arquivos desta pasta.
2. Na Vercel: Add New, Project, escolha o repositório e clique em Deploy.
3. Em Settings, Domains, adicione `loja.innersocial.com.br`, `innersocial.com.br`, `www.innersocial.com.br`, `upfollow.com.br`, `www.upfollow.com.br` e `painel.innersocial.com.br`.
   A Vercel vai pedir para remover os domínios do projeto antigo (status-contingencia). Pode confirmar.
4. No DNS do innersocial.com.br, crie o CNAME `painel` apontando para `cname.vercel-dns.com`.

## Atualizar depois

Painel: troque `app/acessochat/page.tsx`. Loja: troque `app/inner/page.tsx`.
