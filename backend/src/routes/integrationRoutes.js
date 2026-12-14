import express from "express";
import { handleSplunkAlertWebhook } from "../integrations/splunkWebhookController.js";

const router = express.Router();

router.post("/splunk-alert", handleSplunkAlertWebhook);

export default router;
