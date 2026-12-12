import express from "express";
import { getProfile, updateProfile } from "../controllers/profileController.js";
import { authenticateToken } from "../middleware/authMiddleware.js";

const router = express.Router();

router.get("/:userId", authenticateToken, getProfile);
router.put("/:userId", authenticateToken, updateProfile);

export default router;
