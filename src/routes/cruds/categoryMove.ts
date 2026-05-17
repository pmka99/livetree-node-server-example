import { Router } from "express";
import { connectDB } from "../../db";
import CategoryModel, { ICategory } from "../../models/category";
import mongoose from "mongoose";
import { CategoryRes, MoveCategoryDto } from "../../dto/category.dto";
import { operationQueue } from "../../services/operationQueue";
import { lockManager } from '../../server';
import { OperationType } from "../../websocket/types";

const router = Router();

/**
 * PUT /api/category/:id/move
 * Move a category to a new parent
 * 
 * @requires Lock - User must have acquired the tree lock
 * @requires Headers - x-user-id, x-user-name
 */
router.put("/:id/move", async (req, res) => {
    try {
        const { id } = req.params;
        const body: MoveCategoryDto = req.body;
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
        const { result: response, timing, changes } = await operationQueue.add(
            async () => {
                // Validate source node
                const toMove = await CategoryModel.findOne({
                    _id: id,
                    isDeleted: false
                });

                if (!toMove) {
                    throw new Error("Category not found or already deleted");
                }

                const { newParentId } = body;
                const oldParentId = toMove.parent;
                let newParent: ICategory | null = null;

                // Validate new parent
                if (newParentId && newParentId !== "null") {
                    newParent = await CategoryModel.findOne({
                        _id: newParentId,
                        isDeleted: false
                    });

                    if (!newParent) {
                        throw new Error("New parent not found");
                    }

                    if (newParentId === id) {
                        throw new Error("Cannot move a category under itself");
                    }

                    // Check circular reference
                    let current = newParent;
                    const visited = new Set<string>();

                    while (current && current.parent) {
                        const parentId = current.parent.toString();

                        if (visited.has(parentId)) {
                            throw new Error("Circular reference detected");
                        }
                        visited.add(parentId);

                        if (parentId === id) {
                            throw new Error("Cannot move a category under its own descendant");
                        }

                        const next = await CategoryModel.findById(parentId);
                        if (!next) break;
                        current = next;
                    }
                }

                // Update the node
                toMove.parent = newParentId === "null" ? null : new mongoose.Types.ObjectId(newParentId);
                toMove.isRoot = newParentId === "null";
                await toMove.save();

                // Update old parent's hasChild flag
                if (oldParentId) {
                    const oldParent = await CategoryModel.findById(oldParentId);
                    if (oldParent) {
                        const siblingsCount = await CategoryModel.countDocuments({
                            parent: oldParentId,
                            isDeleted: false
                        });
                        oldParent.hasChild = siblingsCount > 0;
                        await oldParent.save();
                    }
                }

                // Update new parent's hasChild flag
                if (newParent && newParentId !== "null") {
                    const siblingsCount = await CategoryModel.countDocuments({
                        parent: newParentId,
                        isDeleted: false
                    });
                    newParent.hasChild = siblingsCount > 0;
                    await newParent.save();
                }

                // Fetch updated node for response
                const updated = await CategoryModel.findById(id).lean();

                return {
                    _id: updated!._id.toString(),
                    name: updated!.name,
                    parent: updated!.parent ? updated!.parent.toString() : null,
                    isRoot: updated!.isRoot,
                    hasChild: updated!.hasChild
                } as CategoryRes;
            },
            {
                operationType: 'MOVE_CATEGORY' as OperationType,
                userId,
                userName,
                details: { id, ...body }
            }
        );

        res.json({
            success: true,
            data: response,
            timing,
            changes
        });

    } catch (error) {
        console.error("Error moving category:", error);
        res.status(500).json({
            success: false,
            error: "Internal server error",
            message: error instanceof Error ? error.message : "Unknown error"
        });
    }
});

export default router;