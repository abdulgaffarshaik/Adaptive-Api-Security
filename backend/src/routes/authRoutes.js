import express from "express";
import {
  loginUser,
  firebaseLogin,
  changePassword,
  forgotPassword,
  resetPasswordWithOtp,
} from "../controllers/authController.js";
import { createUser } from "../controllers/userController.js";
import { authenticateToken } from "../middleware/authMiddleware.js";
import { registerUserStream } from "../realtime/eventStream.js";
import { massAssignmentGuard } from "../security/massAssignmentGuard.js";

const router = express.Router();

router.post("/register", massAssignmentGuard, createUser);
router.post("/login", loginUser);
router.post("/firebase", firebaseLogin);
router.post("/forgot-password", forgotPassword);
router.post("/reset-password", resetPasswordWithOtp);
router.post("/change-password", authenticateToken, changePassword);
router.get("/stream", authenticateToken, (req, res) => {
  registerUserStream(req, res, req.user.userId);
});

export default router;
