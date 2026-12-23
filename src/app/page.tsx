import { Show, SignInButton } from "@clerk/nextjs";
import { ArrowRight, Bell, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { Navbar } from "@/components/Navbar";
import { PublicToolBoard } from "@/components/PublicToolBoard";

export default function HomePage() {
  return (
    <div className="min-h-screen flex flex-col bg-[#faf9f6]">
      <Navbar />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-14 sm:px-6 sm:py-20">
        {/* Hero */}
        <section className="max-w-2xl">
          <p className="inline-flex items-center gap-1.5 rounded-full border border-[#d9e7de] bg-[#ecf4ef] px-3 py-1 text-xs font-medium text-[#1f513b]">
            Neighborhood tool library
          </p>
          <h1 className="mt-4 text-4xl font-semibold tracking-tight text-[#1c1b18] sm:text-5xl">
            Borrow what you need.
            <br />
            Lend what you don&apos;t.
          </h1>
          <p className="mt-4 text-base leading-relaxed text-[#5f5d56]">
            LendLoop connects neighbors to share drills, ladders, garden gear,
            and kitchen appliances—backed by automated request notifications and
            overdue reminders.
          </p>

          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Suspense
              fallback={
                <div className="h-11 w-52 animate-pulse rounded-lg bg-[#ece9e1]" />
              }
            >
              <Show when="signed-out">
                <SignInButton forceRedirectUrl="/app">
                  <button
                    type="button"
                    className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[#1f513b] px-5 py-2.5 text-sm font-medium text-white transition hover:bg-[#18412f]"
                  >
                    Sign in to lend or borrow
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </SignInButton>
              </Show>
              <Show when="signed-in">
                <Link
                  href="/app"
                  className="inline-flex items-center gap-2 rounded-lg bg-[#1f513b] px-5 py-2.5 text-sm font-medium text-white transition hover:bg-[#18412f]"
                >
                  Open LendLoop board
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </Show>
            </Suspense>
          </div>
        </section>

        {/* Public read-only tool list */}
        <section className="mt-14 border-t border-[#e7e5df] pt-10">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold tracking-tight text-[#1c1b18]">
                Available tools nearby
              </h2>
              <p className="mt-1 text-sm text-[#5f5d56]">
                Read-only preview showing tool name and category only.
              </p>
            </div>
          </div>

          <PublicToolBoard />
        </section>
      </main>

      <footer className="border-t border-[#e7e5df] bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-6 text-xs text-[#5f5d56] sm:px-6">
          <span className="font-medium text-[#1c1b18]">LendLoop</span>
          <div className="flex flex-wrap items-center gap-5">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-[#1f513b]" />
              Backend-enforced RBAC
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Bell className="h-3.5 w-3.5 text-[#1f513b]" />
              HMAC-signed n8n automation
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
