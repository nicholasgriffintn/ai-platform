import { SPEECH_PROVIDER_VOICES } from "@ngriffin_uk/polychat-schemas";
import { sleep } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { AwsClient } from "aws4fetch";
import z from "zod/v4";

import { resolveAwsCredentials } from "../../../credentials.js";
import { formatProviderError } from "../../../utils/errors.js";
import { BaseAudioProvider, type SynthesisedSpeech } from "../base.js";
import type { AudioSynthesisRequest } from "../index.js";

const DEFAULT_ENGINE = "generative";
const DEFAULT_REGION = "us-east-1";
const OUTPUT_BUCKET = "polly-text-to-speech-input";
const POLL_INTERVAL_MS = 5_000;
const MAX_POLL_ATTEMPTS = 120;

const synthesisTaskSchema = z.object({
  SynthesisTask: z.object({
    TaskId: z.string(),
    TaskStatus: z.string(),
    TaskStatusReason: z.string().optional(),
    OutputUri: z.string().optional(),
  }),
});

type SynthesisTask = z.infer<typeof synthesisTaskSchema>["SynthesisTask"];

async function request(aws: AwsClient, url: string, body?: object): Promise<Response> {
  const response = await aws.fetch(
    url,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : undefined,
  );

  if (!response.ok) {
    throw new AssistantError(
      await formatProviderError(response, "Polly speech synthesis failed"),
      ErrorType.PROVIDER_ERROR,
      response.status,
    );
  }

  return response;
}

async function requestTask(aws: AwsClient, url: string, body?: object): Promise<SynthesisTask> {
  const response = await request(aws, url, body);

  return synthesisTaskSchema.parse(await response.json()).SynthesisTask;
}

async function waitForOutput(aws: AwsClient, url: string): Promise<string> {
  for (let attempt = 0; attempt < MAX_POLL_ATTEMPTS; attempt += 1) {
    const task = await requestTask(aws, url);

    if (task.TaskStatus === "completed" && task.OutputUri) {
      return task.OutputUri;
    }

    if (task.TaskStatus === "completed" || task.TaskStatus === "failed") {
      throw new AssistantError(
        `Polly speech synthesis failed: ${task.TaskStatusReason ?? "no audio was produced"}`,
        ErrorType.PROVIDER_ERROR,
      );
    }

    await sleep(POLL_INTERVAL_MS);
  }

  throw new AssistantError("Polly speech synthesis timed out", ErrorType.PROVIDER_ERROR, 504);
}

export class PollyAudioProvider extends BaseAudioProvider {
  name = "polly";

  protected async createSpeech(
    { env, user, input, ...options }: AudioSynthesisRequest,
    slug: string,
  ): Promise<SynthesisedSpeech> {
    const { accessKey, secretKey } = await resolveAwsCredentials(
      this.runtime.host,
      { env, user },
      this.name,
    );
    const region = env.AWS_REGION || DEFAULT_REGION;
    const aws = new AwsClient({ accessKeyId: accessKey, secretAccessKey: secretKey, region });
    const tasksUrl = `https://polly.${region}.amazonaws.com/v1/synthesisTasks`;
    const model = options.model ?? DEFAULT_ENGINE;
    const voice = options.voice ?? SPEECH_PROVIDER_VOICES.polly.roles.narrator;
    const task = await requestTask(aws, tasksUrl, {
      Text: input,
      OutputFormat: "mp3",
      VoiceId: voice,
      Engine: model,
      TextType: "ssml",
      OutputS3BucketName: OUTPUT_BUCKET,
      OutputS3KeyPrefix: `polly/${slug}`,
    });
    const output = await request(aws, await waitForOutput(aws, `${tasksUrl}/${task.TaskId}`));

    return {
      audio: await output.arrayBuffer(),
      model,
      metadata: { voice, engine: "amazon-polly" },
    };
  }
}
