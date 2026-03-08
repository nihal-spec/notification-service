const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema(
  {
    userId: {
      type: String,
      required: true,
    },
    message: {
      type: String,
      required: true,
    },
    title: {
      type: String,
      default: 'New Notification',
    },
    scheduleAt: {
      type: Date,
      default: null,
    },
    status: {
      type: String,
      enum: ['pending', 'queued', 'processing', 'sent', 'failed', 'dead-lettered'],
      default: 'pending',
    },
    retryCount: {
      type: Number,
      default: 0,
    },
    processedAt: {
      type: Date,
      default: null,
    },
    error: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model('Notification', notificationSchema);
