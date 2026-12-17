import "./ChatWindow.css";
import Chat from "./Chat.jsx";
import { MyContext } from "./MyContext.jsx";
import { useContext, useState, useRef, useEffect } from "react";
import { streamChatMessage } from "./api.js";

function ChatWindow() {
    const {
        prompt,
        setPrompt,
        currThreadId,
        setPrevChats,
        setNewChat,
        isStreaming,
        setIsStreaming,
        setSidebarOpen,
        streamAbortRef,
        allThreads,
        token,
        user,
        logout,
        refreshThreads,
    } = useContext(MyContext);

    const [isMenuOpen, setIsMenuOpen] = useState(false);
    const [chatError, setChatError] = useState("");
    const menuRef = useRef(null);

    const activeThread = allThreads.find((t) => t.threadId === currThreadId);

    useEffect(() => {
        const handleClickOutside = (e) => {
            if (menuRef.current && !menuRef.current.contains(e.target)) {
                setIsMenuOpen(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, []);

    const stopStreaming = () => {
        streamAbortRef.current?.abort();
    };

    const getReply = async () => {
        const trimmedPrompt = prompt.trim();
        if (!trimmedPrompt || isStreaming) return;

        setChatError("");
        setNewChat(false);
        setPrompt("");
        setIsStreaming(true);

        const controller = new AbortController();
        streamAbortRef.current = controller;

        setPrevChats((prev) => [
            ...prev,
            { role: "user", content: trimmedPrompt },
            { role: "assistant", content: "" },
        ]);

        let receivedAnyToken = false;

        try {
            await streamChatMessage({
                threadId: currThreadId,
                message: trimmedPrompt,
                token,
                signal: controller.signal,
                onMeta: () => {
                    refreshThreads();
                },
                onToken: (delta) => {
                    receivedAnyToken = true;
                    setPrevChats((prev) => {
                        if (prev.length === 0) return prev;
                        const updated = [...prev];
                        const lastIdx = updated.length - 1;
                        if (updated[lastIdx].role === "assistant") {
                            updated[lastIdx] = {
                                ...updated[lastIdx],
                                content: updated[lastIdx].content + delta,
                            };
                        }
                        return updated;
                    });
                },
                onDone: () => {
                    refreshThreads();
                },
            });
        } catch (err) {
            if (err.name === "AbortError") {
                if (!receivedAnyToken) {
                    setPrevChats((prev) => {
                        const last = prev[prev.length - 1];
                        if (last?.role === "assistant" && !last.content) {
                            return prev.slice(0, -1);
                        }
                        return prev;
                    });
                } else {
                    refreshThreads();
                }
                return;
            }

            if (err.status === 401) {
                logout();
                return;
            }

            setChatError(err.message || "Failed to generate response.");
            setPrevChats((prev) => {
                const last = prev[prev.length - 1];
                if (last?.role === "assistant" && !last.content) {
                    return prev.slice(0, -1);
                }
                return prev;
            });
        } finally {
            streamAbortRef.current = null;
            setIsStreaming(false);
        }
    };

    const handleKeyDown = (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            getReply();
        }
    };

    return (
        <main className="chatWindow">
            <header className="navbar">
                <div className="navLeft">
                    <button
                        type="button"
                        className="menuToggleBtn"
                        onClick={() => setSidebarOpen(true)}
                        aria-label="Open conversations sidebar"
                    >
                        <i className="fa-solid fa-bars"></i>
                    </button>
                    <div className="navTitleGroup">
                        <span className="brandName">SigmaGPT</span>
                        {activeThread?.title && (
                            <span className="activeThreadBadge" title={activeThread.title}>
                                {activeThread.title}
                            </span>
                        )}
                    </div>
                </div>

                <div className="userMenuWrap" ref={menuRef}>
                    <button
                        type="button"
                        className="userIconDiv"
                        onClick={() => setIsMenuOpen((prev) => !prev)}
                        aria-label="Account menu"
                        aria-expanded={isMenuOpen}
                    >
                        <span className="userIcon">
                            {(user?.name?.[0] || "U").toUpperCase()}
                        </span>
                    </button>

                    {isMenuOpen && (
                        <div className="dropDown" role="menu">
                            <div className="dropDownHeader">
                                <div className="dropDownName">{user?.name}</div>
                                <div className="dropDownEmail">{user?.email}</div>
                            </div>
                            <button
                                type="button"
                                className="dropDownItem danger"
                                role="menuitem"
                                onClick={() => {
                                    setIsMenuOpen(false);
                                    logout();
                                }}
                            >
                                <i className="fa-solid fa-arrow-right-from-bracket"></i>
                                <span>Log out</span>
                            </button>
                        </div>
                    )}
                </div>
            </header>

            <Chat />

            <div className="chatInput">
                {chatError && (
                    <div className="chatErrorBanner" role="alert">
                        <span>
                            <i className="fa-solid fa-circle-exclamation"></i> {chatError}
                        </span>
                        <button
                            type="button"
                            className="dismissErrorBtn"
                            onClick={() => setChatError("")}
                            aria-label="Dismiss error"
                        >
                            <i className="fa-solid fa-xmark"></i>
                        </button>
                    </div>
                )}

                <div className="inputBox">
                    <textarea
                        rows={1}
                        placeholder="Ask anything... (Shift+Enter for new line)"
                        value={prompt}
                        onChange={(e) => setPrompt(e.target.value)}
                        onKeyDown={handleKeyDown}
                        disabled={isStreaming}
                    />
                    {isStreaming ? (
                        <button
                            type="button"
                            id="stopStream"
                            className="inputActionBtn stop"
                            onClick={stopStreaming}
                            title="Stop generating"
                            aria-label="Stop generating"
                        >
                            <i className="fa-solid fa-stop"></i>
                        </button>
                    ) : (
                        <button
                            type="button"
                            id="submit"
                            className="inputActionBtn"
                            onClick={getReply}
                            disabled={!prompt.trim()}
                            title="Send message"
                            aria-label="Send message"
                        >
                            <i className="fa-solid fa-paper-plane"></i>
                        </button>
                    )}
                </div>
                <p className="info">
                    SigmaGPT can make mistakes. Check important info.
                </p>
            </div>
        </main>
    );
}

export default ChatWindow;
