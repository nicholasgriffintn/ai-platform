import { getResearchRunId } from "@ngriffin_uk/polychat-ai-providers";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { sanitiseInput } from "@ngriffin_uk/polychat-utility-server/sanitise";

import { getResearchProvider } from "~/infrastructure/providers/capabilities/research";
import { getAuxiliaryResearchProvider } from "~/modules/models/application/resolve";
import { TaskService } from "~/modules/queue/application/TaskService";
import { TaskRepository } from "~/modules/queue/infrastructure/TaskRepository";
import type {
  IEnv,
  IFunctionResponse,
  IUser,
  ResearchOptions,
  ResearchProviderName,
  ResearchTaskHandle,
} from "~/types";

const MAX_INPUT_LENGTH = 15000;

export type ResearchTaskRequest = {
  env: IEnv;
  input: unknown;
  user?: IUser;
  provider?: ResearchProviderName;
  options?: ResearchOptions;
};

const normaliseInput = (input: unknown): unknown => {
  if (input === undefined || input === null) {
    throw new AssistantError("Missing research input", ErrorType.PARAMS_ERROR);
  }

  if (typeof input === "string") {
    const sanitised = sanitiseInput(input);

    if (!sanitised) {
      throw new AssistantError("Missing research input", ErrorType.PARAMS_ERROR);
    }

    if (sanitised.length > MAX_INPUT_LENGTH) {
      throw new AssistantError("Research input is too long", ErrorType.PARAMS_ERROR);
    }

    return sanitised;
  }

  if (typeof input === "object") {
    const entries = Object.entries(input as Record<string, unknown>);

    if (entries.length === 0) {
      throw new AssistantError("Research input cannot be empty", ErrorType.PARAMS_ERROR);
    }

    return input;
  }

  throw new AssistantError("Unsupported research input type", ErrorType.PARAMS_ERROR);
};

const getResearchProviderInstance = async (
  env: IEnv,
  user: IUser | undefined,
  provider?: ResearchProviderName,
) => {
  const providerToUse = await getAuxiliaryResearchProvider(env, user, provider);

  return {
    provider: providerToUse,
    researchProvider: getResearchProvider(providerToUse, {
      env,
      user,
    }),
  };
};

export const startResearchTask = async (req: ResearchTaskRequest): Promise<ResearchTaskHandle> => {
  const { env, user, provider, options } = req;
  const preparedInput = normaliseInput(req.input);

  const { provider: providerToUse, researchProvider } = await getResearchProviderInstance(
    env,
    user,
    provider,
  );

  const creation = await researchProvider.createResearchTask(preparedInput, options);

  if ("status" in creation) {
    throw new AssistantError(creation.error, ErrorType.EXTERNAL_API_ERROR);
  }

  const runId = getResearchRunId(creation.run);

  if (user?.id) {
    await new TaskService(env, new TaskRepository(env)).enqueueTask({
      task_type: "research_polling",
      user_id: user.id,
      task_data: {
        runId,
        provider: providerToUse,
        userId: user.id,
        options,
        startedAt: new Date().toISOString(),
      },
      priority: 7,
    });
  }

  return {
    provider: providerToUse,
    run: creation.run,
  };
};

export const handleResearchTask = async (req: ResearchTaskRequest): Promise<IFunctionResponse> => {
  const { env, user, provider, options } = req;
  const preparedInput = normaliseInput(req.input);

  const { provider: providerToUse, researchProvider } = await getResearchProviderInstance(
    env,
    user,
    provider,
  );

  const result = await researchProvider.performResearch(preparedInput, options);

  if ("status" in result) {
    throw new AssistantError(result.error, ErrorType.EXTERNAL_API_ERROR);
  }

  return {
    status: "success",
    content: "Research completed",
    data: {
      provider: providerToUse,
      run: result.run,
      output: result.output,
      poll: result.poll,
      warnings: result.warnings,
      raw: result,
    },
  };
};
