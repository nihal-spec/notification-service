const { getRedisClient } = require('../../config/redis');

const MAX_REQUESTS = parseInt(process.env.RATE_LIMIT_MAX) || 5;
const WINDOW_SECONDS = parseInt(process.env.RATE_LIMIT_WINDOW) || 60;

const rateLimiter = async (req, res, next) => {
  const { userId } = req.body;

  // userId validation happens here too since we need it for the key
  if (!userId) {
    return res.status(400).json({ error: 'userId is required' });
  }

  const redis = getRedisClient();
  const key = `rate_limit:${userId}`; // e.g. "rate_limit:user_001"

  try {
    // INCR atomically increments the counter and returns the new value
    // If the key doesn't exist yet, Redis creates it starting at 0 then increments to 1
    const current = await redis.incr(key);

    if (current === 1) {
      // First request in this window — start the 60 second countdown
      await redis.expire(key, WINDOW_SECONDS);
    }

    // Get remaining TTL so we can tell the user when their limit resets
    const ttl = await redis.ttl(key);

    // Set informational headers (same pattern as GitHub API, etc.)
    res.setHeader('X-RateLimit-Limit', MAX_REQUESTS);
    res.setHeader('X-RateLimit-Remaining', Math.max(0, MAX_REQUESTS - current));
    res.setHeader('X-RateLimit-Reset', ttl);

    if (current > MAX_REQUESTS) {
      return res.status(429).json({
        error: 'Too Many Requests',
        message: `Max ${MAX_REQUESTS} notifications per minute allowed.`,
        retryAfter: ttl, // seconds until their limit resets
      });
    }

    next(); // under the limit — continue to the controller
  } catch (err) {
    console.error('Rate limiter error:', err.message);
    // If Redis is down, fail open (allow the request through)
    // Better to over-serve than to block all users
    next();
  }
};

module.exports = { rateLimiter };