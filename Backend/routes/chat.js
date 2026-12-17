import express from "express";
import { z } from "zod";
import Thread from "../models/Thread.js";
import { requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { normalizeError } from "../middleware/errorHandler.js";
import { AppError } from "../utils/AppError.js";
import {
    getGeminiAPIResponse,
    streamGeminiAPIResponse,
} from "../utils/gemini.js";

const THREAD_ID_REGEX = /^[a-zA-Z0-9_-]+$/;

const threadIdParamsSchema = z.object({
    threadId: z
        .string()
        .trim()
        .min(1, "threadId is required")
        .max(100, "threadId cannot exceed 100 characters")
        .regex(THREAD_ID_REGEX, "Invalid threadId format"),
});

const searchQuerySchema = z.object({
    q: z.string().trim().max(100, "Search query cannot exceed 100 characters").optional(),
});

const renameThreadSchema = z.object({
    title: z
        .string({ required_error: "Title is required" })
        .trim()
        .min(1, "Title cannot be empty")
        .max(120, "Title cannot exceed 120 characters"),
});

const chatBodySchema = z.object({
    threadId: z
        .string({ required_error: "threadId is required" })
        .trim()
        .min(1, "threadId is required")
        .max(100, "threadId cannot exceed 100 characters")
        .regex(THREAD_ID_REGEX, "Invalid threadId format"),
    message: z
        .string({ required_error: "Message is required" })
        .trim()
        .min(1, "Message cannot be empty")
        .max(8000, "Message cannot exceed 8000 characters"),
});

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const deriveTitle = (message) => {
    const collapsed = message.replace(/\s+/g, " ").trim();
    if (collapsed.length <= 60) return collapsed || "New Chat";
    return `${collapsed.slice(0, 57).trimEnd()}...`;
};

const formatThreadSummary = (thread) => ({
    threadId: thread.threadId,
    title: thread.title,
    createdAt: thread.createdAt,
    updatedAt: thread.updatedAt,
    messageCount: Array.isArray(thread.messages) ? thread.messages.length : 0,
});

const writeSseEvent = (res, event, data) => {
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
};

export const createChatRouter = ({
    chatLimiter,
    streamReply = streamGeminiAPIResponse,
    generateReply = getGeminiAPIResponse,
} = {}) => {
    const router = express.Router();
    const rateLimitMiddleware = chatLimiter ? [chatLimiter] : [];

    // All conversation endpoints require authentication
    router.use(requireAuth);

    // List user's conversations, with optional search (?q=) across title & message content
    router.get("/thread", validate({ query: searchQuerySchema }), async (req, res) => {
        const q = req.validated.query?.q;
        const filter = { userId: req.user.id };

        if (q) {
            const regex = new RegExp(escapeRegex(q), "i");
            filter.$or = [{ title: regex }, { "messages.content": regex }];
        }

        const threads = await Thread.find(filter)
            .select("threadId title createdAt updatedAt messages")
            .sort({ updatedAt: -1 })
            .lean();

        res.status(200).json(threads.map(formatThreadSummary));
    });

    // Fetch a single conversation owned by the authenticated user
    router.get(
        "/thread/:threadId",
        validate({ params: threadIdParamsSchema }),
        async (req, res) => {
            const { threadId } = req.validated.params;
            const thread = await Thread.findOne({ threadId, userId: req.user.id }).lean();

            if (!thread) {
                throw new AppError("Conversation not found", 404, {
                    code: "THREAD_NOT_FOUND",
                });
            }

            res.status(200).json({
                threadId: thread.threadId,
                title: thread.title,
                messages: thread.messages,
                createdAt: thread.createdAt,
                updatedAt: thread.updatedAt,
            });
        }
    );

    // Rename a conversation owned by the authenticated user
    router.patch(
        "/thread/:threadId",
        validate({ params: threadIdParamsSchema, body: renameThreadSchema }),
        async (req, res) => {
            const { threadId } = req.validated.params;
            const { title } = req.validated.body;

            const updated = await Thread.findOneAndUpdate(
                { threadId, userId: req.user.id },
                { $set: { title } },
                { new: true, runValidators: true }
            ).lean();

            if (!updated) {
                throw new AppError("Conversation not found", 404, {
                    code: "THREAD_NOT_FOUND",
                });
            }

            res.status(200).json(formatThreadSummary(updated));
        }
    );

    // Delete a conversation owned by the authenticated user
    router.delete(
        "/thread/:threadId",
        validate({ params: threadIdParamsSchema }),
        async (req, res) => {
            const { threadId } = req.validated.params;
            const deleted = await Thread.findOneAndDelete({
                threadId,
                userId: req.user.id,
            });

            if (!deleted) {
                throw new AppError("Conversation not found", 404, {
                    code: "THREAD_NOT_FOUND",
                });
            }

            res.status(200).json({
                success: true,
                message: "Conversation deleted successfully",
            });
        }
    );

    // Stream AI assistant reply via Server-Sent Events (SSE)
    router.post(
        "/chat/stream",
        ...rateLimitMiddleware,
        validate({ body: chatBodySchema }),
        async (req, res) => {
            const { threadId, message } = req.validated.body;

            let thread = await Thread.findOne({ threadId, userId: req.user.id });
            if (!thread) {
                thread = new Thread({
                    userId: req.user.id,
                    threadId,
                    title: deriveTitle(message),
                    messages: [],
                });
            }

            thread.messages.push({ role: "user", content: message });

            res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
            res.setHeader("Cache-Control", "no-cache, no-transform");
            res.setHeader("Connection", "keep-alive");
            res.setHeader("X-Accel-Buffering", "no");
            res.flushHeaders?.();

            const abortController = new AbortController();
            let clientClosed = false;

            res.on("close", () => {
                if (!res.writableFinished) {
                    clientClosed = true;
                    abortController.abort();
                }
            });

            writeSseEvent(res, "meta", {
                threadId: thread.threadId,
                title: thread.title,
            });

            let streamedContent = "";

            try {
                streamedContent = await streamReply({
                    messages: thread.messages,
                    signal: abortController.signal,
                    onToken: (token) => {
                        if (!clientClosed && !res.writableEnded) {
                            writeSseEvent(res, "token", { token });
                        }
                    },
                });

                if (clientClosed) {
                    if (streamedContent.trim().length > 0) {
                        thread.messages.push({
                            role: "assistant",
                            content: streamedContent,
                        });
                        await thread.save();
                    }
                    return;
                }

                if (!streamedContent || !streamedContent.trim()) {
                    throw new AppError("AI provider returned an empty response", 502, {
                        code: "AI_EMPTY_RESPONSE",
                    });
                }

                thread.messages.push({ role: "assistant", content: streamedContent });
                await thread.save();

                writeSseEvent(res, "done", {
                    threadId: thread.threadId,
                    title: thread.title,
                    reply: streamedContent,
                });
                res.end();
            } catch (err) {
                if (clientClosed || abortController.signal.aborted) {
                    if (streamedContent.trim().length > 0) {
                        thread.messages.push({
                            role: "assistant",
                            content: streamedContent,
                        });
                        await thread.save().catch(() => {});
                    }
                    if (!res.writableEnded) res.end();
                    return;
                }

                const normalized = normalizeError(err);
                if (!res.writableEnded) {
                    writeSseEvent(res, "error", {
                        error: normalized.message,
                        code: normalized.code,
                    });
                    res.end();
                }
            }
        }
    );

    // Non-streaming chat endpoint (kept for API completeness)
    router.post(
        "/chat",
        ...rateLimitMiddleware,
        validate({ body: chatBodySchema }),
        async (req, res) => {
            const { threadId, message } = req.validated.body;

            let thread = await Thread.findOne({ threadId, userId: req.user.id });
            if (!thread) {
                thread = new Thread({
                    userId: req.user.id,
                    threadId,
                    title: deriveTitle(message),
                    messages: [],
                });
            }

            thread.messages.push({ role: "user", content: message });
            const assistantReply = await generateReply(thread.messages);
            thread.messages.push({ role: "assistant", content: assistantReply });

            await thread.save();

            res.status(200).json({
                threadId: thread.threadId,
                title: thread.title,
                reply: assistantReply,
            });
        }
    );

    return router;
};

export default createChatRouter();
