import express from "express";

import {
  dashboardStatsController,
  recentOrdersController,
  pendingPaymentsController,
} from "../Controllers/dashboard.controller.js";

import { authenticate, authorize } from "../Middleware/auth.middleware.js";

const router = express.Router();

router.use(authenticate, authorize("admin"));

router.get("/stats", dashboardStatsController);
router.get("/recent", recentOrdersController);
router.get("/pending-payments", pendingPaymentsController);

export default router;
