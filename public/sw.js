// Kyemp3 push service worker.
// Handles incoming Web Push (VAPID) messages and notification clicks.
// Served from /sw.js via the Vite `public/` folder.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch (e) {
    // Payload wasn't JSON — fall through to defaults.
  }
  const title = data.title || 'Kyemp3'
  const options = {
    body: data.body || '',
    icon: data.icon || '/kyempe-icon-512.png',
    badge: data.badge || '/kyempe-icon-512.png',
    data: { url: data.url || '/' },
  }
  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = (event.notification.data && event.notification.data.url) || '/'
  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const client of clients) {
        if (client.origin === self.location.origin && 'navigate' in client) {
          await client.navigate(url)
          await client.focus()
          return
        }
      }
      await self.clients.openWindow(url)
    })()
  )
})
