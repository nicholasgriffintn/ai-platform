import type { SourceGeneration } from "@ngriffin_uk/polychat-schemas";
import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import type { ServiceContext } from "~/infrastructure/context/serviceContext";
import { getImageProvider } from "~/infrastructure/providers/capabilities/image";
import { describePicture } from "~/modules/generate/application/vision";
import { storeKnowledgeFile } from "~/modules/knowledge/application/intake/file";
import { requireSystemModel } from "~/modules/models/application/resolve";
import { getSource } from "~/modules/sources/application/sources";
import { requireProjectAccess } from "~/modules/workspaces/application/access";

import { drawingDescriptionPrompt } from "./prompts";

/** Keeps a sketch as an image source and paints it into a second, generated image source. */
export async function paintDrawing(
  context: ServiceContext,
  drawing: Blob,
  projectId?: string | null,
) {
  const user = context.requireUser();

  if (projectId) {
    await requireProjectAccess(context, projectId);
  }

  const sketch = await drawing.arrayBuffer();
  const storageId = generateId();
  const { source: storedSketch } = await storeKnowledgeFile(context, {
    origin: "upload",
    kind: "file",
    provider: null,
    content: undefined,
    key: `drawings/${storageId}/image.png`,
    data: sketch,
    projectId: projectId ?? null,
    title: "Sketch",
    mimeType: "image/png",
    filename: "sketch.png",
    byteSize: sketch.byteLength,
  });
  const [description, repaint] = await Promise.all([
    describePicture(context, {
      prompt: drawingDescriptionPrompt(),
      image: sketch,
      mimeType: drawing.type || "image/png",
    }),
    requireSystemModel(context.env, user, "repaint", {}, { inputs: ["image"] }),
  ]);
  const prompt = description || "Convert this drawing into a painting.";
  const painter = getImageProvider(repaint.provider, { env: context.env, user });

  if (!painter.edit) {
    throw new AssistantError(
      `${repaint.name ?? repaint.id} cannot repaint a drawing`,
      ErrorType.CONFIGURATION_ERROR,
    );
  }

  const painting = await painter.edit({
    env: context.env,
    user,
    model: repaint.model,
    prompt,
    image: new Blob([sketch], { type: drawing.type || "image/png" }),
  });
  const generation: SourceGeneration = {
    type: "drawing",
    modelId: repaint.id,
    modelName: repaint.name,
    provider: repaint.provider,
    mode: "image",
    prompt,
    sourceIds: [storedSketch.id],
  };
  const { source: storedPainting } = await storeKnowledgeFile(context, {
    origin: "generated",
    kind: "file",
    provider: null,
    key: `drawings/${storageId}/painting.png`,
    data: painting,
    projectId: projectId ?? null,
    title: prompt.slice(0, 200),
    content: prompt,
    metadata: { generation },
    mimeType: "image/png",
    filename: "painting.png",
    byteSize: painting.byteLength,
  });

  return getSource(context, user.id, storedPainting.id);
}
