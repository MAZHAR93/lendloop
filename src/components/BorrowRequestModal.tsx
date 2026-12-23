"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { getErrorMessage, todayLocalDateString } from "@/lib/tool-meta";

export function BorrowRequestModal({
  toolName,
  ownerName,
  onSubmit,
  onClose,
}: {
  toolName: string;
  ownerName: string;
  onSubmit: (values: {
    startDate: string;
    endDate: string;
    note?: string;
  }) => Promise<void>;
  onClose: () => void;
}) {
  const today = todayLocalDateString();
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await onSubmit({
        startDate,
        endDate,
        note: note.trim() ? note.trim() : undefined,
      });
      onClose();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={`Request to borrow ${toolName}`}
    >
      <div className="w-full max-w-md rounded-2xl border border-[#e7e5df] bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-[#1c1b18]">
              Request to borrow
            </h2>
            <p className="mt-0.5 text-sm text-[#5f5d56]">
              {toolName} · lent by {ownerName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-lg p-1.5 text-[#5f5d56] transition hover:bg-[#f3f1eb]"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="borrow-start"
                className="block text-xs font-medium text-[#1c1b18]"
              >
                Start date
              </label>
              <input
                id="borrow-start"
                type="date"
                required
                min={today}
                value={startDate}
                onChange={(e) => {
                  const next = e.target.value;
                  setStartDate(next);
                  if (endDate < next) setEndDate(next);
                }}
                className="mt-1.5 w-full rounded-lg border border-[#e7e5df] px-3 py-2 text-sm text-[#1c1b18] outline-none focus:border-[#1f513b]"
              />
            </div>

            <div>
              <label
                htmlFor="borrow-end"
                className="block text-xs font-medium text-[#1c1b18]"
              >
                Return date
              </label>
              <input
                id="borrow-end"
                type="date"
                required
                min={startDate}
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[#e7e5df] px-3 py-2 text-sm text-[#1c1b18] outline-none focus:border-[#1f513b]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="borrow-note"
              className="block text-xs font-medium text-[#1c1b18]"
            >
              Note to lender (optional)
            </label>
            <textarea
              id="borrow-note"
              maxLength={240}
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Putting up shelves on Saturday morning."
              className="mt-1.5 w-full resize-none rounded-lg border border-[#e7e5df] px-3 py-2 text-sm text-[#1c1b18] outline-none focus:border-[#1f513b]"
            />
          </div>

          {error && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer rounded-lg border border-[#e7e5df] px-4 py-2 text-sm font-medium text-[#5f5d56] transition hover:bg-[#f3f1eb]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="cursor-pointer rounded-lg bg-[#1f513b] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#18412f] disabled:opacity-60"
            >
              {submitting ? "Sending..." : "Send request"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
