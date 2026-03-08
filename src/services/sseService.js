// Map of userId -> Set of response objects
// e.g. { "user_001": Set([res1, res2]) }
// One user can have multiple browser tabs open — we track all of them
const clients = new Map();

// ─── Add a new connected client ───────────────────────────────────
const addClient = (userId, res) => {
  if (!clients.has(userId)) {
    clients.set(userId, new Set());
  }
  clients.get(userId).add(res);
  console.log(`👤 SSE client connected: userId=${userId}`);
};

// ─── Remove a client when they disconnect ─────────────────────────
const removeClient = (userId, res) => {
  const userClients = clients.get(userId);
  if (userClients) {
    userClients.delete(res);
    if (userClients.size === 0) {
      clients.delete(userId); // clean up empty set
    }
  }
  console.log(`👤 SSE client disconnected: userId=${userId}`);
};

// ─── Send an event to all connections for a user ──────────────────
const sendEventToUser = (userId, eventType, data) => {
  const userClients = clients.get(userId);
  if (!userClients || userClients.size === 0) return;

  // SSE format requires this exact structure:
  // event: <eventType>\n
  // data: <json>\n\n
  const payload = `event: ${eventType}\ndata: ${JSON.stringify(data)}\n\n`;

  for (const res of userClients) {
    try {
      res.write(payload);
    } catch (err) {
      console.error(`Failed to write SSE to ${userId}:`, err.message);
      removeClient(userId, res);
    }
  }
};

module.exports = { addClient, removeClient, sendEventToUser };