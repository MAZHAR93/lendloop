"use client";

import { useConvexAuth, useMutation, useQuery } from "convex/react";
import {
  Check,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import {
  CATEGORY_OPTIONS,
  ToolCategory,
  ToolCondition,
  getCategoryLabel,
  getConditionLabel,
  getErrorMessage,
} from "@/lib/tool-meta";
import { AdminPanel } from "./AdminPanel";
import { BorrowRequestModal } from "./BorrowRequestModal";
import {
  AutomationNote,
  AvailabilityBadge,
  StatusPill,
  TrustedLenderBadge,
} from "./StatusBadges";
import { ToolFormModal, ToolFormValues } from "./ToolFormModal";

type TabId =
  | "all-tools"
  | "my-listings"
  | "my-requests"
  | "incoming"
  | "admin";

export function LendLoopWorkspace() {
  const { isAuthenticated, isLoading: authLoading } = useConvexAuth();
  const syncCurrentUser = useMutation(api.users.syncCurrentUser);
  const syncedRef = useRef(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [synced, setSynced] = useState(false);

  useEffect(() => {
    if (!isAuthenticated) {
      syncedRef.current = false;
      return;
    }
    if (syncedRef.current) return;
    syncedRef.current = true;
    void syncCurrentUser()
      .then(() => {
        setSynced(true);
        setSyncError(null);
      })
      .catch((err) => {
        syncedRef.current = false;
        setSyncError(getErrorMessage(err));
      });
  }, [isAuthenticated, syncCurrentUser]);

  const isSynced = isAuthenticated && synced;
  const me = useQuery(api.users.getMe, isSynced ? {} : "skip");
  const [activeTab, setActiveTab] = useState<TabId>("all-tools");
  const [categoryFilter, setCategoryFilter] = useState<ToolCategory | "all">(
    "all"
  );
  const [searchTerm, setSearchTerm] = useState("");
  const [toast, setToast] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [editingTool, setEditingTool] = useState<{
    _id: Id<"tools">;
    values: ToolFormValues;
  } | null>(null);
  const [borrowTarget, setBorrowTarget] = useState<{
    _id: Id<"tools">;
    name: string;
    ownerName: string;
  } | null>(null);

  const ready = isSynced && me !== undefined && me !== null;
  const currentTab: TabId =
    activeTab === "admin" && me?.role !== "admin" ? "all-tools" : activeTab;

  const allTools = useQuery(
    api.tools.listAllTools,
    ready
      ? categoryFilter === "all"
        ? {}
        : { category: categoryFilter }
      : "skip"
  );
  const myListings = useQuery(api.tools.listMyListings, ready ? {} : "skip");
  const myRequests = useQuery(api.requests.listMyRequests, ready ? {} : "skip");
  const incomingRequests = useQuery(
    api.requests.listIncomingRequests,
    ready ? {} : "skip"
  );

  const createTool = useMutation(api.tools.createTool);
  const updateTool = useMutation(api.tools.updateTool);
  const deleteTool = useMutation(api.tools.deleteTool);
  const createRequest = useMutation(api.requests.createRequest);
  const cancelRequest = useMutation(api.requests.cancelRequest);
  const approveRequest = useMutation(api.requests.approveRequest);
  const declineRequest = useMutation(api.requests.declineRequest);
  const markReturned = useMutation(api.loans.markReturned);

  const filteredTools = useMemo(() => {
    if (!allTools) return undefined;
    const q = searchTerm.trim().toLowerCase();
    if (!q) return allTools;
    return allTools.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.ownerName.toLowerCase().includes(q)
    );
  }, [allTools, searchTerm]);

  const pendingIncomingCount = useMemo(
    () =>
      incomingRequests?.filter((r) => r.status === "pending").length ?? 0,
    [incomingRequests]
  );

  async function runAction(fn: () => Promise<void>, okText: string) {
    setToast(null);
    try {
      await fn();
      setToast({ kind: "ok", text: okText });
    } catch (err) {
      setToast({ kind: "error", text: getErrorMessage(err) });
    }
  }

  if (authLoading || (!syncError && !ready)) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="h-8 w-56 animate-pulse rounded-lg bg-[#ece9e1]" />
        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-44 animate-pulse rounded-2xl border border-[#e7e5df] bg-white"
            />
          ))}
        </div>
      </div>
    );
  }

  if (syncError) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20">
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
          <div className="flex items-center gap-2 font-semibold">
            <ShieldAlert className="h-4 w-4" />
            Unable to connect your profile to Convex
          </div>
          <p className="mt-2">{syncError}</p>
          <p className="mt-3 text-xs text-red-700">
            Double-check that the Clerk Convex JWT template is enabled and{" "}
            <code>CLERK_JWT_ISSUER_DOMAIN</code> is configured in Convex.
          </p>
        </div>
      </div>
    );
  }

  const tabs: { id: TabId; label: string; count?: number }[] = [
    { id: "all-tools", label: "All tools" },
    { id: "my-listings", label: "My listings", count: myListings?.length },
    { id: "my-requests", label: "My requests", count: myRequests?.length },
    {
      id: "incoming",
      label: "Incoming requests",
      count: pendingIncomingCount > 0 ? pendingIncomingCount : undefined,
    },
  ];
  if (me?.role === "admin") {
    tabs.push({ id: "admin", label: "Admin" });
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      {/* Header row */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-[#1c1b18]">
              Neighborhood board
            </h1>
            {me?.role === "admin" && (
              <span className="rounded-full bg-[#1c1b18] px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-white">
                Admin
              </span>
            )}
            {me?.isTrustedLender && <TrustedLenderBadge />}
          </div>
          <p className="mt-1 text-sm text-[#5f5d56]">
            Signed in as {me?.name} · borrow tools or share what&apos;s sitting
            idle.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setCreateModalOpen(true)}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#1f513b] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#18412f]"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          List a tool
        </button>
      </div>

      {/* Feedback banner */}
      {toast && (
        <div
          className={`mt-5 flex items-center justify-between rounded-xl border px-4 py-3 text-sm ${
            toast.kind === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-red-200 bg-red-50 text-red-800"
          }`}
        >
          <span>{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="cursor-pointer rounded p-1 opacity-70 hover:opacity-100"
            aria-label="Dismiss message"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Tabs */}
      <div className="mt-7 border-b border-[#e7e5df]">
        <div className="-mb-px flex gap-6 overflow-x-auto">
          {tabs.map((tab) => {
            const isActive = currentTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex shrink-0 cursor-pointer items-center gap-2 border-b-2 pb-3 text-sm font-medium transition ${
                  isActive
                    ? "border-[#1f513b] text-[#1c1b18]"
                    : "border-transparent text-[#5f5d56] hover:text-[#1c1b18]"
                }`}
              >
                {tab.label}
                {typeof tab.count === "number" && tab.count > 0 && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      tab.id === "incoming"
                        ? "bg-[#1f513b] text-white"
                        : "bg-[#f3f1eb] text-[#5f5d56]"
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab content */}
      <div className="mt-6">
        {currentTab === "all-tools" && (
          <div className="space-y-5">
            {/* Filters */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setCategoryFilter("all")}
                  className={`cursor-pointer rounded-full px-3 py-1.5 text-xs font-medium transition ${
                    categoryFilter === "all"
                      ? "bg-[#1c1b18] text-white"
                      : "border border-[#e7e5df] bg-white text-[#5f5d56] hover:bg-[#f3f1eb]"
                  }`}
                >
                  All categories
                </button>
                {CATEGORY_OPTIONS.map((cat) => (
                  <button
                    key={cat.value}
                    type="button"
                    onClick={() => setCategoryFilter(cat.value)}
                    className={`cursor-pointer rounded-full px-3 py-1.5 text-xs font-medium transition ${
                      categoryFilter === cat.value
                        ? "bg-[#1c1b18] text-white"
                        : "border border-[#e7e5df] bg-white text-[#5f5d56] hover:bg-[#f3f1eb]"
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-64">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#5f5d56]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search tools..."
                  className="w-full rounded-lg border border-[#e7e5df] bg-white py-2 pr-3 pl-9 text-sm text-[#1c1b18] outline-none focus:border-[#1f513b]"
                />
              </div>
            </div>

            {filteredTools === undefined ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-48 animate-pulse rounded-2xl border border-[#e7e5df] bg-white"
                  />
                ))}
              </div>
            ) : filteredTools.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#d8d4c9] bg-white px-6 py-14 text-center">
                <p className="text-sm font-medium text-[#1c1b18]">
                  No tools match this filter.
                </p>
                <p className="mt-1 text-sm text-[#5f5d56]">
                  Try another category or list a tool of your own.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {filteredTools.map((tool) => (
                  <article
                    key={tool._id}
                    className="flex flex-col justify-between rounded-2xl border border-[#e7e5df] bg-white p-5 transition hover:border-[#cfcabc]"
                  >
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="rounded-full bg-[#f3f1eb] px-2.5 py-0.5 text-[11px] font-medium text-[#5f5d56]">
                          {getCategoryLabel(tool.category)}
                        </span>
                        <AvailabilityBadge
                          isAvailable={tool.isAvailable}
                          returnDate={tool.activeLoanReturnDate}
                        />
                      </div>

                      <h3 className="mt-3 text-base font-semibold tracking-tight text-[#1c1b18]">
                        {tool.name}
                      </h3>
                      <p className="mt-1.5 text-sm leading-relaxed text-[#5f5d56]">
                        {tool.description}
                      </p>
                    </div>

                    <div className="mt-5 border-t border-[#f3f1eb] pt-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5f5d56]">
                        <span className="inline-flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-[#1c1b18]">
                            {tool.isMine ? "Listed by you" : tool.ownerName}
                          </span>
                          {tool.ownerIsTrustedLender && <TrustedLenderBadge />}
                        </span>
                        <span>Condition: {getConditionLabel(tool.condition)}</span>
                      </div>

                      {!tool.isMine && (
                        <button
                          type="button"
                          onClick={() =>
                            setBorrowTarget({
                              _id: tool._id,
                              name: tool.name,
                              ownerName: tool.ownerName,
                            })
                          }
                          className="mt-3 w-full cursor-pointer rounded-lg border border-[#1f513b] bg-white px-3 py-2 text-sm font-medium text-[#1f513b] transition hover:bg-[#ecf4ef]"
                        >
                          Request to borrow
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {currentTab === "my-listings" && (
          <div className="space-y-4">
            {myListings === undefined ? (
              <div className="h-32 animate-pulse rounded-2xl bg-white" />
            ) : myListings.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#d8d4c9] bg-white px-6 py-14 text-center">
                <p className="text-sm font-medium text-[#1c1b18]">
                  You haven&apos;t listed any tools yet.
                </p>
                <button
                  type="button"
                  onClick={() => setCreateModalOpen(true)}
                  className="mt-4 inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#1f513b] px-4 py-2 text-sm font-medium text-white hover:bg-[#18412f]"
                >
                  <Plus className="h-4 w-4" />
                  List your first tool
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {myListings.map((tool) => (
                  <article
                    key={tool._id}
                    className="rounded-2xl border border-[#e7e5df] bg-white p-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="rounded-full bg-[#f3f1eb] px-2.5 py-0.5 text-[11px] font-medium text-[#5f5d56]">
                        {getCategoryLabel(tool.category)} ·{" "}
                        {getConditionLabel(tool.condition)}
                      </span>
                      <AvailabilityBadge isAvailable={tool.isAvailable} />
                    </div>
                    <h3 className="mt-3 text-base font-semibold text-[#1c1b18]">
                      {tool.name}
                    </h3>
                    <p className="mt-1 text-sm text-[#5f5d56]">
                      {tool.description}
                    </p>
                    {tool.pendingRequestsCount > 0 && (
                      <p className="mt-2 text-xs font-medium text-[#1f513b]">
                        {tool.pendingRequestsCount} pending request
                        {tool.pendingRequestsCount > 1 ? "s" : ""}
                      </p>
                    )}

                    <div className="mt-4 flex items-center gap-2 border-t border-[#f3f1eb] pt-4">
                      <button
                        type="button"
                        onClick={() =>
                          setEditingTool({
                            _id: tool._id,
                            values: {
                              name: tool.name,
                              category: tool.category as ToolCategory,
                              condition: tool.condition as ToolCondition,
                              description: tool.description,
                            },
                          })
                        }
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#e7e5df] px-3 py-1.5 text-xs font-medium text-[#1c1b18] transition hover:bg-[#f3f1eb]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (
                            window.confirm(
                              `Delete "${tool.name}" from your listings?`
                            )
                          ) {
                            void runAction(async () => {
                              await deleteTool({ toolId: tool._id });
                            }, `Deleted "${tool.name}".`);
                          }
                        }}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 transition hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {currentTab === "my-requests" && (
          <div className="space-y-3">
            {myRequests === undefined ? (
              <div className="h-32 animate-pulse rounded-2xl bg-white" />
            ) : myRequests.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#d8d4c9] bg-white px-6 py-14 text-center text-sm text-[#5f5d56]">
                You haven&apos;t requested any tools yet.
              </div>
            ) : (
              myRequests.map((req) => (
                <article
                  key={req._id}
                  className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-[#e7e5df] bg-white p-5"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold text-[#1c1b18]">
                        {req.toolName}
                      </h3>
                      <StatusPill status={req.status} />
                      {req.loan && (
                        <StatusPill
                          status={
                            req.loan.isOverdue ? "overdue" : req.loan.status
                          }
                        />
                      )}
                    </div>
                    <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#5f5d56]">
                      <span>Lender: {req.ownerName}</span>
                      {req.ownerIsTrustedLender && <TrustedLenderBadge />}
                      <span className="font-mono">
                        {req.startDate} to {req.endDate}
                      </span>
                    </p>
                    {req.note && (
                      <p className="mt-2 text-sm text-[#5f5d56]">
                        &ldquo;{req.note}&rdquo;
                      </p>
                    )}
                    <AutomationNote
                      summary={req.lastAutomationSummary}
                      timestampMs={req.lastAutomationAt}
                      lastReminderSentAt={req.loan?.lastReminderSentAt}
                    />
                  </div>

                  {req.status === "pending" && (
                    <button
                      type="button"
                      onClick={() =>
                        void runAction(async () => {
                          await cancelRequest({ requestId: req._id });
                        }, "Request cancelled.")
                      }
                      className="cursor-pointer rounded-lg border border-[#e7e5df] px-3 py-1.5 text-xs font-medium text-[#5f5d56] transition hover:bg-[#f3f1eb]"
                    >
                      Cancel
                    </button>
                  )}
                </article>
              ))
            )}
          </div>
        )}

        {currentTab === "incoming" && (
          <div className="space-y-3">
            {incomingRequests === undefined ? (
              <div className="h-32 animate-pulse rounded-2xl bg-white" />
            ) : incomingRequests.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#d8d4c9] bg-white px-6 py-14 text-center text-sm text-[#5f5d56]">
                No incoming borrow requests yet.
              </div>
            ) : (
              incomingRequests.map((req) => (
                <article
                  key={req._id}
                  className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-[#e7e5df] bg-white p-5"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold text-[#1c1b18]">
                        {req.toolName}
                      </h3>
                      <StatusPill status={req.status} />
                      {req.loan && (
                        <StatusPill
                          status={
                            req.loan.isOverdue ? "overdue" : req.loan.status
                          }
                        />
                      )}
                    </div>
                    <p className="mt-1 text-xs text-[#5f5d56]">
                      Requested by{" "}
                      <span className="font-medium text-[#1c1b18]">
                        {req.borrowerName}
                      </span>{" "}
                      ·{" "}
                      <span className="font-mono">
                        {req.startDate} to {req.endDate}
                      </span>
                    </p>
                    {req.note && (
                      <p className="mt-2 text-sm text-[#5f5d56]">
                        &ldquo;{req.note}&rdquo;
                      </p>
                    )}
                    <AutomationNote
                      summary={req.lastAutomationSummary}
                      timestampMs={req.lastAutomationAt}
                      lastReminderSentAt={req.loan?.lastReminderSentAt}
                    />
                  </div>

                  <div className="flex items-center gap-2">
                    {req.status === "pending" && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            void runAction(async () => {
                              await approveRequest({ requestId: req._id });
                            }, "Request approved. Notification queued.")
                          }
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[#1f513b] px-3 py-1.5 text-xs font-medium text-white transition hover:bg-[#18412f]"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void runAction(async () => {
                              await declineRequest({ requestId: req._id });
                            }, "Request declined. Notification queued.")
                          }
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#e7e5df] px-3 py-1.5 text-xs font-medium text-[#5f5d56] transition hover:bg-[#f3f1eb]"
                        >
                          <X className="h-3.5 w-3.5" />
                          Decline
                        </button>
                      </>
                    )}

                    {req.loan?.status === "active" && (
                      <button
                        type="button"
                        onClick={() =>
                          void runAction(async () => {
                            await markReturned({ loanId: req.loan!._id });
                          }, "Loan marked as returned.")
                        }
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#1f513b] px-3 py-1.5 text-xs font-medium text-[#1f513b] transition hover:bg-[#ecf4ef]"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Mark returned
                      </button>
                    )}
                  </div>
                </article>
              ))
            )}
          </div>
        )}

        {currentTab === "admin" && me?.role === "admin" && <AdminPanel />}
      </div>

      {/* Modals */}
      {createModalOpen && (
        <ToolFormModal
          title="List a tool"
          submitLabel="Publish tool"
          onClose={() => setCreateModalOpen(false)}
          onSubmit={async (values) => {
            await createTool(values);
            setToast({ kind: "ok", text: `Listed "${values.name}".` });
          }}
        />
      )}

      {editingTool && (
        <ToolFormModal
          title="Edit listing"
          submitLabel="Save changes"
          initialValues={editingTool.values}
          onClose={() => setEditingTool(null)}
          onSubmit={async (values) => {
            await updateTool({ toolId: editingTool._id, ...values });
            setToast({ kind: "ok", text: `Updated "${values.name}".` });
          }}
        />
      )}

      {borrowTarget && (
        <BorrowRequestModal
          toolName={borrowTarget.name}
          ownerName={borrowTarget.ownerName}
          onClose={() => setBorrowTarget(null)}
          onSubmit={async (values) => {
            await createRequest({ toolId: borrowTarget._id, ...values });
            setToast({
              kind: "ok",
              text: `Borrow request sent for "${borrowTarget.name}".`,
            });
            setActiveTab("my-requests");
          }}
        />
      )}
    </div>
  );
}
