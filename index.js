import "dotenv/config";

import cors from "cors";
import app from "./app.js";
import { startRubikaWorker } from "./Workers/rubika.worker.js";

const PORT = Number(process.env.PORT) || 3000;

app.use(
  cors({
    origin: process.env.FRONTEND_URL,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  }),
);

const server = app.listen(PORT, () => {
  console.log(`Server Running on PORT : ${PORT}`);

  // The API remains available when Rubika credentials are not configured.
  // When configured, the polling bot and transactional outbox run in-process.
  void startRubikaWorker().catch((error) => {
    console.error("RUBIKA WORKER START ERROR:", error.message);
  });
});

const shutdown = (signal) => {
  console.log(`${signal} received; shutting down HTTP server.`);
  server.close(() => {
    process.exit(0);
  });
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
