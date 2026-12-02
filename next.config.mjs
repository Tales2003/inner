/** @type {import('next').NextConfig} */
const nextConfig = {
  // Os arquivos do Next saem com o prefixo /inner-static.
  // Assim o painel pode ser aberto por statuscontingencia.com/acessochat: o projeto da Status
  // repassa /acessochat e /inner-static para este projeto, sem misturar com os arquivos dele.
  assetPrefix: '/inner-static',
  async rewrites() {
    return {
      beforeFiles: [{ source: '/inner-static/_next/:path+', destination: '/_next/:path+' }],
    };
  },
  // O painel não aparece no Google
  async headers() {
    return [{ source: '/acessochat/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] }];
  },
};
export default nextConfig;
