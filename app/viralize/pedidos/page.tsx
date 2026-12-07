import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import Pedidos from './Pedidos';

const inter = Inter({ subsets: ['latin'], weight: ['400', '500', '600', '700', '800', '900'], display: 'swap' });

export const metadata: Metadata = {
  title: { absolute: 'Inner | Meus pedidos' },
  description: 'Acompanhe o seu pedido da Inner.',
  icons: { icon: [{ url: '/inner-icone.png', type: 'image/png' }], apple: '/inner-icone.png' },
  robots: { index: false },
};

export default function Pagina() {
  return <div className={inter.className}><Pedidos /></div>;
}
