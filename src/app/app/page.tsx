import { LendLoopWorkspace } from "@/components/LendLoopWorkspace";
import { Navbar } from "@/components/Navbar";

export default function WorkspacePage() {
  return (
    <div className="min-h-screen bg-[#faf9f6]">
      <Navbar showWorkspaceLink={false} />
      <main>
        <LendLoopWorkspace />
      </main>
    </div>
  );
}
