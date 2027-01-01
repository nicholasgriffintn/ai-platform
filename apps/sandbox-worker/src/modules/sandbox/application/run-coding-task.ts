import { redactSandboxOutput } from "@ngriffin_uk/polychat-library-sandbox";
import {
  resolveSandboxDeliveryPolicy,
  sandboxDeliveryPolicyCreatesCommit,
  type SandboxEnvironmentCacheRecord,
  type SandboxRunEnvironmentEvidence,
  type SandboxRunProofEvidence,
} from "@ngriffin_uk/polychat-schemas";
import {
  quoteShellArgument,
  truncateForModel,
  generateId,
} from "@ngriffin_uk/polychat-utility-core";

import { MAX_LOG_CHARS } from "../../../config/app";
import type {
  TaskEvent,
  TaskEventEmitter,
  TaskParams,
  TaskResult,
  TaskSecrets,
  Env,
} from "../../../types";
import { runCodingAgent } from "../infrastructure/coding-agent/agent";
import { startFileWatcher, type FileWatcher } from "../infrastructure/coding-agent/file-watcher";
import {
  runQualityGate,
  selectQualityGateCommands,
} from "../infrastructure/coding-agent/quality-gate";
import {
  execOrThrow,
  resolveGitHubRepo,
  buildSummary,
  buildCommitMessage,
  uniqueOutputLines,
  resolveAbsoluteRepoTargetDir,
} from "../infrastructure/commands";
import { prepareSandboxEnvironment } from "../infrastructure/environment-setup";
import { classifySandboxError } from "../infrastructure/errors";
import { createExecutionControl } from "../infrastructure/execution-control";
import { deliverCommitToGitHub, prepareGitHubDelivery } from "../infrastructure/github-delivery";
import { waitForInspectionWindow } from "../infrastructure/inspection-window";
import {
  applySandboxEgress,
  buildSandboxEgressPolicy,
  takeBlockedEgressRisks,
} from "../infrastructure/network-egress";
import { RunControlClient } from "../infrastructure/run-control-client";
import { ProjectServiceSupervisor } from "../infrastructure/service-supervisor";
import { buildProofEvidence } from "./proof-evidence";

