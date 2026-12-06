import { Router } from "express";
import { getLeaderboard, getMyStats, getPublicPlayerProfile, getUserStats } from "../controllers/stats.controller.ts";
import { authenticateToken } from "../middleware/auth.ts";

const router = Router();

router.get("/leaderboard", getLeaderboard);
router.get("/me", authenticateToken, getMyStats);
router.get("/user/:id/profile", getPublicPlayerProfile);
router.get("/user/:id", getUserStats);

export default router;
