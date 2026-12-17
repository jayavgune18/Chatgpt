import mongoose from "mongoose";

const MessageSchema = new mongoose.Schema({
    role: {
        type: String,
        enum: ["user", "assistant"],
        required: true,
    },
    content: {
        type: String,
        required: true,
    },
    timestamp: {
        type: Date,
        default: Date.now,
    },
});

const ThreadSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true,
        },
        threadId: {
            type: String,
            required: true,
            trim: true,
        },
        title: {
            type: String,
            default: "New Chat",
            trim: true,
            maxlength: 120,
        },
        messages: [MessageSchema],
    },
    {
        timestamps: true,
    }
);

ThreadSchema.index({ userId: 1, threadId: 1 }, { unique: true });
ThreadSchema.index({ userId: 1, updatedAt: -1 });

export default mongoose.model("Thread", ThreadSchema);
