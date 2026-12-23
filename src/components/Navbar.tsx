import { Show, SignInButton, UserButton } from "@clerk/nextjs";
import { Repeat2 } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

export function Navbar({ showWorkspaceLink = true }: { showWorkspaceLink?: boolean }) {
  return (
    <header className="sticky top-0 z-30 border-b border-[#e7e5df] bg-[#faf9f6]/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link
          href="/"
          className="inline-flex items-center gap-2.5 font-semibold tracking-tight text-[#1c1b18]"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1f513b] text-white">
            <Repeat2 className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="text-[17px]">LendLoop</span>
        </Link>

        <nav className="flex items-center gap-3">
          <Suspense
            fallback={
              <div className="h-9 w-28 animate-pulse rounded-lg bg-[#f3f1eb]" />
            }
          >
            <Show when="signed-out">
              <SignInButton forceRedirectUrl="/app">
                <button
                  type="button"
                  className="cursor-pointer rounded-lg bg-[#1f513b] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#18412f]"
                >
                  Sign in to lend or borrow
                </button>
              </SignInButton>
            </Show>
            <Show when="signed-in">
              {showWorkspaceLink && (
                <Link
                  href="/app"
                  className="rounded-lg border border-[#e7e5df] bg-white px-3.5 py-2 text-sm font-medium text-[#1c1b18] transition hover:bg-[#f3f1eb]"
                >
                  Open board
                </Link>
              )}
              <UserButton />
            </Show>
          </Suspense>
        </nav>
      </div>
    </header>
  );
}
