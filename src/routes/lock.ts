import { Router } from "express";
import { LockManager } from "../lock";

const router = Router();

export function setupLockRoutes(lockManager: LockManager) {
    router.get("/status", async (req, res) => {
        const { isLocked, lock } = await lockManager.getStatus();
        res.json({
            isLocked,
            lockedBy: lock?.userName || null,
            lockedById: lock?.userId || null,
            remainingTime: lock ? Math.max(0, lock.expiresAt * 1000 - Date.now()) : 0,
        });
    });

    router.post("/acquire", async (req, res) => {
        const { userId, userName } = req.body;
        if (!userId || !userName) {
            return res.status(400).json({ success: false, error: "userId and userName required" });
        }
        const result = await lockManager.acquire(userId, userName);
        if (!result.success) {
            return res.status(409).json({ success: false, lockedBy: result.lockedBy });
        }
        res.json({ success: true });
    });

    router.post("/release", async (req, res) => {
        const { userId } = req.body;
        if (!userId) {
            return res.status(400).json({ success: false, error: "userId required" });
        }
        const success = await lockManager.release(userId);

        res.json({ success });
    });

    router.post("/extend", async (req, res) => {
        const { userId } = req.body;
        if (!userId) {
            return res.status(400).json({ success: false, error: "userId required" });
        }
        const success = await lockManager.extend(userId);
        res.json({ success });
    });

    return router;
}