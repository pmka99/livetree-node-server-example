// ============================================
// DTOs & Response Types
// ============================================

export type CreateCategoryDto = {
    name: string;
    parent: string | null;
    isRoot: boolean;
    hasChild: boolean;
}

export type UpdateCategoryDto = Partial<CreateCategoryDto>

export type MoveCategoryDto = {
    newParentId: string;
}

export type CategoryRes = {
    _id: string;
    name: string;
    parent: string | null;
    isRoot: boolean;
    hasChild: boolean;
}