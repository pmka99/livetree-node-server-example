import { Router } from "express";
import { connectDB } from "../../db";
import CategoryModel from "../../models/category";
import { operationQueue } from "../../services/operationQueue";
import { lockManager } from '../../server';
import { OperationType } from "../../websocket/types";

const router = Router();

/**
 * Recursively soft delete all children of a node
 * @param id - Parent node ID
 * @param userId - User performing the deletion
 * @returns Number of deleted children
 */
const softDeleteChildrenRecursive = async (id: string, userId?: string): Promise<number> => {
    let deletedCount = 0;

    const children = await CategoryModel.find({
        parent: id,
        isDeleted: false
    });

    for (const child of children) {
        // Soft delete the child
        await child.softDelete(userId);
        deletedCount++;

        // Recursively delete grandchildren
        if (child.hasChild) {
            deletedCount += await softDeleteChildrenRecursive(child._id.toString(), userId);
        }
    }

    return deletedCount;
};

/**
 * DELETE /api/category/:id/children
 * Soft delete all children of a category (parent remains)
 * 
 * @requires Lock - User must have acquired the tree lock
 * @requires Headers - x-user-id
 */
router.delete("/:id/children", async (req, res) => {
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
        // 2. Validate parent exists
        // ============================================
        const parent = await CategoryModel.findOne({
            _id: id,
            isDeleted: false
        });

        if (!parent) {
            return res.status(404).json({
                success: false,
                message: "Category not found or already deleted"
            });
        }

        // ============================================
        // 3. Add to Operation Queue
        // ============================================
        const { result: deletedCount, timing, changes } = await operationQueue.add(
            async () => {
                // Soft delete all children recursively
                const count = await softDeleteChildrenRecursive(id, userId);

                // Update parent's hasChild flag
                const remainingChildren = await CategoryModel.countDocuments({
                    parent: id,
                    isDeleted: false
                });

                if (remainingChildren === 0) {
                    await CategoryModel.findByIdAndUpdate(id, { hasChild: false });
                }

                return count;
            },
            {
                operationType: 'DELETE_CHILDREN' as OperationType,
                userId,
                userName,
                details: { parentId: id }
            }
        );

        // ============================================
        // 4. Success Response
        // ============================================
        res.json({
            success: true,
            message: `${deletedCount} child(ren) deleted successfully`,
            deletedCount,
            timing,
            changes
        });

    } catch (error) {
        console.error("Error deleting children:", error);
        res.status(500).json({
            success: false,
            error: "Internal server error",
            message: error instanceof Error ? error.message : "Unknown error"
        });
    }
});

export default router;