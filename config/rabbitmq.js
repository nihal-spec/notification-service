const amqp = require('amqplib');

let channel = null;
let connection = null;

const QUEUES = {
  NOTIFICATION: 'notification_queue',
  DEAD_LETTER: 'dead_letter_queue',
};

const connectRabbitMQ = async () => {
  try {
    connection = await amqp.connect(process.env.RABBITMQ_URL);
    channel = await connection.createChannel();

    await channel.assertQueue(QUEUES.DEAD_LETTER, { durable: true });
    await channel.assertQueue(QUEUES.NOTIFICATION, {
      durable: true,
      arguments: {
        'x-dead-letter-exchange': '',
        'x-dead-letter-routing-key': QUEUES.DEAD_LETTER,
      },
    });

    channel.prefetch(1);
    console.log('✅ RabbitMQ connected');

    // ── Handle unexpected disconnects ──
    connection.on('error', (err) => {
      console.error('❌ RabbitMQ connection error:', err.message);
      channel = null;
      setTimeout(connectRabbitMQ, 5000); // retry after 5s
    });

    connection.on('close', () => {
      console.warn('⚠️  RabbitMQ connection closed — reconnecting...');
      channel = null;
      setTimeout(connectRabbitMQ, 5000);
    });

  } catch (err) {
    console.error('❌ RabbitMQ failed to connect:', err.message);
    channel = null;
    setTimeout(connectRabbitMQ, 5000); // retry after 5s
  }
};

const getChannel = () => channel;

module.exports = { connectRabbitMQ, getChannel, QUEUES };