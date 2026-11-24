import { Router } from "express";
import { authenticateToken } from "../middleware/auth.ts";
import { listPublicRooms } from "../../sockets/services/room.service.ts";

const router = Router();

router.get("/public", authenticateToken, (_req, res) => {
  res.set("Cache-Control", "private, no-store").json({ rooms: listPublicRooms() });
});

export default router;
