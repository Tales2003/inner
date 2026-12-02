import { redirect } from 'next/navigation';

// Quem abrir o endereço da Vercel sem caminho cai na loja
export default function Inicio() {
  redirect('/inner');
}
