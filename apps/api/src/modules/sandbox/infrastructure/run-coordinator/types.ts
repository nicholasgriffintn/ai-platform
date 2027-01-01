import type { SandboxRunEvent, SandboxRunInstruction } from "@ngriffin_uk/polychat-schemas";

export interface CoordinatorEventEnvelope {
  index: number;
  event: SandboxRunEvent;
  recordedAt: string;
}

export interface CoordinatorInstructionEnvelope {
  index: number;
  instruction: SandboxRunInstruction;
  recordedAt: string;
}
