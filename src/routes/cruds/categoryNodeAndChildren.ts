import { Router } from "express";
import { connectDB } from "../../db";
import CategoryModel from "../../models/category";
import { operationQueue } from "../../services/operationQueue";
import { lockManager } from '../../server';
import { OperationType } from "../../websocket/types";

const router = Router();

/**
 * Recursively collect all descendant IDs of a node
 * @param id - Parent node ID
 * @param ids - Accumulator array for collected IDs
 * @returns Array of all descendant IDs
 */
const collectDescendantIds = async (id: string, ids: string[] = []): Promise<string[]> => {
    const children = await CategoryModel.find({
        parent: id,
        isDeleted: false
    }).lean();

    for (const child of children) {
        ids.push(child._id.toString());
        if (child.hasChild) {
            await collectDescendantIds(child._id.toString(), ids);
        }
    }

    return ids;
};

/**
 * Soft delete a node and all its descendants
 * @param id - Node ID to delete
 * @param userId - User performing the deletion
 * @returns Number of deleted nodes
 */
const softDeleteTree = async (id: string, userId?: string): Promise<number> => {
    // Collect all descendant IDs
    const descendantIds = await collectDescendantIds(id);
    const allIds = [id, ...descendantIds];

    if (allIds.length === 0) return 0;

    // Bulk soft delete (much faster than recursive)
    const result = await CategoryModel.updateMany(
        { _id: { $in: allIds }, isDeleted: false },
        {
            $set: {
                isDeleted: true,
                deletedAt: new Date(),
                deletedBy: userId || null
            }
        }
    );

    return result.modifiedCount;
};

// ============================================
// DELETE /api/category/:id/nodeandchildren
// Soft delete a category and all its descendants
// ============================================
router.delete("/:id/nodeandchildren", async (req, res) => {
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
        // 2. Validate node exists
        // ============================================
        const toDelete = await CategoryModel.findOne({
            _id: id,
            isDeleted: false
        });

        if (!toDelete) {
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
                // Soft delete the entire tree
                const count = await softDeleteTree(id, userId);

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

                return count;
            },
            {
                operationType: 'DELETE_TREE' as OperationType,
                userId,
                userName,
                details: { id, parentId: toDelete.parent }
            }
        );

        // ============================================
        // 4. Response
        // ============================================
        res.json({
            success: true,
            message: `Category and ${deletedCount - 1} children soft deleted successfully`,
            data: {
                deletedId: id,
                deletedCount,
                deletedAt: new Date().toISOString()
            },
            timing,
            changes
        });

    } catch (error) {
        console.error("Error deleting category tree:", error);
        res.status(500).json({
            success: false,
            error: "Internal server error",
            message: error instanceof Error ? error.message : "Unknown error"
        });
    }
});

export default router;