const adminClients = new Set();
const userClients = new Map(); // userId -> Set<res>

const writeSse = (res, eventName, payload) => {
  try {
    res.write(`event: ${eventName}\n`);
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  } catch {
    // Ignore closed socket writes; cleanup runs on 'close'
  }
};

export const registerAdminStream = (req, res) => {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
  res.write(": connected\n\n");

  adminClients.add(res);
  const heartbeat = setInterval(() => {
    try {
      res.write(": ping\n\n");
    } catch {
      clearInterval(heartbeat);
    }
  }, 20000);

  req.on("close", () => {
    clearInterval(heartbeat);
    adminClients.delete(res);
  });
};

export const registerUserStream = (req, res, userId) => {
  const key = Number(userId);
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
  res.write(": connected\n\n");

  if (!userClients.has(key)) {
    userClients.set(key, new Set());
  }
  userClients.get(key).add(res);

  const heartbeat = setInterval(() => {
    try {
      res.write(": ping\n\n");
    } catch {
      clearInterval(heartbeat);
    }
  }, 20000);

  req.on("close", () => {
    clearInterval(heartbeat);
    const set = userClients.get(key);
    if (set) {
      set.delete(res);
      if (set.size === 0) userClients.delete(key);
    }
  });
};

export const broadcastToAdmins = (eventName, payload) => {
  for (const res of adminClients) {
    writeSse(res, eventName, payload);
  }
};

export const notifyUserSessionTerminated = (userId, message) => {
  const set = userClients.get(Number(userId));
  if (!set) return;
  for (const res of set) {
    writeSse(res, "session_terminated", {
      code: "SESSION_TERMINATED",
      message,
      timestamp: new Date().toISOString(),
    });
  }
};

export const notifyUserSecurityWarning = (userId, payload) => {
  const set = userClients.get(Number(userId));
  if (!set) return;
  for (const res of set) {
    writeSse(res, "security_warning", {
      ...payload,
      timestamp: new Date().toISOString(),
    });
  }
};

export const notifyUserNewMail = (userId, mail) => {
  const set = userClients.get(Number(userId));
  if (!set) return;
  for (const res of set) {
    writeSse(res, "new_mail", mail);
  }
};
