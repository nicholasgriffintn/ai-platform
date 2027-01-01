import { SandboxView as ControlledSandboxView } from "@ngriffin_uk/polychat-component-content";
import { submitSandboxRunInstruction } from "@ngriffin_uk/polychat-library-client";
import { useMutationAction } from "@ngriffin_uk/polychat-library-react";
import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { toast } from "sonner";

interface SandboxViewProps {
  type: string;
  data: Record<string, unknown>;
}

export function SandboxView({ type, data }: SandboxViewProps) {
  const { run } = useMutationAction();

  return (
    <ControlledSandboxView
      type={type}
      data={data}
      onResolveApproval={({ runId, approvalId, command, approvalStatus }) =>
        run("Failed to resolve command approval", async () => {
          await submitSandboxRunInstruction({
            runId,
            kind: "approval_response",
            idempotencyKey: generateId(),
            requestId: approvalId,
            command,
            approvalStatus,
          });
          toast.success(approvalStatus === "approved" ? "Command approved" : "Command rejected");
        })
      }
    />
  );
}
