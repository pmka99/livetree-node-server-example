import { Router } from "express";
import { connectDB } from "../../db";
import CategoryModel from "../../models/category";
import { operationQueue } from "../../services/operationQueue";
import { lockManager } from '../../server';
import { OperationType } from "../../websocket/types";

const router = Router();

// ============================================
// GET /api/category/root
// Get the root category with its children
// ============================================
router.get("/", async (req, res) => {
    try {
        await connectDB();

        // Only fetch non-deleted root
        const root = await CategoryModel.findOne({
            isRoot: true,
            isDeleted: false
        }).lean();

        if (!root) {
            return res.status(404).json({
                success: false,
                message: "Root not found"
            });
        }

        // Only fetch non-deleted children
        const children = await CategoryModel.find({
            parent: root._id,
            isDeleted: false
        }).lean();

        res.json({
            success: true,
            data: { children, ...root }
        });

    } catch (error) {
        console.error("Error fetching root:", error);
        res.status(500).json({
            success: false,
            error: "Internal server error",
            message: error instanceof Error ? error.message : "Unknown error"
        });
    }
});

// ============================================
// POST /api/category/root
// Create the root category (only once)
// ============================================
router.post("/", async (req, res) => {
    try {
        const userId = req.headers['x-user-id'] as string;
        const userName = req.headers['x-user-name'] as string;

        await connectDB();

        // ============================================
        // 1. Lock Validation
        // ============================================
        const isLockedByUser = await lockManager.isLockedByUser(userId);
        if (!isLockedByUser) {
            return res.status(423).json({
                success: false,
                error: "Tree is not locked. Please acquire the lock first."
            });
        }

        // ============================================
        // 2. Check if root already exists
        // ============================================
        const existingRoot = await CategoryModel.findOne({ isRoot: true });

        if (existingRoot) {
            return res.status(400).json({
                success: false,
                message: existingRoot.isDeleted
                    ? "Root category has been deleted. Cannot create a new one."
                    : "Root category already exists",
                data: {
                    id: existingRoot._id,
                    name: existingRoot.name,
                    isDeleted: existingRoot.isDeleted,
                    deletedAt: existingRoot.deletedAt
                }
            });
        }

        // ============================================
        // 3. Add to Operation Queue
        // ============================================
        const { result: newRoot, timing, changes } = await operationQueue.add(
            async () => {
                // Create new root
                const root = await CategoryModel.create({
                    isRoot: true,
                    hasChild: false,
                    name: "root",
                });
                return root;
            },
            {
                operationType: 'CREATE_ROOT' as OperationType,
                userId,
                userName,
                details: {}
            }
        );

        // ============================================
        // 4. Success Response
        // ============================================
        res.status(201).json({
            success: true,
            message: "Root created successfully",
            data: newRoot,
            timing,
            changes
        });

    } catch (error) {
        console.error("Error creating root:", error);
        res.status(500).json({
            success: false,
            error: "Internal server error",
            message: error instanceof Error ? error.message : "Unknown error"
        });
    }
});

export default router;