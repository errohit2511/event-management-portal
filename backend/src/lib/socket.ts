import { Server } from "socket.io";
import jwt from "jsonwebtoken";
import type { Server as HttpServer } from "http";

let io: Server | null = null;

export interface TokenPayload {
  userId: string;
  username: string;
  role: string;
  isAdmin: boolean;
  sessionId: string;
}

export function initSocket(httpServer: HttpServer, clientUrl: string) {
  io = new Server(httpServer, {
    cors: { origin: clientUrl, credentials: true },
  });

  // Every connected browser joins a private room for its user.
  // On a new login we emit "force-logout" to that room so the older
  // browser (e.g. Safari) is told in real time that the account was
  // opened somewhere else (e.g. Chrome) and logs itself out.
  io.use((socket, next) => {
    const token = socket.handshake.auth?.token as string | undefined;
    if (!token) return next(new Error("Authentication required"));
    try {
      const payload = jwt.verify(
        token,
        process.env.JWT_SECRET as string
      ) as TokenPayload;
      socket.data.userId = payload.userId;
      socket.data.sessionId = payload.sessionId;
      next();
    } catch {
      next(new Error("Invalid token"));
    }
  });

  io.on("connection", (socket) => {
    socket.join(`user:${socket.data.userId}`);
  });

  return io;
}

export function emitForceLogout(userId: string, newSessionId: string) {
  io?.to(`user:${userId}`).emit("force-logout", {
    message:
      "You have logged in from another browser, so you are logged out from here.",
    newSessionId,
  });
}
