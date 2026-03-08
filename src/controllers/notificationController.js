const Notification = require('../models/Notifiaction');
const User = require('../models/User');
const { publishNotificationJob } = require('../services/queueService');
const { addClient, removeClient, sendEventToUser } = require('../services/sseService'); 

// ─── POST /notifications ─────────────────────────────────────────
const createNotification = async (req, res) => {
  try {
    const { userId, message, title, scheduleAt } = req.body;

    // Validate required fields
    if (!userId || !message) {
      return res.status(400).json({
        error: 'userId and message are required',
      });
    }

    // Check if this is a scheduled notification
    const isScheduled = !!scheduleAt;
    let scheduledTime = null;

    if (isScheduled) {
      scheduledTime = new Date(scheduleAt);

      // Make sure it's a valid date
      if (isNaN(scheduledTime.getTime())) {
        return res.status(400).json({ error: 'Invalid scheduleAt date' });
      }

      // Make sure it's in the future
      if (scheduledTime <= new Date()) {
        return res.status(400).json({ error: 'scheduleAt must be a future date' });
      }
    }

    // Save to MongoDB
    const notification = await Notification.create({
      userId,
      message,
      title: title || 'New Notification',
      scheduleAt: scheduledTime,
      // Scheduled = stays 'pending' until scheduler picks it up
      // Immediate = mark as 'queued' right away
      status: isScheduled ? 'pending' : 'queued',
    });

    
    if (!isScheduled) {
      await publishNotificationJob({
        notificationId: notification._id.toString(),
        userId,
        message,
        title: notification.title,
        retryCount: 0,
      });

      sendEventToUser(userId, 'notification:queued', {
        notificationId: notification._id,
        message,
        title: notification.title,
        timestamp: new Date().toISOString(),
      });
      console.log(`📤 Would queue notification: ${notification._id}`);
    }

    return res.status(201).json({
      success: true,
      notificationId: notification._id,
      status: notification.status,
      scheduledAt: scheduledTime || null,
      message: isScheduled
        ? `Notification scheduled for ${scheduledTime.toISOString()}`
        : 'Notification queued for immediate delivery',
    });
  } catch (err) {
    console.error('createNotification error:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
};

// ─── GET /notifications/stream ───────────────────────────────────
const streamNotifications = (req, res) => {
  const { userId } = req.query;

  if (!userId) {
    return res.status(400).json({ error: 'userId query param is required' });
  }

  // These headers turn a normal HTTP connection into an SSE stream
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders(); // send headers immediately — opens the stream

  // Send a connected confirmation event
  res.write(`event: connected\ndata: ${JSON.stringify({ userId, timestamp: new Date().toISOString() })}\n\n`);

  // Keep connection alive with a ping every 30 seconds
  // Without this, some browsers/proxies close idle connections
  const pingInterval = setInterval(() => {
    res.write(': ping\n\n');
  }, 30000);

  // Register this client
  addClient(userId, res);

  // Clean up when client closes the tab/connection
  req.on('close', () => {
    clearInterval(pingInterval);
    removeClient(userId, res);
  });
};
// ─── GET /notifications/:id ──────────────────────────────────────
const getNotification = async (req, res) => {
  try {
    const notification = await Notification.findById(req.params.id);

    if (!notification) {
      return res.status(404).json({ error: 'Notification not found' });
    }

    return res.json(notification);
  } catch (err) {
    console.error('getNotification error:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
};

// ─── POST /users/:userId/subscription ───────────────────────────
const saveSubscription = async (req, res) => {
  try {
    const { userId } = req.params;
    const { subscription } = req.body;

    if (!subscription || !subscription.endpoint) {
      return res.status(400).json({ error: 'Valid push subscription required' });
    }

    // upsert: update if exists, create if not
    await User.findOneAndUpdate(
      { userId },
      { userId, pushSubscription: subscription },
      { upsert: true, new: true }
    );

    return res.json({ success: true, message: 'Subscription saved' });
  } catch (err) {
    console.error('saveSubscription error:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
};

module.exports = {
  createNotification,
  streamNotifications,
  saveSubscription,
  getNotification,
};