export async function runCodingTask(
  params: TaskParams,
  secrets: TaskSecrets,
  env: Env,
  emitEvent?: TaskEventEmitter,
  abortSignal?: AbortSignal,
  emitTerminalEvent?: (result: TaskResult) => Promise<void>,
): Promise<TaskResult> {
  const emit = async (event: TaskEvent) => {
    if (!emitEvent) {
      return;
    }

    const nextEvent: TaskEvent = {
      ...event,
      type: event.type,
      runId: typeof event.runId === "string" ? event.runId : runId,
      timestamp: event.timestamp ?? new Date().toISOString(),
    };

    await emitEvent(nextEvent);
  };

  if (!env.POLYCHAT_API) {
    throw new Error("POLYCHAT_API service binding is required");
  }

  const runId = params.runId || generateId().slice(0, 8);
  const deliveryPolicy = resolveSandboxDeliveryPolicy(params.deliveryPolicy, params.shouldCommit);
  const shouldCommit = sandboxDeliveryPolicyCreatesCommit(deliveryPolicy);
  const sandbox = env.WORKSPACE.get(env.WORKSPACE.idFromName(runId));
  const executionLogs: string[] = [];
  const redactionSecrets = [
    params.credentialBroker.grant,
    ...Object.values(params.environmentVariables ?? {}),
  ];
  let branchName: string | undefined;
  let remoteBranchName: string | undefined;
  let baseRevision: string | undefined;
  let headRevision: string | undefined;
  let commitSha: string | undefined;
  let defaultBranch: string | undefined;
  let targetBranch: string | undefined;
  let pullRequestUrl: string | undefined;
  let deliveryIncompleteReason: string | undefined;
  let changedFiles: string[] = [];
  let validation: SandboxRunProofEvidence["validation"];
  let environmentEvidence: SandboxRunEnvironmentEvidence | undefined;
  let environmentCacheRecord: SandboxEnvironmentCacheRecord | undefined;
  let serviceSupervisor: ProjectServiceSupervisor | undefined;
  let serviceFailure: Promise<never> | undefined;
  let fileWatcher: FileWatcher | undefined;
  let environmentVariableNames: readonly string[] = [];

  const executionControl = createExecutionControl({
    runId,
    timeoutSeconds: params.timeoutSeconds,
    userToken: secrets.userToken,
    apiService: env.POLYCHAT_API,
    abortSignal,
    emitEvent,
  });
  const approvalClient = params.runId
    ? new RunControlClient({
        userToken: secrets.userToken,
        runId: params.runId,
        apiService: env.POLYCHAT_API,
      })
    : undefined;
  const checkpoint = (abortMessage: string) => executionControl.checkpoint(abortMessage);
  let repoTargetDir: string | undefined;
  const holdForInspection = async (result: TaskResult) => {
    if (
      (params.inspectionWindowSeconds ?? 0) > 0 &&
      approvalClient &&
      emitTerminalEvent &&
      repoTargetDir
    ) {
      await emitTerminalEvent(result);
      await waitForInspectionWindow({
        sandbox,
        repoTargetDir,
        controlClient: approvalClient,
        inspectionWindowSeconds: params.inspectionWindowSeconds ?? 0,
        trustLevel: params.trustLevel ?? "balanced",
        environmentVariables: params.environmentVariables,
        environmentVariableNames,
        redactionSecrets,
        emit,
        abortSignal,
      });
    }
  };

  try {
    await checkpoint("Sandbox run cancelled before task start");

    await emit({
      type: "task_started",
      task: params.task,
      repo: params.repo,
      model: params.model,
      trustLevel: params.trustLevel ?? "balanced",
      installationId: params.installationId,
      polychatUri: params.polychatApiUrl,
    });

    const task = params.task.trim();

    if (!task) {
      throw new Error("Task is required");
    }

    const taskType = params.taskType || "feature-implementation";

    const model = params.model;

    if (!model) {
      throw new Error("A sandbox model is required");
    }

    const repo = resolveGitHubRepo(params.repo, params.credentialBroker);
    const egressPolicy = (declaredHosts?: readonly string[]) =>
      buildSandboxEgressPolicy({
        trustLevel: params.trustLevel ?? "balanced",
        declaredHosts,
        directGitHubCheckout: !repo.brokered,
      });

    await applySandboxEgress({
      sandbox,
      policy: egressPolicy(),
      credentialBroker: repo.brokered ? params.credentialBroker : undefined,
    });

    await checkpoint("Sandbox run cancelled before repository clone");
    await emit({
      type: "repo_clone_started",
      repo: repo.displayName,
      installationId: params.installationId,
    });

    await execOrThrow(
      sandbox,
      `git clone --depth 1 ${quoteShellArgument(repo.checkoutUrl)} ${quoteShellArgument(repo.targetDir)}`,
      executionLogs,
    );

    await emit({
      type: "repo_clone_completed",
      repo: repo.displayName,
      targetDir: repo.targetDir,
    });

    const sandboxRootResult = await sandbox.exec("pwd");

    if (!sandboxRootResult.success) {
      throw new Error(sandboxRootResult.stderr || "Failed to resolve sandbox working directory");
    }

    const sandboxRoot = uniqueOutputLines(sandboxRootResult.stdout).at(-1);

    if (!sandboxRoot) {
      throw new Error("Failed to resolve sandbox working directory");
    }

    repoTargetDir = resolveAbsoluteRepoTargetDir(sandboxRoot, repo.targetDir);
    const baseRevisionResult = await sandbox.exec(
      `git -C ${quoteShellArgument(repoTargetDir)} rev-parse HEAD`,
    );

    if (baseRevisionResult.success) {
      baseRevision = baseRevisionResult.stdout.trim() || undefined;
      headRevision = baseRevision;
    }

    await checkpoint("Sandbox run cancelled after repository clone");

    const environmentPreparation = await prepareSandboxEnvironment({
      sandbox,
      repoTargetDir,
      userId: params.userId,
      projectId: params.projectId,
      installationId: params.installationId,
      repo: params.repo,
      setup: params.environmentSetup,
      requestedMode: params.environmentPreparationMode,
      environmentCache: params.environmentCache,
      environmentCacheGeneration: params.environmentCacheGeneration,
      environmentVariables: params.environmentVariables,
      trustLevel: params.trustLevel ?? "balanced",
      executionLogs,
      approvalClient,
      abortSignal,
      checkpoint,
      emit,
      allowNetworkHosts: (hosts) => applySandboxEgress({ sandbox, policy: egressPolicy(hosts) }),
    });

    environmentEvidence = environmentPreparation.evidence;
    environmentCacheRecord = environmentPreparation.cacheRecord;
    environmentVariableNames = environmentPreparation.environmentVariableNames ?? [];

    fileWatcher = startFileWatcher({
      sandbox,
      watchPath: repoTargetDir,
      emit,
      abortSignal,
    });

    if (environmentPreparation.services?.length) {
      serviceSupervisor = new ProjectServiceSupervisor({
        sandbox,
        repoTargetDir,
        services: environmentPreparation.services,
        trustLevel: params.trustLevel ?? "balanced",
        approvalClient,
        abortSignal,
        checkpoint,
        emit,
        environmentVariables: params.environmentVariables,
      });
      await serviceSupervisor.start();
      serviceFailure = serviceSupervisor.waitForFailure();
    }

    const supervisedAbortSignal = serviceSupervisor
      ? abortSignal
        ? AbortSignal.any([abortSignal, serviceSupervisor.signal])
        : serviceSupervisor.signal
      : abortSignal;

    if (shouldCommit) {
      const delivery = await prepareGitHubDelivery({
        sandbox,
        repoTargetDir,
        repo: repo.displayName,
        runId,
        policy: deliveryPolicy,
        credentialBroker: params.credentialBroker,
        executionLogs,
      });

      branchName = delivery.branchName;
      remoteBranchName = delivery.remoteBranchName;
      targetBranch = delivery.targetBranch;
      defaultBranch = delivery.defaultBranch;

      await emit({
        type: "git_branch_created",
        branchName,
        targetBranch,
        deliveryAction: deliveryPolicy.mode,
      });
    }

    const agentOperation = runCodingAgent({
      sandbox,
      api: env.POLYCHAT_API,
      userToken: secrets.userToken,
      model,
      modelContextWindow: params.modelContextWindow,
      modelSettings: params.modelSettings,
      repoDisplayName: repo.displayName,
      repoTargetDir,
      task,
      taskType,
      trustLevel: params.trustLevel ?? "balanced",
      executionLogs,
      emit,
      approvalClient,
      abortSignal: supervisedAbortSignal,
      checkpoint,
      redactionSecrets,
      environmentVariables: params.environmentVariables,
      environmentVariableNames,
    });
    const agentResult = serviceFailure
      ? await Promise.race([agentOperation, serviceFailure])
      : await agentOperation;

    serviceSupervisor?.throwIfFailed();

    const qualityGateCommands = selectQualityGateCommands(agentResult.commands);

    await emit({
      type: "quality_gate_commands_selected",
      commandTotal: qualityGateCommands.length,
      commands: qualityGateCommands.map(({ command }) => command),
    });
    const qualityGateOperation = runQualityGate({
      sandbox,
      commands: qualityGateCommands,
      executionLogs,
      emit,
      abortSignal: supervisedAbortSignal,
      checkpoint,
      environmentVariables: params.environmentVariables,
      environmentVariableNames: environmentPreparation.environmentVariableNames,
    });
    const qualityGateResult = serviceFailure
      ? await Promise.race([qualityGateOperation, serviceFailure])
      : await qualityGateOperation;

    serviceSupervisor?.throwIfFailed();

    validation = {
      qualityGate:
        qualityGateCommands.length === 0
          ? "skipped"
          : qualityGateResult.passed
            ? "passed"
            : "failed",
      checks: qualityGateResult.checks.map((check) => ({
        command: check.command,
        status: check.passed ? "passed" : "failed",
        exitCode: check.exitCode,
        output: check.output,
      })),
    };

    await checkpoint("Sandbox run cancelled after quality gate");

    serviceSupervisor?.throwIfFailed();

    const diffResult = await sandbox.exec(
      `git -C ${quoteShellArgument(repoTargetDir)} diff --patch`,
    );

    await checkpoint("Sandbox run cancelled during diff generation");
    if (!diffResult.success) {
      throw new Error(diffResult.stderr || "Failed to generate git diff");
    }

    const diff = diffResult.stdout;
    const changedFilesResult = await sandbox.exec(
      `git -C ${quoteShellArgument(repoTargetDir)} ls-files --modified --others --exclude-standard`,
    );

    if (changedFilesResult.success) {
      changedFiles = uniqueOutputLines(changedFilesResult.stdout);
    }

    await emit({
      type: "diff_generated",
      hasChanges: diff.trim().length > 0,
    });
    serviceSupervisor?.throwIfFailed();

    if (shouldCommit && qualityGateResult.passed) {
      await checkpoint("Sandbox run cancelled before commit");
      await execOrThrow(
        sandbox,
        `git -C ${quoteShellArgument(repoTargetDir)} config user.name ${quoteShellArgument("Polychat Bot")}`,
        executionLogs,
      );
      await execOrThrow(
        sandbox,
        `git -C ${quoteShellArgument(repoTargetDir)} config user.email ${quoteShellArgument("bot@polychat.app")}`,
        executionLogs,
      );
      await execOrThrow(
        sandbox,
        `git -C ${quoteShellArgument(repoTargetDir)} add -A`,
        executionLogs,
      );

      const stagedStatus = await sandbox.exec(
        `git -C ${quoteShellArgument(repoTargetDir)} diff --cached --quiet`,
      );

      await checkpoint("Sandbox run cancelled before commit");
      if (stagedStatus.exitCode !== 0) {
        await execOrThrow(
          sandbox,
          `git -C ${quoteShellArgument(repoTargetDir)} commit -m ${quoteShellArgument(buildCommitMessage(task))}`,
          executionLogs,
        );
        const commitResult = await sandbox.exec(
          `git -C ${quoteShellArgument(repoTargetDir)} rev-parse HEAD`,
        );

        if (commitResult.success) {
          commitSha = commitResult.stdout.trim() || undefined;
          headRevision = commitSha ?? headRevision;
        }

        if (!branchName || !remoteBranchName || !targetBranch || !commitSha) {
          throw new Error("Delivery evidence is incomplete; no GitHub write was attempted");
        }

        await emit({
          type: "commit_created",
          branchName,
          commitSha,
          targetBranch,
          deliveryAction: deliveryPolicy.mode,
        });

        const delivery = await deliverCommitToGitHub({
          sandbox,
          repoTargetDir,
          repo: repo.displayName,
          runId,
          policy: deliveryPolicy,
          branchName,
          remoteBranchName,
          targetBranch,
          defaultBranch,
          commitSha,
          validationSummary: qualityGateResult.summary,
          credentialBroker: params.credentialBroker,
          executionLogs,
          trustLevel: params.trustLevel ?? "balanced",
          approvalClient,
          abortSignal,
          checkpoint,
          emit,
        });

        pullRequestUrl = delivery.pullRequestUrl;
        deliveryIncompleteReason = delivery.incompleteReason;
      }
    } else if (shouldCommit && !qualityGateResult.passed) {
      deliveryIncompleteReason = "Delivery was skipped because the quality gate failed.";
      await emit({
        type: "commit_skipped",
        deliveryAction: deliveryPolicy.mode,
        message: deliveryIncompleteReason,
      });
    }

    const summary = [
      agentResult.summary ||
        buildSummary({
          task,
          taskType,
          repo: repo.displayName,
          commandCount: agentResult.commands.length,
          branchName,
        }),
      qualityGateResult.summary,
      deliveryIncompleteReason,
    ]
      .filter(Boolean)
      .join(" ");

    serviceSupervisor?.throwIfFailed();

    await serviceSupervisor?.stop();

    const egressRisks = await takeBlockedEgressRisks(sandbox);
    const result: TaskResult = {
      success: true,
      logs: truncateForModel(executionLogs.join("\n"), MAX_LOG_CHARS),
      diff,
      branchName,
      pullRequestUrl,
      summary,
      environmentCache: environmentCacheRecord,
      proof: buildProofEvidence({
        baseRevision,
        headRevision,
        changedFiles,
        validation,
        environment: environmentEvidence,
        services: serviceSupervisor?.getEvidence(),
        deliveryPolicy,
        branch: branchName,
        commit: commitSha,
        pullRequestUrl,
        residualRisks: [
          ...(qualityGateResult.passed ? [] : [qualityGateResult.summary]),
          ...egressRisks,
        ],
        incompleteWork: deliveryIncompleteReason ? [deliveryIncompleteReason] : [],
      }),
    };

    await holdForInspection(result);

    return result;
  } catch (error) {
    const classified = classifySandboxError(error);

    classified.message = redactSandboxOutput(classified.message, redactionSecrets);
    console.error("Error during sandbox task execution:", classified);

    await serviceSupervisor?.stop();

    const egressRisks = await takeBlockedEgressRisks(sandbox);

    await emit({
      type: classified.type === "cancelled" ? "task_cancelled" : "task_failed",
      error: classified.message,
      errorType: classified.type,
      retryable: classified.retryable,
    });

    const result: TaskResult = {
      success: false,
      logs: truncateForModel(executionLogs.join("\n"), MAX_LOG_CHARS),
      branchName,
      pullRequestUrl,
      error: classified.message,
      errorType: classified.type,
      retryable: classified.retryable,
      environmentCache: environmentCacheRecord,
      proof: buildProofEvidence({
        baseRevision,
        headRevision,
        changedFiles,
        validation,
        environment: environmentEvidence,
        services: serviceSupervisor?.getEvidence(),
        deliveryPolicy,
        branch: branchName,
        commit: commitSha,
        pullRequestUrl,
        residualRisks: [classified.message, ...egressRisks],
        incompleteWork: ["The run ended before the objective was completed."],
      }),
    };

    await holdForInspection(result);

    return result;
  } finally {
    fileWatcher?.stop();
    await serviceSupervisor?.stop();
    await sandbox.destroy();
  }
}
