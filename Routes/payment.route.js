import express from "express";

import {
  getPaymentsController,
  updatePaymentStatusController,
} from "../Controllers/payment.controller.js";

import { authenticate, authorize } from "../Middleware/auth.middleware.js";

const router = express.Router();

router.use(authenticate);
router.get("/", getPaymentsController);
router.patch("/:id/status", authorize("admin"), updatePaymentStatusController);

export default router;
