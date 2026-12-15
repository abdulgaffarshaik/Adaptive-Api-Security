import express from "express";
import { authenticateToken } from "../middleware/authMiddleware.js";
import { authorizeRole } from "../middleware/authorizeRole.js";
import {
  listProblems,
  getProblemById,
  createProblem,
} from "../controllers/problemController.js";

const router = express.Router();

router.use(authenticateToken);
router.get("/", listProblems);
router.get("/:problemId", getProblemById);
router.post("/", authorizeRole("ADMIN"), createProblem);

export default router;
