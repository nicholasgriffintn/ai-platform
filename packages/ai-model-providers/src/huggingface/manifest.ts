import type { HostManifest, RegionOption } from "@ngriffin_uk/polychat-schemas";

import type { HostDefinition, ProviderDefinition, TrainerDefinition } from "../types.js";
import { hubEndpointHardware, hubJobHardware } from "./hardware.js";

export const HF_ENDPOINT_REGIONS: RegionOption[] = [
  { id: "aws:eu-west-1", label: "AWS Ireland", jurisdiction: "eu" },
  { id: "aws:us-east-1", label: "AWS N. Virginia", jurisdiction: "us" },
  { id: "gcp:europe-west4", label: "Google Cloud Netherlands", jurisdiction: "eu" },
  { id: "gcp:us-east4", label: "Google Cloud Virginia", jurisdiction: "us" },
  { id: "azure:eastus", label: "Azure East US", jurisdiction: "us" },
];

export const HF_JOBS_TRAINER: TrainerDefinition = {
  id: "huggingface-jobs",
  name: "Hugging Face Jobs",
  description:
    "Runs the Polychat TRL recipe on Hub GPUs, reading the base from its pinned commit and pushing results to a private repository in your organisation.",
  methods: [
    "sft",
    "dpo",
    "rft",
    "distillation",
    "continued_pretraining",
    "embedding",
    "vision_sft",
    "merge",
    "quantise",
  ],
  adaptations: ["lora", "qlora", "full"],
  datasetShapes: ["messages", "preference", "prompt_grader", "text", "retrieval", "image_text"],
  graderKinds: ["exact", "contains", "regex", "json_schema", "numeric"],
  bases: { kind: "hub", models: ["*"], maxParameters: null },
  hardware: hubJobHardware,
  regions: [{ id: "us", label: "Hugging Face (US)", jurisdiction: "us" }],
  output: "hub",
  pricing: { unit: "gpu_hour", usd: null, note: "Per-second billing at the flavour's hourly rate" },
};

export const HF_ENDPOINTS_HOST: HostDefinition = {
  id: "huggingface-endpoints",
  name: "Inference Endpoints",
  description:
    "Dedicated vLLM deployment of a pinned Hub commit on AWS, Google Cloud or Azure, with scale-to-zero and private access.",
  shapes: ["dedicated"],
  weights: "hub",
  adapters: false,
  scaleToZero: true,
  weightsVerified: true,
  retention: "zero",
  engines: ["vllm", "sglang"],
  quantisations: ["none", "fp8", "awq", "gptq"],
  hardware: hubEndpointHardware,
  regions: HF_ENDPOINT_REGIONS,
  architectures: ["*"],
  maxParameters: null,
  pricing: { unit: "gpu_hour", usd: null, note: "Per-minute billing while replicas run" },
};

export const HF_INFERENCE_HOST: HostManifest = {
  id: "huggingface-inference",
  name: "Inference Providers",
  description:
    "Serverless per-token routing to Together, Fireworks, Cerebras, SambaNova and others for models they already serve.",
  shapes: ["serverless"],
  weights: "catalogue",
  adapters: false,
  scaleToZero: true,
  weightsVerified: false,
  retention: "provider",
  engines: ["provider"],
  quantisations: ["none"],
  hardware: [],
  regions: [{ id: "global", label: "Routed by Hugging Face", jurisdiction: "global" }],
  architectures: ["*"],
  maxParameters: null,
  pricing: { unit: "million_tokens", usd: null, note: "Billed per token by the routed provider" },
};

export const HUGGINGFACE_MANIFEST: ProviderDefinition = {
  id: "huggingface",
  name: "Hugging Face",
  vendor: "Hugging Face",
  description:
    "Source for open models and datasets, private repositories for your outputs, Jobs for training and Inference Endpoints for hosting.",
  docsUrl: "https://huggingface.co/docs/hub",
  connection: {
    fields: [
      {
        key: "token",
        label: "Access token",
        kind: "secret",
        required: true,
        help: "A write token, or a fine-grained token with write access to the organisation's repositories, Jobs and Inference Endpoints.",
      },
      {
        key: "namespace",
        label: "Organisation",
        kind: "text",
        required: true,
        help: "The account or organisation that owns and pays for jobs, output repositories and endpoints.",
      },
      {
        key: "endpointRegion",
        label: "Default endpoint location",
        kind: "select",
        required: false,
        options: HF_ENDPOINT_REGIONS.map((region) => ({ value: region.id, label: region.label })),
      },
    ],
  },
  source: true,
  store: { id: "huggingface-repo", name: "Private Hub repository", versioned: true },
  trainers: [HF_JOBS_TRAINER],
  hosts: [HF_ENDPOINTS_HOST, HF_INFERENCE_HOST],
};
