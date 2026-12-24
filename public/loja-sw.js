// App da loja Inner (innersocial.com.br). Não guarda páginas em cache: sempre abre a versão mais nova do site.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
