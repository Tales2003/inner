/** @type {import('next').NextConfig} */
const nextConfig = {
  // O painel não aparece no Google
  async headers() {
    return [{ source: '/acessochat/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] }];
  },
};
export default nextConfig;
