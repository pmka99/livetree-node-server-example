import { Router } from "express";
import { connectDB } from "../../db";
import CategoryModel from "../../models/category";
import { CreateCategoryDto } from "../../dto/category.dto";
import { operationQueue } from "../../services/operationQueue";
import { OperationType } from "../../websocket/types";
import { lockManager } from '../../server';

const router = Router();

/**
 * POST /api/category
 * Create a new category node
 * 
 * @requires Lock - User must have acquired the tree lock
 * @requires Headers - x-user-id, x-user-name
 */
router.post("/", async (req, res) => {
    try {
        const body: CreateCategoryDto = req.body;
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
        // 2. Add to Operation Queue
        // ============================================
        const { result, timing, changes } = await operationQueue.add(
            async () => {
                // Validate parent if provided
                if (body.parent) {
                    const parentExists = await CategoryModel.findOne({
                        _id: body.parent,
                        isDeleted: false
                    });
                    if (!parentExists) {
                        throw new Error("Parent category not found or has been deleted");
                    }
                }

                // Create new node
                const newCategory = await CategoryModel.create(body);

                // Update parent's hasChild flag
                if (body.parent) {
                    const parent = await CategoryModel.findById(body.parent);
                    if (parent && !parent.hasChild) {
                        parent.hasChild = true;
                        await parent.save();
                    }
                }

                return newCategory;
            },
            {
                operationType: 'CREATE_CATEGORY' as OperationType,
                userId,
                userName,
                details: body
            }
        );

        // ============================================
        // 3. Success Response
        // ============================================
        res.status(201).json({
            success: true,
            data: result,
            timing,
            changes
        });

    } catch (error) {
        console.error("Error creating category:", error);
        res.status(500).json({
            success: false,
            error: "Internal server error",
            message: error instanceof Error ? error.message : "Unknown error"
        });
    }
});

export default router;