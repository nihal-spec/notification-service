const webpush = require('web-push');

// ─── Initialize with VAPID keys ───────────────────────────────────
const initWebPush = () => {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_EMAIL } = process.env;

  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
    console.warn('⚠️  VAPID keys missing — Web Push disabled');
    return;
  }

  webpush.setVapidDetails(
    VAPID_EMAIL || 'mailto:admin@example.com',
    VAPID_PUBLIC_KEY,
    VAPID_PRIVATE_KEY
  );

  console.log('✅ Web Push initialized');
};

// ─── Send a push notification ─────────────────────────────────────
const sendPushNotification = async (subscription, payload) => {
  if (!subscription || !subscription.endpoint) {
    throw new Error('Invalid push subscription');
  }

  // This is what the browser's service worker receives
  const pushPayload = JSON.stringify({
    title: payload.title || 'New Notification',
    message: payload.message,
    timestamp: payload.timestamp || new Date().toISOString(),
    notificationId: payload.notificationId,
  });

  return webpush.sendNotification(subscription, pushPayload);
};

module.exports = { initWebPush, sendPushNotification };