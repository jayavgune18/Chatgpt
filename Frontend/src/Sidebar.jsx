import "./Sidebar.css";
import { useContext, useEffect, useState, useMemo } from "react";
import { MyContext } from "./MyContext.jsx";
import { v1 as uuidv1 } from "uuid";
import { apiFetch } from "./api.js";
import blackLogo from "./assets/blacklogo.png";

const groupThreadsByDate = (threads) => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfYesterday = new Date(startOfToday);
    startOfYesterday.setDate(startOfYesterday.getDate() - 1);
    const startOfLast7Days = new Date(startOfToday);
    startOfLast7Days.setDate(startOfLast7Days.getDate() - 7);

    const groups = {
        Today: [],
        Yesterday: [],
        "Previous 7 Days": [],
        Older: [],
    };

    for (const thread of threads) {
        const rawDate = thread.updatedAt || thread.createdAt;
        const date = rawDate ? new Date(rawDate) : now;

        if (date >= startOfToday) {
            groups.Today.push(thread);
        } else if (date >= startOfYesterday) {
            groups.Yesterday.push(thread);
        } else if (date >= startOfLast7Days) {
            groups["Previous 7 Days"].push(thread);
        } else {
            groups.Older.push(thread);
        }
    }

    return Object.entries(groups).filter(([, items]) => items.length > 0);
};

