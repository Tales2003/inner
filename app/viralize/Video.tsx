'use client';
import { useEffect, useRef, useState } from 'react';

// Player vertical (9:16): toca ao tocar na tela, botão de som e barra de progresso embaixo
export default function Video({ src, poster, cor }: { src: string; poster?: string; cor: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [tocando, setTocando] = useState(false);
  const [mudo, setMudo] = useState(false);
  const [prog, setProg] = useState(0);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    const t = () => setProg(v.duration ? (v.currentTime / v.duration) * 100 : 0);
    const fim = () => setTocando(false);
    v.addEventListener('timeupdate', t);
    v.addEventListener('ended', fim);
    return () => { v.removeEventListener('timeupdate', t); v.removeEventListener('ended', fim); };
  }, []);
  function alternar() {
    const v = ref.current;
    if (!v) return;
    if (v.paused) { v.play().catch(() => {}); setTocando(true); } else { v.pause(); setTocando(false); }
  }
  return (
    <div style={{ position: 'relative', overflow: 'hidden', borderRadius: '1.35rem', border: '1px solid rgba(255,255,255,.12)', background: '#101010', boxShadow: '0 24px 80px rgba(0,0,0,.58)' }}>
      <div style={{ pointerEvents: 'none', position: 'absolute', inset: '0 0 auto 0', height: 96, zIndex: 2, background: 'linear-gradient(to bottom, rgba(0,0,0,.65), rgba(0,0,0,.2), transparent)' }} />
      <div style={{ pointerEvents: 'none', position: 'absolute', inset: 'auto 0 0 0', height: 96, zIndex: 2, background: 'linear-gradient(to top, rgba(0,0,0,.7), rgba(0,0,0,.18), transparent)' }} />
      <video ref={ref} src={src} poster={poster} playsInline preload="metadata" muted={mudo} controlsList="nodownload noplaybackrate nofullscreen" disablePictureInPicture
        style={{ display: 'block', width: '100%', aspectRatio: '9 / 16', objectFit: 'cover' }} />
      <button type="button" onClick={alternar} aria-label={tocando ? 'Pausar vídeo' : 'Assistir vídeo'}
        style={{ position: 'absolute', inset: 0, zIndex: 3, display: 'flex', alignItems: 'center', justifyContent: 'center', background: tocando ? 'transparent' : 'rgba(0,0,0,.1)', border: 0, cursor: 'pointer', padding: 0 }}>
        {!tocando && (
          <span style={{ display: 'flex', height: 88, minWidth: 88, alignItems: 'center', justifyContent: 'center', borderRadius: 999, border: '1px solid rgba(255,255,255,.2)', background: 'rgba(0,0,0,.68)', boxShadow: '0 18px 48px rgba(0,0,0,.55)', backdropFilter: 'blur(4px)' }}>
            <svg width="30" height="30" viewBox="0 0 24 24" fill="#fff" aria-hidden><path d="M8 5v14l11-7z" /></svg>
          </span>
        )}
      </button>
      <button type="button" onClick={() => setMudo((m) => !m)} aria-label={mudo ? 'Ativar som' : 'Silenciar vídeo'}
        style={{ position: 'absolute', right: 16, bottom: 20, zIndex: 4, display: 'flex', height: 40, minWidth: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 999, border: '1px solid rgba(255,255,255,.12)', background: 'rgba(0,0,0,.52)', backdropFilter: 'blur(4px)', cursor: 'pointer' }}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M11 5 6 9H2v6h4l5 4V5z" />
          {mudo ? <path d="m23 9-6 6M17 9l6 6" /> : <path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14" />}
        </svg>
      </button>
      <div style={{ position: 'absolute', inset: 'auto 0 0 0', zIndex: 4, height: 8, background: 'rgba(255,255,255,.1)' }}>
        <div style={{ height: '100%', width: `${prog}%`, background: cor, transition: 'width .3s' }} />
      </div>
    </div>
  );
}
