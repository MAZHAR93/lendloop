import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { LendLoopWorkspace } from "@/components/LendLoopWorkspace";
import { Navbar } from "@/components/Navbar";

async function WorkspaceAuthGate() {
  const { userId } = await auth();
  if (!userId) {
    redirect("/sign-in");
  }
  return <LendLoopWorkspace />;
}

function WorkspaceSkeleton() {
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

export default function WorkspacePage() {
  return (
    <div className="min-h-screen bg-[#faf9f6]">
      <Navbar showWorkspaceLink={false} />
      <main>
        <Suspense fallback={<WorkspaceSkeleton />}>
          <WorkspaceAuthGate />
        </Suspense>
      </main>
    </div>
  );
}
