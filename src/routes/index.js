const express = require('express');
const router = express.Router();
const {
  createNotification,
  streamNotifications,
  saveSubscription,
  getNotification,
} = require('../controllers/notificationController');
const { rateLimiter } = require('../middleware/rateLimiter'); 

// Add rateLimiter between the path and the controller
router.post('/notifications', rateLimiter, createNotification); 

router.get('/notifications/stream', streamNotifications);
router.get('/notifications/:id', getNotification);
router.post('/users/:userId/subscription', saveSubscription);

router.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

module.exports = router;