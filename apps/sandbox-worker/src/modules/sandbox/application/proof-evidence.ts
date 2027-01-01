import {
  SANDBOX_RUN_PROOF_MAX_CHANGED_FILES,
  type SandboxDeliveryPolicy,
  type SandboxRunEnvironmentEvidence,
  type SandboxRunProofEvidence,
  type SandboxRunServiceEvidence,
} from "@ngriffin_uk/polychat-schemas";

export function buildProofEvidence(params: {
  baseRevision?: string;
  headRevision?: string;
  changedFiles: string[];
  validation?: SandboxRunProofEvidence["validation"];
  environment?: SandboxRunEnvironmentEvidence;
  services?: SandboxRunServiceEvidence[];
  deliveryPolicy?: SandboxDeliveryPolicy;
  branch?: string;
  commit?: string;
  pullRequestUrl?: string;
  residualRisks?: string[];
  incompleteWork?: string[];
}): SandboxRunProofEvidence {
  return {
    repository: {
      baseRevision: params.baseRevision,
      headRevision: params.headRevision,
    },
    changedFileCount: params.changedFiles.length,
    changedFiles: params.changedFiles.slice(0, SANDBOX_RUN_PROOF_MAX_CHANGED_FILES),
    validation: params.validation,
    environment: params.environment,
    services: params.services,
    delivery: {
      policy: params.deliveryPolicy,
      branch: params.branch,
      commit: params.commit,
      pullRequestUrl: params.pullRequestUrl,
    },
    residualRisks: params.residualRisks,
    incompleteWork: params.incompleteWork,
  };
}
