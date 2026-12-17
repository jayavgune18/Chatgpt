import mongoose from "mongoose";
import { createApp } from "./app.js";
import { validateStartupEnv } from "./config/env.js";

const startServer = async () => {
    const env = validateStartupEnv();

    if (!env.mongoUri) {
        console.error("Cannot start server without MONGODB_URI.");
        process.exit(1);
    }

    try {
        await mongoose.connect(env.mongoUri);
        console.log("Connected to MongoDB");
    } catch (err) {
        console.error("Failed to connect to MongoDB:", err.message);
        process.exit(1);
    }

    const app = createApp();
    app.listen(env.port, "0.0.0.0", () => {
        console.log(`Server running on port ${env.port}`);
    });
};

startServer();
