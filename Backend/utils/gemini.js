import { GoogleGenAI } from "@google/genai";
import { getEnv } from "../config/env.js";
import { AppError } from "./AppError.js";

const SYSTEM_PROMPT =
    "You are SigmaGPT, a helpful, accurate, and concise AI assistant. Format code snippets using Markdown code fences when appropriate.";

const MAX_CONTEXT_MESSAGES = 30;

let cachedClient = null;
let cachedKey = null;

export const getGeminiClient = () => {
    const { geminiApiKey } = getEnv();
    if (!geminiApiKey) {
        throw new AppError("Gemini API key is not configured on the server", 500, {
            code: "CONFIG_ERROR",
        });
    }

    if (!cachedClient || cachedKey !== geminiApiKey) {
        cachedClient = new GoogleGenAI({ apiKey: geminiApiKey });
        cachedKey = geminiApiKey;
    }

    return cachedClient;
};

export const buildGeminiRequest = (historyMessages = []) => {
    const contents = historyMessages
        .slice(-MAX_CONTEXT_MESSAGES)
        .filter(
            (message) =>
                message &&
                (message.role === "user" || message.role === "assistant") &&
                typeof message.content === "string"
        )
        .map((message) => ({
            role: message.role === "assistant" ? "model" : "user",
            parts: [{ text: message.content }],
        }));

    return {
        contents,
        config: { systemInstruction: SYSTEM_PROMPT },
    };
};

const normalizeInputMessages = (messagesOrPrompt) =>
    Array.isArray(messagesOrPrompt)
        ? messagesOrPrompt
        : [{ role: "user", content: messagesOrPrompt }];

export const getGeminiAPIResponse = async (
    messagesOrPrompt,
    overrideClient
) => {
    const client = overrideClient || getGeminiClient();
    const { geminiModel } = getEnv();
    const response = await client.models.generateContent({
        model: geminiModel,
        ...buildGeminiRequest(normalizeInputMessages(messagesOrPrompt)),
    });

    const content = response.text;
    if (typeof content !== "string" || !content.trim()) {
        throw new AppError("Gemini returned an empty response", 502, {
            code: "AI_EMPTY_RESPONSE",
        });
    }

    return content;
};

export const streamGeminiAPIResponse = async ({
    messages,
    signal,
    onToken,
    client: overrideClient,
}) => {
    if (signal?.aborted) return "";

    const client = overrideClient || getGeminiClient();
    const { geminiModel } = getEnv();
    const stream = await client.models.generateContentStream({
        model: geminiModel,
        ...buildGeminiRequest(messages),
    });

    let fullContent = "";
    for await (const chunk of stream) {
        if (signal?.aborted) break;
        const delta = chunk.text;
        if (typeof delta === "string" && delta.length > 0) {
            fullContent += delta;
            await onToken?.(delta);
        }
    }

    return fullContent;
};

export default getGeminiAPIResponse;