import type { HardwareOption } from "@ngriffin_uk/polychat-schemas";
import { slugify } from "@ngriffin_uk/polychat-utility-core";
import z from "zod/v4";

import { ModelProviderError, modelProviderErrorFromStatus } from "../errors.js";
import type { Fetcher } from "../http.js";
import type { HardwareSource } from "../types.js";

const JOB_HARDWARE_URL = "https://huggingface.co/api/jobs/hardware";
const ENDPOINT_HARDWARE_URL = "https://api.endpoints.huggingface.cloud/v2/provider";
const CACHE_MS = 60 * 60 * 1000;

export const DEFAULT_JOB_FLAVOUR = "a10g-large";

const jobHardwareSchema = z.array(
  z.object({
    name: z.string(),
    accelerator: z
      .object({
        type: z.string(),
        model: z.string(),
        quantity: z.coerce.number().int().positive(),
        vram: z.string().transform((value) => Number.parseFloat(value)),
        manufacturer: z.string(),
      })
      .nullable(),
    unitCostUSD: z.number().nonnegative(),
    unitLabel: z.literal("minute"),
  }),
);

const endpointHardwareSchema = z.object({
  vendors: z.array(
    z.object({
      regions: z.array(
        z.object({
          computes: z.array(
            z.object({
              accelerator: z.string(),
              numAccelerators: z.number().int().positive(),
              gpuMemoryGb: z.number().nonnegative().nullish(),
              instanceType: z.string(),
              instanceSize: z.string(),
              architecture: z.string(),
              status: z.string(),
              pricePerHour: z.number().nonnegative(),
            }),
          ),
        }),
      ),
    }),
  ),
});

function hardwareLabel(count: number, model: string, memoryGb: number): string {
  return `${count > 1 ? `${count}× ` : ""}${model} (${memoryGb} GB)`;
}

function hardwareSource<T>(
  url: string,
  schema: z.ZodType<T>,
  toOptions: (body: T) => HardwareOption[],
): HardwareSource {
  let cached: { options: HardwareOption[]; expiresAt: number } | null = null;

  return async (fetcher: Fetcher) => {
    if (cached && cached.expiresAt > Date.now()) {
      return cached.options;
    }

    const response = await fetcher(url);

    if (!response.ok) {
      throw modelProviderErrorFromStatus(response.status, "Reading Hugging Face hardware prices");
    }

    const parsed = schema.safeParse(await response.json().catch(() => null));

    if (!parsed.success) {
      throw new ModelProviderError(
        "upstream_error",
        "Hugging Face returned an unrecognised hardware list",
      );
    }

    const options = toOptions(parsed.data);

    cached = { options, expiresAt: Date.now() + CACHE_MS };

    return options;
  };
}

export const hubJobHardware = hardwareSource(JOB_HARDWARE_URL, jobHardwareSchema, (flavours) =>
  flavours
    .flatMap(({ name, accelerator, unitCostUSD }) =>
      accelerator?.type === "gpu"
        ? [
            {
              id: name,
              label: hardwareLabel(accelerator.quantity, accelerator.model, accelerator.vram),
              accelerator: slugify(`${accelerator.manufacturer} ${accelerator.model}`),
              count: accelerator.quantity,
              memoryGb: accelerator.vram,
              hourlyUsd: Math.round(unitCostUSD * 60 * 100) / 100,
            },
          ]
        : [],
    )
    .sort(
      (left, right) =>
        Number(right.id === DEFAULT_JOB_FLAVOUR) - Number(left.id === DEFAULT_JOB_FLAVOUR),
    ),
);

export const hubEndpointHardware = hardwareSource(
  ENDPOINT_HARDWARE_URL,
  endpointHardwareSchema,
  ({ vendors }) => {
    const options = new Map<string, HardwareOption>();

    for (const compute of vendors.flatMap((vendor) =>
      vendor.regions.flatMap((region) => region.computes),
    )) {
      const id = `${compute.instanceType}:${compute.instanceSize}`;

      if (compute.accelerator !== "gpu" || compute.status !== "available" || options.has(id)) {
        continue;
      }

      const memoryGb = compute.gpuMemoryGb ?? 0;

      options.set(id, {
        id,
        label: hardwareLabel(
          compute.numAccelerators,
          compute.architecture.replace(/^Nvidia /, ""),
          memoryGb,
        ),
        accelerator: compute.instanceType,
        count: compute.numAccelerators,
        memoryGb,
        hourlyUsd: compute.pricePerHour,
      });
    }

    return [...options.values()].sort(
      (left, right) => (left.hourlyUsd ?? 0) - (right.hourlyUsd ?? 0),
    );
  },
);

export async function hourlyRate(
  source: HardwareSource,
  fetcher: Fetcher,
  hardware: string | null,
): Promise<number | null> {
  const options = await source(fetcher).catch(() => []);

  return options.find((option) => option.id === hardware)?.hourlyUsd ?? null;
}
