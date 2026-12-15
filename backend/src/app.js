import express from "express";
import cors from "cors";
import userRoutes from "./routes/userRoutes.js";
import authRoutes from "./routes/authRoutes.js";
import profileRoutes from "./routes/profileRoutes.js";
import recordRoutes from "./routes/recordRoutes.js";
import problemRoutes from "./routes/problemRoutes.js";
import workspaceRoutes from "./routes/workspaceRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import integrationRoutes from "./routes/integrationRoutes.js";
import mailRoutes from "./routes/mailRoutes.js";
import { getSubmissionById } from "./controllers/workspaceController.js";
import { authenticateToken } from "./middleware/authMiddleware.js";
import { createTelemetryMiddleware } from "./logging/logger.js";
import { ipBlockAndRateLimitMiddleware } from "./mitigation/rateLimiter.js";
import { attackDetectionMiddleware } from "./security/attackDetector.js";
import { logSecurityEvent } from "./services/securityEventService.js";

const app = express();

app.use(cors({ origin: "http://localhost:5173" }));
app.use(express.json());
app.use(createTelemetryMiddleware(logSecurityEvent));
app.use(ipBlockAndRateLimitMiddleware);
app.use(attackDetectionMiddleware);

app.get("/api/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Adaptive API Security Monitor (SomeCode) is Running",
  });
});

app.use("/api/users", userRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/profiles", profileRoutes);
app.use("/api/records", recordRoutes);
app.use("/api/problems", problemRoutes);
app.use("/api/u", workspaceRoutes);
app.get("/api/submissions/:submissionId", authenticateToken, getSubmissionById);
app.use("/api/admin", adminRoutes);
app.use("/api/integrations", integrationRoutes);
app.use("/api/mail", mailRoutes);

app.get("/api/auth/me", authenticateToken, (req, res) => {
  res.status(200).json({
    success: true,
    message: "Authenticated user details fetched successfully.",
    user: req.user,
  });
});

export default app;
