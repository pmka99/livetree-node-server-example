import CategoryModel from '../models/category';

export interface ChangeResult {
    created: Array<{ id: string; name: string; createdAt: Date; data: any }>;
    updated: Array<{ id: string; name: string; updatedAt: Date; changes: Record<string, { old: any; new: any }>; data: any }>;
    deleted: Array<{ id: string; name: string; deletedAt: Date; data: any }>;
}

export class ChangeDetector {

    /**
     * Get changes within a time range (without Snapshot)
     * Using only createdAt, updatedAt, and deletedAt
     */
    static async getChangesBetween(
        startTime: Date,
        endTime: Date,
        includeData: boolean = false
    ): Promise<ChangeResult> {
        const result: ChangeResult = {
            created: [],
            updated: [],
            deleted: []
        };

        // ============================================
        // 1. New nodes created in the time range
        // ============================================
        const createdNodes = await CategoryModel.find({
            createdAt: { $gte: startTime, $lte: endTime },
            isDeleted: false
        }).lean();

        for (const node of createdNodes) {
            result.created.push({
                id: node._id.toString(),
                name: node.name,
                createdAt: node.createdAt,
                data: includeData ? node : null
            });
        }

        // ============================================
        // 2. Updated nodes (excluding newly created ones)
        // ============================================
        const updatedNodes = await CategoryModel.find({
            updatedAt: { $gte: startTime, $lte: endTime },
            isDeleted: false,
            $expr: { $ne: ["$createdAt", "$updatedAt"] }
        }).lean();

        for (const node of updatedNodes) {
            result.updated.push({
                id: node._id.toString(),
                name: node.name,
                updatedAt: node.updatedAt,
                changes: {},
                data: includeData ? node : null
            });
        }

        // ============================================
        // 3. Soft-deleted nodes in the time range
        // ============================================
        const deletedNodes = await CategoryModel.find({
            deletedAt: { $gte: startTime, $lte: endTime },
            isDeleted: true
        }).lean();

        for (const node of deletedNodes) {
            result.deleted.push({
                id: node._id.toString(),
                name: node.name,
                deletedAt: node.deletedAt!,
                data: includeData ? node : null
            });
        }

        return result;
    }
}