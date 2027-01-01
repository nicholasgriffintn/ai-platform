import {
  documentCommentListSchema,
  documentCommentSchema,
  documentEditProposalSchema,
  outputSchema,
  type CreateDocumentCommentInput,
  type DocumentCommentSubject,
  type DocumentEditProposal,
  type ProposeDocumentEditInput,
  type ResolveDocumentThreadInput,
} from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "./openapi-client.js";

export async function listDocumentComments(subject: DocumentCommentSubject, after?: string) {
  const query = { after };

  return documentCommentListSchema.parse(
    subject.type === "output"
      ? await requestApi("get", "/outputs/{output_id}/comments", {
          path: { output_id: subject.id },
          query,
        })
      : await requestApi("get", "/sources/{source_id}/comments", {
          path: { source_id: subject.id },
          query,
        }),
  );
}

export async function createDocumentComment(
  subject: DocumentCommentSubject,
  input: CreateDocumentCommentInput,
) {
  return documentCommentSchema.parse(
    subject.type === "output"
      ? await requestApi("post", "/outputs/{output_id}/comments", {
          path: { output_id: subject.id },
          body: input,
        })
      : await requestApi("post", "/sources/{source_id}/comments", {
          path: { source_id: subject.id },
          body: input,
        }),
  );
}

export async function resolveDocumentThread(
  subject: DocumentCommentSubject,
  commentId: string,
  input: ResolveDocumentThreadInput,
) {
  return documentCommentSchema.parse(
    subject.type === "output"
      ? await requestApi("patch", "/outputs/{output_id}/comments/{comment_id}", {
          path: { output_id: subject.id, comment_id: commentId },
          body: input,
        })
      : await requestApi("patch", "/sources/{source_id}/comments/{comment_id}", {
          path: { source_id: subject.id, comment_id: commentId },
          body: input,
        }),
  );
}

export async function proposeDocumentEdit(outputId: string, input: ProposeDocumentEditInput) {
  return documentEditProposalSchema.parse(
    await requestApi("post", "/outputs/{output_id}/edits", {
      path: { output_id: outputId },
      body: input,
    }),
  );
}

export async function applyDocumentEdit(outputId: string, proposal: DocumentEditProposal) {
  return outputSchema.parse(
    await requestApi("patch", "/outputs/{output_id}", {
      path: { output_id: outputId },
      body: { edit: proposal },
    }),
  );
}
