import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { createServer } from "http";
import path from "path";
import authRoutes from "./routes/auth";
import adminRoutes from "./routes/admin";
import categoryRoutes from "./routes/categories";
import eventRoutes from "./routes/events";
import { initSocket } from "./lib/socket";

// Fail fast on missing configuration instead of failing on first login.
for (const key of ["DATABASE_URL", "JWT_SECRET"] as const) {
  if (!process.env[key]) {
    throw new Error(`Missing ${key}. Copy backend/.env.example to backend/.env and fill it in.`);
  }
}

const app = express();
const port = Number(process.env.PORT ?? 4000);
const clientUrl = process.env.CLIENT_URL ?? "http://localhost:5173";

app.disable("x-powered-by");
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(cors({ origin: clientUrl, credentials: true }));
app.use(express.json({ limit: "1mb" }));
app.use("/uploads", express.static(path.join(__dirname, "..", "uploads")));
app.use("/seed-assets", express.static(path.join(__dirname, "..", "seed-assets")));

app.get("/api/health", (_req, res) => res.json({ status: "ok" }));
app.use("/api/auth", authRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api/events", eventRoutes);

app.use("/api", (_req, res) => res.status(404).json({ error: "Route not found" }));

// Central error handler: validation/upload errors are 400, anything
// unexpected is a clean 500 (details stay in the server log).
app.use(
  (
    err: Error & { status?: number; code?: string },
    _req: express.Request,
    res: express.Response,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    _next: express.NextFunction
  ) => {
    console.error(err);
    const isUploadError = err.name === "MulterError";
    const status = err.status ?? (isUploadError ? 400 : 500);
    res.status(status).json({
      error:
        status >= 500
          ? "Something went wrong on the server. Please try again."
          : err.message || "Request could not be processed",
    });
  }
);

const httpServer = createServer(app);
initSocket(httpServer, clientUrl);

httpServer.listen(port, () => {
  console.log(`Event Portal API running on http://localhost:${port}`);
});
