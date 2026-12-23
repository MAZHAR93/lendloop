"use client";

import { useQuery } from "convex/react";
import { Lock, Wrench } from "lucide-react";
import { api } from "../../convex/_generated/api";
import { getCategoryLabel } from "@/lib/tool-meta";

export function PublicToolBoard() {
  const tools = useQuery(api.tools.listPublicAvailableTools);

  if (tools === undefined) {
    return (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, idx) => (
          <div
            key={idx}
            className="h-24 animate-pulse rounded-xl border border-[#e7e5df] bg-white"
          />
        ))}
      </div>
    );
  }

  if (tools.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-[#d8d4c9] bg-white px-6 py-14 text-center">
        <Wrench className="mx-auto h-7 w-7 text-[#5f5d56]" aria-hidden="true" />
        <p className="mt-3 text-sm font-medium text-[#1c1b18]">
          No tools are currently listed as available.
        </p>
        <p className="mt-1 text-sm text-[#5f5d56]">
          Sign in to list the first tool in your neighborhood.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {tools.map((tool) => (
          <article
            key={tool._id}
            className="flex flex-col justify-between rounded-xl border border-[#e7e5df] bg-white p-5 transition hover:border-[#cfcabc]"
          >
            <h3 className="text-base font-medium tracking-tight text-[#1c1b18]">
              {tool.name}
            </h3>
            <div className="mt-3 flex items-center justify-between gap-2">
              <span className="inline-flex items-center rounded-full bg-[#f3f1eb] px-2.5 py-0.5 text-xs font-medium text-[#5f5d56]">
                {getCategoryLabel(tool.category)}
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1f513b]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#1f513b]" />
                Available
              </span>
            </div>
          </article>
        ))}
      </div>

      <p className="flex items-center gap-1.5 text-xs text-[#5f5d56]">
        <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Privacy-first view: only tool names and categories are shared publicly.
        Owner details, condition, and borrow dates require sign-in.
      </p>
    </div>
  );
}
