require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });
const { connectMongoDB } = require('../../config/database');
const { connectRabbitMQ, getChannel, QUEUES } = require('../../config/rabbitmq');
const Notification = require('../models/Notifiaction');
const User = require('../models/User');                            
const { initWebPush, sendPushNotification } = require('../services/webPushService'); 
const { sendEventToUser } = require('../services/sseService');         

const MAX_RETRIES = 3;

// ─── Process one notification job ────────────────────────────────
const processNotification = async (job) => {
  const { notificationId, userId, message, title } = job;

  console.log(`⚙️  Processing notification: ${notificationId}`);

  await Notification.findByIdAndUpdate(notificationId, {
    status: 'processing',
  });

  // Look up the user's push subscription
  const user = await User.findOne({ userId });

  if (!user || !user.pushSubscription || !user.pushSubscription.endpoint) {
    throw new Error(`No push subscription found for userId=${userId}`);
  }

  // Send the actual browser push notification
  await sendPushNotification(user.pushSubscription, {
    title,
    message,
    timestamp: new Date().toISOString(),
    notificationId,
  });

  // Update MongoDB
  await Notification.findByIdAndUpdate(notificationId, {
    status: 'sent',
    processedAt: new Date(),
    error: null,
  });

  // Fire SSE event to any connected browser tabs
  sendEventToUser(userId, 'notification:sent', {
    notificationId,
    title,
    message,
    timestamp: new Date().toISOString(),
  });

  console.log(`✅ Notification sent: ${notificationId}`);
};

// ─── Handle failure with retry logic ─────────────────────────────
const handleFailure = async (channel, msg, job, error) => {
  const retryCount = (job.retryCount || 0) + 1;

  console.error(`❌ Failed: ${job.notificationId} (attempt ${retryCount}/${MAX_RETRIES}) — ${error.message}`);

  // Update retry count and error in MongoDB
  await Notification.findByIdAndUpdate(job.notificationId, {
    retryCount,
    error: error.message,
    status: 'failed',
  });

  sendEventToUser(job.userId, 'notification:failed', {
    notificationId: job.notificationId,
    error: error.message,
    timestamp: new Date().toISOString(),
  });

  if (retryCount < MAX_RETRIES) {
    // ── Retry with exponential backoff ──
    // attempt 1 → wait 2s
    // attempt 2 → wait 4s
    // attempt 3 → wait 8s
    const delay = Math.pow(2, retryCount) * 1000;
    console.log(`🔁 Retrying in ${delay / 1000}s...`);

    setTimeout(() => {
      const updatedJob = { ...job, retryCount };
      channel.sendToQueue(
        QUEUES.NOTIFICATION,
        Buffer.from(JSON.stringify(updatedJob)),
        { persistent: true }
      );
    }, delay);

    // Ack the original message (we manually requeued it above)
    channel.ack(msg);
  } else {
    // ── Exhausted all retries → dead-letter queue ──
    console.log(`💀 Moving to dead-letter queue: ${job.notificationId}`);

    await Notification.findByIdAndUpdate(job.notificationId, {
      status: 'dead-lettered',
    });

    // Send to dead-letter queue for manual inspection
    channel.sendToQueue(
      QUEUES.DEAD_LETTER,
      Buffer.from(JSON.stringify({
        ...job,
        retryCount,
        deadLetterReason: error.message,
        deadLetteredAt: new Date().toISOString(),
      })),
      { persistent: true }
    );

    // Ack original so it's removed from main queue
    channel.ack(msg);
  }
};

// ─── Start consuming ──────────────────────────────────────────────
const startWorker = async () => {
  await connectMongoDB();
  await connectRabbitMQ();
  initWebPush();

  const channel = getChannel();

  console.log(`\n👷 Worker started — listening on ${QUEUES.NOTIFICATION}\n`);

  channel.consume(QUEUES.NOTIFICATION, async (msg) => {
    if (!msg) return;

    let job;

    // Parse the message
    try {
      job = JSON.parse(msg.content.toString());
    } catch (err) {
      console.error('Failed to parse job — discarding:', err.message);
      channel.nack(msg, false, false); // discard malformed message
      return;
    }

    // Process it
    try {
      await processNotification(job);
      channel.ack(msg); // tell RabbitMQ "done, remove from queue"
    } catch (err) {
      await handleFailure(channel, msg, job, err);
    }
  });
};

startWorker().catch((err) => {
  console.error('Worker startup error:', err);
  process.exit(1);
});