"use client";

import { useState } from "react";
import { X } from "lucide-react";
import {
  CATEGORY_OPTIONS,
  CONDITION_OPTIONS,
  ToolCategory,
  ToolCondition,
  getErrorMessage,
} from "@/lib/tool-meta";

export interface ToolFormValues {
  name: string;
  category: ToolCategory;
  condition: ToolCondition;
  description: string;
}

export function ToolFormModal({
  title,
  submitLabel,
  initialValues,
  onSubmit,
  onClose,
}: {
  title: string;
  submitLabel: string;
  initialValues?: ToolFormValues;
  onSubmit: (values: ToolFormValues) => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState(initialValues?.name ?? "");
  const [category, setCategory] = useState<ToolCategory>(
    initialValues?.category ?? "power-tools"
  );
  const [condition, setCondition] = useState<ToolCondition>(
    initialValues?.condition ?? "good"
  );
  const [description, setDescription] = useState(
    initialValues?.description ?? ""
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await onSubmit({ name, category, condition, description });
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
      aria-label={title}
    >
      <div className="w-full max-w-md rounded-2xl border border-[#e7e5df] bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold tracking-tight text-[#1c1b18]">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-lg p-1.5 text-[#5f5d56] transition hover:bg-[#f3f1eb] hover:text-[#1c1b18]"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="tool-name"
              className="block text-xs font-medium text-[#1c1b18]"
            >
              Tool name
            </label>
            <input
              id="tool-name"
              type="text"
              required
              minLength={2}
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. DeWalt Cordless Drill"
              className="mt-1.5 w-full rounded-lg border border-[#e7e5df] bg-white px-3 py-2 text-sm text-[#1c1b18] outline-none transition focus:border-[#1f513b]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="tool-category"
                className="block text-xs font-medium text-[#1c1b18]"
              >
                Category
              </label>
              <select
                id="tool-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as ToolCategory)}
                className="mt-1.5 w-full rounded-lg border border-[#e7e5df] bg-white px-3 py-2 text-sm text-[#1c1b18] outline-none transition focus:border-[#1f513b]"
              >
                {CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="tool-condition"
                className="block text-xs font-medium text-[#1c1b18]"
              >
                Condition
              </label>
              <select
                id="tool-condition"
                value={condition}
                onChange={(e) => setCondition(e.target.value as ToolCondition)}
                className="mt-1.5 w-full rounded-lg border border-[#e7e5df] bg-white px-3 py-2 text-sm text-[#1c1b18] outline-none transition focus:border-[#1f513b]"
              >
                {CONDITION_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="tool-description"
              className="block text-xs font-medium text-[#1c1b18]"
            >
              Short description
            </label>
            <textarea
              id="tool-description"
              required
              minLength={5}
              maxLength={280}
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Include key details (bits included, pickup notes, battery charged, etc.)"
              className="mt-1.5 w-full resize-none rounded-lg border border-[#e7e5df] bg-white px-3 py-2 text-sm text-[#1c1b18] outline-none transition focus:border-[#1f513b]"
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
              {submitting ? "Saving..." : submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
