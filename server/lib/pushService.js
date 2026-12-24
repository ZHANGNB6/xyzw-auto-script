export class PushService {
  constructor(wss, { verifyToken, ownsAccount, userExists = null }) {
    this.wss = wss;
    this.clients = new Map();
    this.ownsAccount = ownsAccount;
    this.userExists = userExists;

    wss.on('connection', (ws) => {
      const authTimeout = setTimeout(() => ws.close(1008, "Authentication required"), 5000);
      const cleanup = () => {
        clearTimeout(authTimeout);
        this.clients.delete(ws);
      };
      ws.once("message", (data) => {
        try {
          const { token } = JSON.parse(String(data));
          const auth = verifyToken(token);
          if (!auth?.userId || (this.userExists && !this.userExists(auth.userId))) {
            return ws.close(1008, "Authentication required");
          }
          clearTimeout(authTimeout);
          this.clients.set(ws, auth);
        } catch {
          ws.close(1008, "Authentication required");
        }
      });
      ws.on("close", cleanup);
      ws.on("error", cleanup);
    });
  }

  broadcast(type, data, targetUserId = null) {
    const msg = JSON.stringify({ type, data, ts: Date.now() });
    for (const [ws, auth] of this.clients) {
      if (auth.exp <= Date.now() || (this.userExists && !this.userExists(auth.userId))) {
        ws.close(1008, "Session expired");
      } else if (ws.readyState !== 1) {
        continue;
      } else if (targetUserId !== null && targetUserId !== undefined) {
        if (targetUserId && auth.userId === targetUserId) ws.send(msg);
      } else if (this.ownsAccount(data?.tokenId, auth.userId)) {
        ws.send(msg);
      }
    }
  }

  log(tokenId, level, message, extra, targetUserId = null) {
    this.broadcast('log', { tokenId, level, message, extra }, targetUserId);
  }

  connectionStatus(tokenId, status, detail) {
    this.broadcast('connection', { tokenId, status, detail });
  }

  gameData(tokenId, field, value) {
    this.broadcast('gameData', { tokenId, field, value });
  }

  taskProgress(tokenId, taskName, progress, total, message, targetUserId = null) {
    this.broadcast('taskProgress', { tokenId, taskName, progress, total, message }, targetUserId);
  }

  taskComplete(tokenId, taskName, result, targetUserId = null) {
    this.broadcast('taskComplete', { tokenId, taskName, result }, targetUserId);
  }
}
