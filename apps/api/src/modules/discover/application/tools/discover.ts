import {
  DISCOVER_CONTEXT_TOOL_NAME,
  DISCOVER_WRITE_TOOL_NAME,
  WIND_DOWN_TOOL_NAME,
  type CreateDiscoverWindDown,
  type WriteDiscoverEditionInput,
} from "@ngriffin_uk/polychat-schemas";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import { describeDiscoverContext } from "~/modules/discover/domain/context";
import type { IFunctionResponse } from "~/types";
import type { ApiToolDefinition } from "~/types/functions";

import { buildDiscoverContextSnapshot } from "../context";
import { publishDiscoverEdition } from "../edition-publish";
import { writeDiscoverEdition } from "../edition-writer";
import { startDiscoverWindDown } from "../wind-down";
import {
  prepare_wind_down as windDownDescriptor,
  read_discover_context as readDescriptor,
  write_discover_edition as writeDescriptor,
} from "./definitions/discover";

type DiscoverToolContext = Parameters<ApiToolDefinition["execute"]>[1];

function requireToolContext({ request }: DiscoverToolContext) {
  if (!request.context || !request.user?.id) {
    throw new AssistantError(
      "Discover needs a signed-in user",
      ErrorType.AUTHENTICATION_ERROR,
      401,
    );
  }

  return request.context;
}

export const read_discover_context: ApiToolDefinition = {
  ...readDescriptor,
  execute: async (_args: unknown, toolContext) => {
    const context = requireToolContext(toolContext);
    const snapshot = await buildDiscoverContextSnapshot(context);

    return {
      status: "success",
      name: DISCOVER_CONTEXT_TOOL_NAME,
      content: describeDiscoverContext(snapshot),
      data: { date: snapshot.date, timezone: snapshot.timezone },
    } satisfies IFunctionResponse;
  },
};

export const write_discover_edition: ApiToolDefinition = {
  ...writeDescriptor,
  execute: async (args: WriteDiscoverEditionInput, toolContext) => {
    const context = requireToolContext(toolContext);
    const edition = await publishDiscoverEdition(
      context,
      await writeDiscoverEdition(context, args.request),
    );

    return {
      status: "success",
      name: DISCOVER_WRITE_TOOL_NAME,
      content: `Wrote the Discover edition for ${edition.date} with ${edition.cards} cards.`,
      data: edition,
    } satisfies IFunctionResponse;
  },
};

export const prepare_wind_down: ApiToolDefinition = {
  ...windDownDescriptor,
  execute: async (args: CreateDiscoverWindDown, toolContext) => {
    const context = requireToolContext(toolContext);
    const session = await startDiscoverWindDown(context, args);

    return {
      status: "success",
      name: WIND_DOWN_TOOL_NAME,
      content: `${session.title} is being recorded in Discover and will be ready to play in about a minute.`,
      data: { windDownId: session.id, kind: session.kind, minutes: session.minutes },
    } satisfies IFunctionResponse;
  },
};
