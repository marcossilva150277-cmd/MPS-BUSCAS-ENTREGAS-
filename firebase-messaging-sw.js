/* MPS Buscas & Entregas — Firebase Cloud Messaging */
importScripts('https://www.gstatic.com/firebasejs/11.6.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/11.6.1/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: 'AIzaSyCUTA2_6sE_UIEEOvR7pHJRgAFaZOSTYyk',
  authDomain: 'alo-motorista-app.firebaseapp.com',
  projectId: 'alo-motorista-app',
  storageBucket: 'alo-motorista-app.firebasestorage.app',
  messagingSenderId: '463380614232',
  appId: '1:463380614232:web:df5c3c4f48a843c9030e2d',
  measurementId: 'G-D6ZX8LS3Q1'
});

const messaging = firebase.messaging();
const MPS_HOME = 'https://marcossilva150277-cmd.github.io/MPS-BUSCAS-ENTREGAS-/';

messaging.onBackgroundMessage(function(payload) {
  const data = payload && payload.data ? payload.data : {};
  const title = data.title || 'Novo pedido MPS';
  const body = data.body || 'Você recebeu um novo pedido.';

  return self.registration.showNotification(title, {
    body: body,
    icon: MPS_HOME + 'icon.svg',
    badge: MPS_HOME + 'icon.svg',
    tag: data.tag || ('mps-pedido-' + (data.code || Date.now())),
    renotify: true,
    requireInteraction: true,
    vibrate: [250, 120, 250, 120, 400],
    data: { url: MPS_HOME }
  });
});

self.addEventListener('notificationclick', function(event) {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || MPS_HOME;

  event.waitUntil((async function() {
    const clientsList = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true
    });

    for (const client of clientsList) {
      if ('focus' in client) {
        await client.focus();
        if ('navigate' in client) await client.navigate(target);
        return;
      }
    }

    if (self.clients.openWindow) await self.clients.openWindow(target);
  })());
});
