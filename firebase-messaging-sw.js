// Clique na notificação
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const targetUrl = new URL(
    event.notification.data?.url || './',
    self.location.origin
  ).href;

  event.waitUntil((async () => {
    const clientsList = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true
    });

    for (const client of clientsList) {
      if ('focus' in client) {
        await client.focus();

        if ('navigate' in client) {
          await client.navigate(targetUrl);
        }

        return;
      }
    }

    if (self.clients.openWindow) {
      return self.clients.openWindow(targetUrl);
    }
  })());
});

// Firebase
importScripts(
  'https://www.gstatic.com/firebasejs/11.6.1/firebase-app-compat.js'
);

importScripts(
  'https://www.gstatic.com/firebasejs/11.6.1/firebase-messaging-compat.js'
);

firebase.initializeApp({
  apiKey: "AIzaSyCUTA2_6sE_UIEEOvR7pHJRgAFaZOSTYyk",
  authDomain: "alo-motorista-app.firebaseapp.com",
  projectId: "alo-motorista-app",
  storageBucket: "alo-motorista-app.firebasestorage.app",
  messagingSenderId: "463380614232",
  appId: "1:463380614232:web:df5c3c4f48a843c9030e2d",
  measurementId: "G-D6ZX8LS3Q1"
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  if (payload.notification) return;

  const notificationTitle =
    payload.data?.title || 'MPS Buscas e Entregas';

  const notificationOptions = {
    body: payload.data?.body || 'Você recebeu um novo pedido!',
    icon: './icon.svg',
    data: {
      url: payload.data?.url || './'
    },
    tag: payload.data?.requestId || 'mps-nova-chamada',
    renotify: true
  };

  return self.registration.showNotification(
    notificationTitle,
    notificationOptions
  );
});
