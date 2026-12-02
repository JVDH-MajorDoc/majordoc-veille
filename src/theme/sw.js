self.addEventListener('push', (event) => {
  let message;
  try { message = event.data?.json(); } catch { return; }
  if (!message?.titre || !message.url) return;
  event.waitUntil(self.registration.showNotification(message.titre, {
    body: message.texte, tag: message.tag, data: { url: message.url },
    icon: new URL('assets/apple-touch-icon.png', self.registration.scope).href,
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || './', self.registration.scope);
  if (!url.href.startsWith(self.registration.scope)) return;
  event.waitUntil((async () => {
    const fenetres = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const fenetre = fenetres.find((client) => client.url.startsWith(self.registration.scope));
    if (fenetre) {
      const destination = await fenetre.navigate(url.href).catch(() => null);
      if (destination) return destination.focus();
    }
    return self.clients.openWindow(url.href);
  })());
});
