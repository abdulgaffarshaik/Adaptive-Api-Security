import express from "express";
import { authenticateToken } from "../middleware/authMiddleware.js";
import { massAssignmentGuard } from "../security/massAssignmentGuard.js";
import {
  getUserWorkspaceProfile,
  updateUserWorkspaceProfile,
  listUserSubmissions,
  createUserSubmission,
} from "../controllers/workspaceController.js";

const router = express.Router();

router.use(authenticateToken);
router.get("/:username/profile", getUserWorkspaceProfile);
router.put("/:username/profile", massAssignmentGuard, updateUserWorkspaceProfile);
router.get("/:username/submissions", listUserSubmissions);
router.post("/:username/submissions", createUserSubmission);

export default router;
