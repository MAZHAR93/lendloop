import { SignUp } from "@clerk/nextjs";
import { Suspense } from "react";
import { Navbar } from "@/components/Navbar";

export default function SignUpPage() {
  return (
    <div className="min-h-screen bg-[#faf9f6]">
      <Navbar showWorkspaceLink={false} />
      <main className="flex justify-center px-4 py-14">
        <Suspense
          fallback={
            <div className="h-96 w-full max-w-md animate-pulse rounded-2xl bg-white" />
          }
        >
          <SignUp forceRedirectUrl="/app" />
        </Suspense>
      </main>
    </div>
  );
}
