require('dotenv').config();
process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err.message);
});

process.on('unhandledRejection', (err) => {
  console.error('Unhandled Rejection:', err.message);
});
const express = require('express');
const cors = require('cors');
const { connectMongoDB } = require('../config/database');
const { connectRabbitMQ } = require('../config/rabbitmq');
const { getRedisClient } = require('../config/redis');
const routes = require('./routes');
const { initWebPush } = require('./services/webPushService'); 

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json()); // lets us read req.body as JSON

// All routes prefixed with /api
app.use('/api', routes);

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

const start = async () => {
  await connectMongoDB();
  await connectRabbitMQ();
  getRedisClient();
  initWebPush();

  app.listen(PORT, () => {
    console.log(`\n Server running on http://localhost:${PORT}`);
    console.log(`   POST  /api/notifications`);
    console.log(`   GET   /api/notifications/:id`);
    console.log(`   GET   /api/notifications/stream`);
    console.log(`   POST  /api/users/:userId/subscription`);
    console.log(`   GET   /api/health\n`);
  });
};

start();