function Sidebar() {
    const {
        allThreads,
        setAllThreads,
        currThreadId,
        setNewChat,
        setPrompt,
        setCurrThreadId,
        setPrevChats,
        searchQuery,
        setSearchQuery,
        sidebarOpen,
        setSidebarOpen,
        streamAbortRef,
        setIsStreaming,
        token,
        user,
        logout,
        refreshThreads,
    } = useContext(MyContext);

    const [editingId, setEditingId] = useState(null);
    const [editingTitle, setEditingTitle] = useState("");
    const [confirmDeleteId, setConfirmDeleteId] = useState(null);
    const [sidebarError, setSidebarError] = useState("");

    useEffect(() => {
        if (!token) return;
        const timer = setTimeout(() => {
            refreshThreads(searchQuery);
        }, 200);
        return () => clearTimeout(timer);
    }, [token, searchQuery, refreshThreads]);

    const groupedThreads = useMemo(
        () => groupThreadsByDate(allThreads || []),
        [allThreads]
    );

    const createNewChat = () => {
        streamAbortRef.current?.abort();
        setIsStreaming(false);
        setNewChat(true);
        setPrompt("");
        setCurrThreadId(uuidv1());
        setPrevChats([]);
        setEditingId(null);
        setConfirmDeleteId(null);
        setSidebarOpen(false);
    };

    const changeThread = async (threadId) => {
        if (editingId === threadId) return;
        streamAbortRef.current?.abort();
        setIsStreaming(false);
        setCurrThreadId(threadId);
        setConfirmDeleteId(null);
        setSidebarError("");

        try {
            const data = await apiFetch(`/thread/${threadId}`, { token });
            setPrevChats(Array.isArray(data.messages) ? data.messages : []);
            setNewChat(false);
            setSidebarOpen(false);
        } catch (err) {
            if (err.status === 401) {
                logout();
                return;
            }
            setSidebarError(err.message || "Could not load conversation.");
        }
    };

    const startRename = (e, thread) => {
        e.stopPropagation();
        setConfirmDeleteId(null);
        setEditingId(thread.threadId);
        setEditingTitle(thread.title || "");
        setSidebarError("");
    };

    const cancelRename = (e) => {
        e?.stopPropagation();
        setEditingId(null);
        setEditingTitle("");
    };

    const saveRename = async (e, threadId) => {
        e?.stopPropagation();
        const trimmed = editingTitle.trim();
        if (!trimmed) {
            setSidebarError("Conversation title cannot be empty.");
            return;
        }

        try {
            const updated = await apiFetch(`/thread/${threadId}`, {
                method: "PATCH",
                body: { title: trimmed },
                token,
            });
            setAllThreads((prev) =>
                prev.map((t) =>
                    t.threadId === threadId
                        ? { ...t, title: updated.title, updatedAt: updated.updatedAt }
                        : t
                )
            );
            setEditingId(null);
            setEditingTitle("");
            setSidebarError("");
        } catch (err) {
            if (err.status === 401) {
                logout();
                return;
            }
            setSidebarError(err.message || "Failed to rename conversation.");
        }
    };

    const deleteThread = async (e, threadId) => {
        e.stopPropagation();
        setSidebarError("");

        try {
            await apiFetch(`/thread/${threadId}`, {
                method: "DELETE",
                token,
            });

            setAllThreads((prev) => prev.filter((t) => t.threadId !== threadId));
            setConfirmDeleteId(null);

            if (threadId === currThreadId) {
                createNewChat();
            }
        } catch (err) {
            if (err.status === 401) {
                logout();
                return;
            }
            setSidebarError(err.message || "Failed to delete conversation.");
        }
    };

    return (
        <>
            {sidebarOpen && (
                <div
                    className="sidebarBackdrop"
                    onClick={() => setSidebarOpen(false)}
                    aria-hidden="true"
                />
            )}
            <aside className={`sidebar ${sidebarOpen ? "open" : ""}`}>
                <div className="sidebarTop">
                    <div className="sidebarBrandRow">
                        <button className="newChatBtn" onClick={createNewChat}>
                            <span className="brandLeft">
                                <img src={blackLogo} alt="SigmaGPT logo" className="logo" />
                                <span>New Chat</span>
                            </span>
                            <i className="fa-solid fa-pen-to-square"></i>
                        </button>
                        <button
                            className="closeSidebarBtn"
                            onClick={() => setSidebarOpen(false)}
                            aria-label="Close sidebar"
                        >
                            <i className="fa-solid fa-xmark"></i>
                        </button>
                    </div>

                    <div className="searchBox">
                        <i className="fa-solid fa-magnifying-glass searchIcon"></i>
                        <input
                            type="text"
                            className="searchInput"
                            placeholder="Search conversations..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            aria-label="Search conversations"
                        />
                        {searchQuery && (
                            <button
                                type="button"
                                className="clearSearchBtn"
                                onClick={() => setSearchQuery("")}
                                aria-label="Clear search"
                            >
                                <i className="fa-solid fa-xmark"></i>
                            </button>
                        )}
                    </div>

                    {sidebarError && (
                        <div className="sidebarError" role="alert">
                            {sidebarError}
                        </div>
                    )}
                </div>

                <div className="historyContainer">
                    {groupedThreads.length === 0 ? (
                        <div className="emptyHistory">
                            {searchQuery.trim()
                                ? "No matching conversations"
                                : "No saved conversations yet"}
                        </div>
                    ) : (
                        groupedThreads.map(([groupLabel, items]) => (
                            <div className="historyGroup" key={groupLabel}>
                                <div className="historyGroupLabel">{groupLabel}</div>
                                <ul className="history">
                                    {items.map((thread) => {
                                        const isEditing = editingId === thread.threadId;
                                        const isConfirming = confirmDeleteId === thread.threadId;
                                        const isActive = thread.threadId === currThreadId;

                                        return (
                                            <li
                                                key={thread.threadId}
                                                onClick={() => changeThread(thread.threadId)}
                                                className={isActive ? "highlighted" : ""}
                                            >
                                                {isEditing ? (
                                                    <div
                                                        className="renameRow"
                                                        onClick={(e) => e.stopPropagation()}
                                                    >
                                                        <input
                                                            type="text"
                                                            className="renameInput"
                                                            value={editingTitle}
                                                            maxLength={120}
                                                            autoFocus
                                                            onChange={(e) =>
                                                                setEditingTitle(e.target.value)
                                                            }
                                                            onKeyDown={(e) => {
                                                                if (e.key === "Enter") {
                                                                    saveRename(e, thread.threadId);
                                                                } else if (e.key === "Escape") {
                                                                    cancelRename(e);
                                                                }
                                                            }}
                                                        />
                                                        <button
                                                            type="button"
                                                            className="threadActionBtn confirm"
                                                            title="Save title"
                                                            aria-label="Save title"
                                                            onClick={(e) =>
                                                                saveRename(e, thread.threadId)
                                                            }
                                                        >
                                                            <i className="fa-solid fa-check"></i>
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="threadActionBtn"
                                                            title="Cancel rename"
                                                            aria-label="Cancel rename"
                                                            onClick={cancelRename}
                                                        >
                                                            <i className="fa-solid fa-xmark"></i>
                                                        </button>
                                                    </div>
                                                ) : (
                                                    <>
                                                        <span
                                                            className="threadTitle"
                                                            title={thread.title}
                                                        >
                                                            {thread.title}
                                                        </span>
                                                        <div className="threadActions">
                                                            {isConfirming ? (
                                                                <>
                                                                    <button
                                                                        type="button"
                                                                        className="threadActionBtn danger"
                                                                        title="Confirm delete"
                                                                        aria-label="Confirm delete"
                                                                        onClick={(e) =>
                                                                            deleteThread(
                                                                                e,
                                                                                thread.threadId
                                                                            )
                                                                        }
                                                                    >
                                                                        <i className="fa-solid fa-check"></i>
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        className="threadActionBtn"
                                                                        title="Cancel delete"
                                                                        aria-label="Cancel delete"
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            setConfirmDeleteId(null);
                                                                        }}
                                                                    >
                                                                        <i className="fa-solid fa-xmark"></i>
                                                                    </button>
                                                                </>
                                                            ) : (
                                                                <>
                                                                    <button
                                                                        type="button"
                                                                        className="threadActionBtn"
                                                                        title="Rename conversation"
                                                                        aria-label="Rename conversation"
                                                                        onClick={(e) =>
                                                                            startRename(e, thread)
                                                                        }
                                                                    >
                                                                        <i className="fa-solid fa-pen"></i>
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        className="threadActionBtn danger"
                                                                        title="Delete conversation"
                                                                        aria-label="Delete conversation"
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            setEditingId(null);
                                                                            setConfirmDeleteId(
                                                                                thread.threadId
                                                                            );
                                                                        }}
                                                                    >
                                                                        <i className="fa-solid fa-trash"></i>
                                                                    </button>
                                                                </>
                                                            )}
                                                        </div>
                                                    </>
                                                )}
                                            </li>
                                        );
                                    })}
                                </ul>
                            </div>
                        ))
                    )}
                </div>

                <div className="sidebarFooter">
                    <div className="userSummary">
                        <div className="userAvatarSmall">
                            {(user?.name?.[0] || "U").toUpperCase()}
                        </div>
                        <div className="userDetails">
                            <span className="userName">{user?.name}</span>
                            <span className="userEmail">{user?.email}</span>
                        </div>
                    </div>
                    <button
                        type="button"
                        className="logoutFooterBtn"
                        onClick={logout}
                        title="Log out"
                        aria-label="Log out"
                    >
                        <i className="fa-solid fa-arrow-right-from-bracket"></i>
                    </button>
                </div>
            </aside>
        </>
    );
}

export default Sidebar;
