import mongoose from 'mongoose';

export const getDatabaseTime = async (): Promise<Date> => {
    if (mongoose.connection.readyState !== 1) {
        throw new Error('MongoDB is not connected');
    }

    const db = mongoose.connection.db;
    if (!db) {
        throw new Error('Database connection not available');
    }

    const result = await db.command({ isMaster: 1 });
    return new Date(result.localTime);
};