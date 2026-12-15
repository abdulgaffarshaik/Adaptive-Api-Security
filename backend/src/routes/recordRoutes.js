import express from "express";
import { authenticateToken } from "../middleware/authMiddleware.js";
import {
  listRecords,
  getRecordById,
  createRecord,
  deleteRecord,
} from "../controllers/recordController.js";

const router = express.Router();

router.use(authenticateToken);
router.get("/", listRecords);
router.post("/", createRecord);
router.get("/:recordId", getRecordById);
router.delete("/:recordId", deleteRecord);

export default router;
