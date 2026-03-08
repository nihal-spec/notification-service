require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });
const { connectMongoDB } = require('../../config/database');
const { connectRabbitMQ } = require('../../config/rabbitmq');
const { publishNotificationJob } = require('../services/queueService');
const Notification = require('../models/Notifiaction');

const POLL_INTERVAL_MS = 10000; // check every 10 seconds

// ─── Find and queue due notifications ────────────────────────────
const processDueNotifications = async () => {
  try {
    const now = new Date();

    // Find notifications that are:
    // 1. Still pending (not yet queued)
    // 2. Whose scheduled time has passed
    const dueNotifications = await Notification.find({
      status: 'pending',
      scheduleAt: { $lte: now },
    });

    if (dueNotifications.length === 0) {
      return; // nothing to do
    }

    console.log(`🕐 Found ${dueNotifications.length} due notification(s)`);

    for (const notification of dueNotifications) {
      try {
        // ── Atomic update ──
        // findOneAndUpdate with status:'pending' in the filter ensures
        // that if two scheduler instances run at the same time,
        // only ONE of them will successfully update this record
        const claimed = await Notification.findOneAndUpdate(
          { _id: notification._id, status: 'pending' }, // filter
          { status: 'queued' },                          // update
          { new: true }                                  // return updated doc
        );

        // If claimed is null, another instance already picked it up
        if (!claimed) {
          console.log(`⚠️  Notification ${notification._id} already claimed — skipping`);
          continue;
        }

        // Push to RabbitMQ
        await publishNotificationJob({
          notificationId: notification._id.toString(),
          userId: notification.userId,
          message: notification.message,
          title: notification.title,
          retryCount: 0,
        });

        console.log(`📤 Scheduled notification queued: ${notification._id}`);
      } catch (err) {
        console.error(`Failed to queue ${notification._id}:`, err.message);

        // Reset back to pending so it gets picked up next poll
        await Notification.findByIdAndUpdate(notification._id, {
          status: 'pending',
        });
      }
    }
  } catch (err) {
    console.error('Scheduler poll error:', err.message);
  }
};

// ─── Start the scheduler ──────────────────────────────────────────
const startScheduler = async () => {
  await connectMongoDB();
  await connectRabbitMQ();

  console.log(`\n⏰ Scheduler started — polling every ${POLL_INTERVAL_MS / 1000}s\n`);

  // Run once immediately on startup (don't wait 10s for first check)
  await processDueNotifications();

  // Then run every 10 seconds
  setInterval(processDueNotifications, POLL_INTERVAL_MS);
};

startScheduler().catch((err) => {
  console.error('Scheduler startup error:', err);
  process.exit(1);
});