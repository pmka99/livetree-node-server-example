import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import http from "http";
import { connectDB } from "./db";
import { LockManager } from "./lock";
import { broadcastLockStatus, setupWebSocketServer } from "./websocket/simpleServer";
import { setupLockRoutes } from "./routes/lock";

import categoryRootRoutes from "./routes/cruds/categoryRoot";
import categoryRoutes from "./routes/cruds/category";
import categoryIdRoutes from "./routes/cruds/categoryId";
import categoryChildrenRoutes from "./routes/cruds/categoryChildren";
import categoryMoveRoutes from "./routes/cruds/categoryMove";
import categoryNodeAndChildrenRoutes from "./routes/cruds/categoryNodeAndChildren";
import generateRoutes from "./routes/generate";

dotenv.config();

const app = express();
const server = http.createServer(app);
const PORT = process.env.PORT || 3001;

// ============================================
// Middleware
// ============================================
app.use(cors());
app.use(express.json());

// Request logging (optional)
if (process.env.NODE_ENV === "development") {
    app.use((req, res, next) => {
        console.log(`${req.method} ${req.path}`);
        next();
    });
}

// ============================================
// Database connection
// ============================================
connectDB();

// ============================================
// Lock Manager (single source of truth)
// ============================================
export const lockManager = new LockManager();

// ============================================
// WebSocket Server
// ============================================
setupWebSocketServer(server, lockManager);

lockManager.setOnLockChange(() => {
    try {
        broadcastLockStatus();
    } catch (err) {
        console.error('❌ Lock change callback error:', err);
    }
});

// ============================================
// HTTP Routes (order matters: static routes first!)
// ============================================

// Static routes (must come before dynamic /:id routes)
app.use("/api/category/root", categoryRootRoutes);
app.use("/api/category/generate", generateRoutes);

// Dynamic routes
app.use("/api/category", categoryRoutes);              // POST /
app.use("/api/category", categoryIdRoutes);            // GET /:id, PUT /:id, DELETE /:id
app.use("/api/category", categoryChildrenRoutes);      // DELETE /:id/children
app.use("/api/category", categoryMoveRoutes);          // PUT /:id/move
app.use("/api/category", categoryNodeAndChildrenRoutes); // DELETE /:id/nodeandchildren

// Lock routes
app.use("/api/lock", setupLockRoutes(lockManager));

// ============================================
// Health check
// ============================================
app.get("/health", (req, res) => {
    res.json({ status: "ok", timestamp: Date.now() });
});

// ============================================
// Global error handler
// ============================================
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    console.error("Unhandled error:", err);
    res.status(500).json({
        success: false,
        error: "Internal server error",
        message: process.env.NODE_ENV === "development" ? err.message : undefined
    });
});

// ============================================
// Start server
// ============================================
server.listen(PORT, () => {
    console.log(`
╔══════════════════════════════════════════════════╗
║   🚀 Live Tree Backend                           ║
║   🌐 HTTP:      http://localhost:${PORT}            ║
║   🔌 WebSocket: ws://localhost:${PORT}              ║
║   🔒 Lock:      Shared (HTTP + WebSocket)        ║
║   📡 Status:    Running                          ║
╚══════════════════════════════════════════════════╝
    `);
});

// ============================================
// Graceful shutdown
// ============================================
const shutdown = async (signal: string) => {
    console.log(`${signal} received, closing server...`);
    server.close(() => {
        console.log("Server closed");
        process.exit(0);
    });
};

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));