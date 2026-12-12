import express from "express";
import { authenticateToken } from "../middleware/authMiddleware.js";
import { getMyInbox, markMailAsRead } from "../controllers/mailController.js";

const router = express.Router();

router.use(authenticateToken);
router.get("/inbox", getMyInbox);
router.patch("/:mailId/read", markMailAsRead);

export default router;
