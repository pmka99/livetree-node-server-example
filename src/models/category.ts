import mongoose, { Model, Schema, Types } from "mongoose";
import { getDatabaseTime } from "../services/dbTimeService";

// ============================================
// Interfaces
// ============================================

export interface ICategory extends mongoose.Document {
    name: string;
    parent: Types.ObjectId | null;
    isRoot: boolean;
    hasChild: boolean;
    isDeleted: boolean;
    deletedAt: Date | null;
    deletedBy: string | null;
    createdAt: Date;
    updatedAt: Date;

    // Instance methods
    softDelete: (userId?: string) => Promise<ICategory>;
}

export interface ICategoryModel extends Model<ICategory> {
    softDeleteMany: (ids: string[], userId?: string) => Promise<{ modifiedCount: number; matchedCount: number }>;
    softDeleteByQuery: (filter: any, userId?: string) => Promise<{ modifiedCount: number; matchedCount: number }>;
}

// ============================================
// Plain Object Type (for lean queries)
// ============================================

export type ICategoryPlain = {
    _id: Types.ObjectId;
    name: string;
    parent: Types.ObjectId | null;
    isRoot: boolean;
    hasChild: boolean;
    isDeleted: boolean;
    deletedAt: Date | null;
    deletedBy: string | null;
    createdAt: Date;
    updatedAt: Date;
};

// ============================================
// Schema
// ============================================

const categorySchema = new mongoose.Schema<ICategory, ICategoryModel>({
    name: { type: String, required: true },
    parent: { type: Schema.Types.ObjectId, ref: "category", default: null },
    isRoot: { type: Boolean, default: false },
    hasChild: { type: Boolean, default: false },
    isDeleted: { type: Boolean, default: false, index: true },
    deletedAt: { type: Date, default: null, index: true },
    deletedBy: { type: String, default: null }
}, {
    timestamps: true,
    versionKey: false
});

// ============================================
// Indexes
// ============================================

// Compound index for querying non-deleted records by parent
categorySchema.index({ parent: 1, isDeleted: 1 });

// Compound index for soft-deleted records (useful for cleanup queries)
categorySchema.index({ isDeleted: 1, deletedAt: -1 });

// ============================================
// TTL (Time To Live) Index - Auto-delete soft deleted records after 7 days
// ============================================
// This index automatically removes documents where:
// - isDeleted === true (soft deleted)
// - deletedAt is older than 7 days
// MongoDB checks this every 60 seconds and removes matching documents
categorySchema.index(
    { deletedAt: 1 },
    {
        expireAfterSeconds: 7 * 24 * 60 * 60, // 7 days (604,800 seconds)
        partialFilterExpression: { isDeleted: true } // Only apply to soft-deleted records
    }
);

// ============================================
// Instance Methods
// ============================================

categorySchema.methods.softDelete = async function (this: ICategory, userId?: string): Promise<ICategory> {
    const dbTime = await getDatabaseTime();
    this.isDeleted = true;
    this.deletedAt = dbTime;
    this.deletedBy = userId || null;
    await this.save();
    return this;
};

// ============================================
// Static Methods
// ============================================

categorySchema.statics.softDeleteMany = async function (
    this: ICategoryModel,
    ids: string[],
    userId?: string
): Promise<{ modifiedCount: number; matchedCount: number }> {
    const dbTime = await getDatabaseTime();
    const result = await this.updateMany(
        {
            _id: { $in: ids.map(id => new Types.ObjectId(id)) },
            isDeleted: false
        },
        {
            $set: {
                isDeleted: true,
                deletedAt: dbTime,
                deletedBy: userId || null
            }
        }
    );
    return {
        modifiedCount: result.modifiedCount,
        matchedCount: result.matchedCount
    };
};

categorySchema.statics.softDeleteByQuery = async function (
    this: ICategoryModel,
    filter: any,
    userId?: string
): Promise<{ modifiedCount: number; matchedCount: number }> {
    const dbTime = await getDatabaseTime();
    const result = await this.updateMany(
        { ...filter, isDeleted: false },
        {
            $set: {
                isDeleted: true,
                deletedAt: dbTime,
                deletedBy: userId || null
            }
        }
    );
    return {
        modifiedCount: result.modifiedCount,
        matchedCount: result.matchedCount
    };
};

// ============================================
// Model Export
// ============================================

const CategoryModel = (mongoose.models.category as ICategoryModel) ||
    mongoose.model<ICategory, ICategoryModel>("category", categorySchema);

export default CategoryModel;