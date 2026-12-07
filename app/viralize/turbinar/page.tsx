import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import Turbinar from './Turbinar';

const inter = Inter({ subsets: ['latin'], weight: ['400', '500', '600', '700', '800', '900'], display: 'swap' });

export const metadata: Metadata = {
  title: { absolute: 'Inner | Fazer pedido' },
  description: 'Escolha as visualizações para o seu Reels e pague por Pix.',
  icons: { icon: [{ url: '/inner-icone.png', type: 'image/png' }], apple: '/inner-icone.png' },
  robots: { index: false },
};

export default function Pagina() {
  return <div className={inter.className}><Turbinar /></div>;
}
