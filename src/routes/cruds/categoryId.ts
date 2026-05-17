import { Router } from "express";
import { connectDB } from "../../db";
import CategoryModel from "../../models/category";
import { UpdateCategoryDto } from "../../dto/category.dto";
import { operationQueue } from "../../services/operationQueue";
import { lockManager } from '../../server';
import { OperationType } from "../../websocket/types";

const router = Router();

// ============================================
// GET /api/category/:id
// Get a single category with its children
// ============================================
router.get("/:id", async (req, res) => {
    try {
        const { id } = req.params;
        await connectDB();

        // Fetch only non-deleted category
        const category = await CategoryModel.findOne({
            _id: id,
            isDeleted: false
        }).lean();

        if (!category) {
            return res.status(404).json({
                success: false,
                message: "Category not found"
            });
        }

        // Fetch only non-deleted children
        const children = await CategoryModel.find({
            parent: id,
            isDeleted: false
        }).lean();

        res.json({
            success: true,
            data: { children, ...category }
        });

    } catch (error) {
        console.error("Error fetching category:", error);
        res.status(500).json({
            success: false,
            error: "Internal server error"
        });
    }
});

// ============================================
// PUT /api/category/:id
// Update a category
// ============================================
router.put("/:id", async (req, res) => {
    try {
        const { id } = req.params;
        const body: UpdateCategoryDto = req.body;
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
        const { result: updated, timing, changes } = await operationQueue.add(
            async () => {
                // Find the category (only non-deleted)
                const category = await CategoryModel.findOne({
                    _id: id,
                    isDeleted: false
                });

                if (!category) {
                    throw new Error("Category not found");
                }

                const oldParent = category.parent;

                // Update category
                Object.assign(category, body);
                await category.save();

                // Update parent's hasChild flag if parent changed
                if (body.parent && body.parent !== oldParent?.toString()) {
                    // Update old parent
                    if (oldParent) {
                        const siblingsCount = await CategoryModel.countDocuments({
                            parent: oldParent,
                            isDeleted: false
                        });
                        if (siblingsCount === 0) {
                            await CategoryModel.findByIdAndUpdate(oldParent, { hasChild: false });
                        }
                    }

                    // Update new parent
                    const newParent = await CategoryModel.findById(body.parent);
                    if (newParent && !newParent.hasChild) {
                        await CategoryModel.findByIdAndUpdate(body.parent, { hasChild: true });
                    }
                }

                return category;
            },
            {
                operationType: 'UPDATE_CATEGORY' as OperationType,
                userId,
                userName,
                details: { id, ...body }
            }
        );

        res.json({
            success: true,
            data: updated,
            timing,
            changes
        });

    } catch (error) {
        console.error("Error updating category:", error);
        res.status(500).json({
            success: false,
            error: "Internal server error",
            message: error instanceof Error ? error.message : "Unknown error"
        });
    }
});

// ============================================
// DELETE /api/category/:id
// Soft delete a category (and move children to root)
// ============================================
router.delete("/:id", async (req, res) => {
    try {
        const { id } = req.params;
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
        const { result: deletedCategory, timing, changes } = await operationQueue.add(
            async () => {
                // Find the category (only non-deleted)
                const toDelete = await CategoryModel.findOne({
                    _id: id,
                    isDeleted: false
                });

                if (!toDelete) {
                    throw new Error("Category not found");
                }

                // Move children to root (set parent = null)
                await CategoryModel.updateMany(
                    { parent: id, isDeleted: false },
                    { parent: null }
                );

                // Soft delete the category itself
                await toDelete.softDelete(userId);

                // Update parent's hasChild flag
                if (toDelete.parent) {
                    const remainingChildren = await CategoryModel.countDocuments({
                        parent: toDelete.parent,
                        isDeleted: false
                    });

                    if (remainingChildren === 0) {
                        await CategoryModel.findByIdAndUpdate(toDelete.parent, { hasChild: false });
                    }
                }

                return toDelete;
            },
            {
                operationType: 'DELETE_CATEGORY' as OperationType,
                userId,
                userName,
                details: { id }
            }
        );

        res.json({
            success: true,
            message: "Category soft deleted successfully",
            data: {
                id: deletedCategory._id,
                deletedAt: deletedCategory.deletedAt
            },
            timing,
            changes
        });

    } catch (error) {
        console.error("Error deleting category:", error);
        res.status(500).json({
            success: false,
            error: "Internal server error",
            message: error instanceof Error ? error.message : "Unknown error"
        });
    }
});

export default router;