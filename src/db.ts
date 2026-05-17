import mongoose from "mongoose";

export const connectDB = async () => {
    if (mongoose.connection.readyState >= 1) return;

    if (!process.env.MONGODB_URI) {
        console.error("MONGODB_URI is not defined");
        return;
    }

    try {
        await mongoose.connect(process.env.MONGODB_URI);
        console.log("✅ Connected to MongoDB");
    } catch (error: any) {
        console.error("❌ Error connecting to MongoDB:", error?.message);
    }
};