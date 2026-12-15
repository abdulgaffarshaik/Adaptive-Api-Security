import express from "express";
import { createUser, getUsers } from "../controllers/userController.js";
import { authenticateToken } from "../middleware/authMiddleware.js";
import { authorizeRole } from "../middleware/authorizeRole.js";
import { massAssignmentGuard } from "../security/massAssignmentGuard.js";

const router = express.Router();

router.get("/", authenticateToken, authorizeRole("ADMIN"), getUsers);
router.post("/", massAssignmentGuard, createUser);

export default router;
