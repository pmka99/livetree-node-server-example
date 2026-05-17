import { Router } from "express";
import { connectDB } from "../db";
import CategoryModel from "../models/category";

const router = Router();

router.get("/", async (req, res) => {
    try {
        await connectDB();

        // Find last document (only non-deleted)
        const lastDoc = await CategoryModel.findOne({
            isDeleted: false
        }).sort({ _id: -1 });

        if (!lastDoc) {
            return res.status(400).json({
                success: false,
                message: "No category found"
            });
        }

        const firstLevelCount = 100;
        const secondLevelCount = 100;
        const firstLevelIds: string[] = [];

        // Generate first level nodes
        for (let i = 0; i < firstLevelCount; i++) {
            const created = await CategoryModel.create({
                isRoot: false,
                hasChild: false,
                parent: lastDoc._id,
                name: `Level1_${i}`,
                isDeleted: false,
            });
            firstLevelIds.push(created._id.toString());
        }

        // Update parent's hasChild flag
        await CategoryModel.findByIdAndUpdate(lastDoc._id, { hasChild: true });

        // Generate second level nodes for each first level node
        let totalCreated = firstLevelCount;

        for (let i = 0; i < firstLevelIds.length; i++) {
            for (let j = 0; j < secondLevelCount; j++) {
                await CategoryModel.create({
                    isRoot: false,
                    hasChild: false,
                    parent: firstLevelIds[i],
                    name: `Level2_${i}_${j}`,
                    isDeleted: false,
                });
                totalCreated++;
            }
            await CategoryModel.findByIdAndUpdate(firstLevelIds[i], { hasChild: true });
        }

        res.status(201).json({
            success: true,
            message: `Generated ${totalCreated.toLocaleString()} nodes successfully`,
            data: {
                firstLevelCount,
                secondLevelCount,
                totalNodes: totalCreated,
                parentId: lastDoc._id.toString()
            }
        });

    } catch (error) {
        console.error("Error generating data:", error);
        res.status(500).json({
            success: false,
            error: "Internal server error",
            message: error instanceof Error ? error.message : "Unknown error"
        });
    }
});

export default router;