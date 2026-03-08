const { getChannel, QUEUES } = require('../../config/rabbitmq');

/**
 * Push a notification job onto the queue.
 * The worker will pick this up and process it.
 */
const publishNotificationJob = async (job) => {
  const channel = getChannel();

  if (!channel) {
    throw new Error('RabbitMQ channel not available');
  }

  // Convert job object to a Buffer (RabbitMQ sends raw bytes)
  const payload = Buffer.from(JSON.stringify(job));

  channel.sendToQueue(QUEUES.NOTIFICATION, payload, {
    persistent: true, // message survives RabbitMQ restart
    contentType: 'application/json',
  });

  console.log(`Job published to queue: notificationId=${job.notificationId}`);
};

module.exports = { publishNotificationJob };