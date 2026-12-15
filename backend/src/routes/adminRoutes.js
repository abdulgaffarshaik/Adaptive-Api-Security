import express from "express";
import { authenticateToken } from "../middleware/authMiddleware.js";
import { authorizeRole } from "../middleware/authorizeRole.js";
import { registerAdminStream } from "../realtime/eventStream.js";
import {
  getSecurityOverview,
  listManagedUsers,
  incidentResetUserPassword,
  unlockUserAccount,
  suspendUserAccount,
  unblockIpAddress,
  sendTestAlertEmail,
} from "../controllers/adminController.js";

const router = express.Router();

router.use(authenticateToken, authorizeRole("ADMIN"));

router.get("/stream", registerAdminStream);
router.get("/overview", getSecurityOverview);
router.get("/users", listManagedUsers);
router.post("/users/:userId/incident-reset", incidentResetUserPassword);
router.post("/users/:userId/unlock", unlockUserAccount);
router.post("/users/:userId/suspend", suspendUserAccount);
router.delete("/blocked-ips/:ip", unblockIpAddress);
router.post("/test-email", sendTestAlertEmail);

router.get("/test", (req, res) => {
  res.status(200).json({ success: true, message: "Admin access granted." });
});

export default router;
