/* Rest alerts: shows the "Rest's up" notification the push server sends.
 * Loaded into the generated service worker (vite.config.ts → workbox.importScripts).
 * Always shows a notification, even with the app open: iOS stops delivering
 * pushes to apps that receive one without showing anything. */
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    // Not JSON: fall back to the plain alert below.
  }
  const title = typeof data.title === 'string' && data.title ? data.title : "Rest's up";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === 'string' ? data.body : '',
      tag: typeof data.tag === 'string' ? data.tag : 'rest',
      renotify: true,
      icon: 'pwa-192x192.png',
      badge: 'pwa-64x64.png',
    }),
  );
});

/* Tapping the alert brings the app to the front, or opens it. */
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => 'focus' in w);
      return open ? open.focus() : self.clients.openWindow(self.registration.scope);
    }),
  );
});
