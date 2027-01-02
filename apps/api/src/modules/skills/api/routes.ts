import {
  listSchema,
  authoredSkillListSchema,
  deletedResponseSchema,
  authoredSkillRevisionListSchema,
  authoredSkillDocumentSchema,
  authoredSkillDraftInputSchema,
  authoredSkillImportInputSchema,
  authoredSkillInputSchema,
  authoredSkillPromotionInputSchema,
  authoredSkillRollbackInputSchema,
  authoredSkillVersionedDocumentSchema,
  errorResponseSchema,
  listPageOf,
  setSkillEnabledSchema,
  skillAvailabilitySchema,
  skillGuideListResponseSchema,
  skillIdSchema,
  teachingSkillDraftInputSchema,
} from "@ngriffin_uk/polychat-schemas";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { Hono } from "hono";
import z from "zod/v4";

import { defineResource } from "~/infrastructure/http/resource";
import { projectScopeQuerySchema } from "~/modules/workspaces/application/access";

import {
  createAuthoredSkill,
  createTeachingSkillDraft,
  deleteAuthoredSkill,
  getAuthoredSkill,
  getAuthoredSkillHistory,
  getAuthoredSkillRevision,
  getPersonalSkillAvailability,
  importAuthoredSkill,
  listAuthoredSkills,
  promoteAuthoredSkillDraft,
  rollbackAuthoredSkill,
  saveAuthoredSkillDraft,
  setPersonalSkillEnabled,
  updateAuthoredSkill,
} from "../application";
import { listGuides } from "../application/guides";

const app = new Hono();
const skillParamsSchema = z.object({ skill_id: skillIdSchema });
const documentParamsSchema = z.object({ document_id: skillIdSchema });
const revisionParamsSchema = documentParamsSchema.extend({ revision_id: z.string().min(1) });

defineResource(app, { idParam: "skill_id", tags: ["skills"] }, (skills) => {
  skills
    .list({
      auth: true,
      summary: "List skills available to your own conversations",
      description:
        "Every skill with whether it is ready for this user's own conversations. Project skills are managed through project capabilities.",
      responses: { 200: { description: "Skills", schema: listSchema(skillAvailabilitySchema) } },
      handler: async ({ serviceContext, user }) =>
        listPageOf(
          await getPersonalSkillAvailability(serviceContext, user.id),
          (skill) => skill.id,
        ),
    })
    .update({
      auth: true,
      summary: "Turn a skill on or off",
      description: "Always-on skills cannot be changed.",
      paramSchema: skillParamsSchema,
      bodySchema: setSkillEnabledSchema,
      responses: { 200: { description: "The skill", schema: skillAvailabilitySchema } },
      handler: ({ body, params, serviceContext, user }) =>
        setPersonalSkillEnabled(serviceContext, user.id, params.skill_id, body.enabled),
    });

  skills.collection("guides", "place").list({
    auth: "user-or-anonymous",
    summary: "List place guides",
    description:
      "The built-in guide skill for each place, with the opening shown as its first message and its starter prompts.",
    responses: { 200: { description: "Place guides", schema: skillGuideListResponseSchema } },
    handler: () => listGuides(),
  });

  const documents = skills.collection("documents", "document_id");

  documents
    .list({
      auth: true,
      summary: "List authored skills",
      description: "Personal authored skills, or a project's skills when project_id is set.",
      querySchema: projectScopeQuerySchema,
      responses: {
        200: { description: "Authored skills", schema: authoredSkillListSchema },
      },
      handler: async ({ query, serviceContext, user }) =>
        listPageOf(
          await listAuthoredSkills({
            context: serviceContext,
            userId: user.id,
            projectId: query.project_id,
          }),
          (skill) => skill.id,
        ),
    })
    .create({
      auth: true,
      summary: "Create an authored skill",
      description:
        "Send content to write a skill, source to import an authorised revision from another scope, or recordingId to draft a disabled personal skill from a supervised teaching session.",
      querySchema: projectScopeQuerySchema,
      bodySchema: z.union([
        authoredSkillInputSchema,
        authoredSkillImportInputSchema,
        teachingSkillDraftInputSchema,
      ]),
      responses: {
        200: {
          description: "The skill",
          schema: z.union([authoredSkillDocumentSchema, authoredSkillVersionedDocumentSchema]),
        },
        400: { description: "Teaching drafts are personal", schema: errorResponseSchema },
      },
      handler: ({ body, query, serviceContext, user }) => {
        const scope = { context: serviceContext, userId: user.id, projectId: query.project_id };

        if ("recordingId" in body) {
          if (query.project_id) {
            throw new AssistantError(
              "Teaching drafts are personal skills",
              ErrorType.PARAMS_ERROR,
              400,
            );
          }

          return createTeachingSkillDraft(serviceContext, user.id, body);
        }

        return "source" in body
          ? importAuthoredSkill(scope, body)
          : createAuthoredSkill(scope, body);
      },
    })
    .read({
      auth: true,
      summary: "Get an authored skill",
      paramSchema: documentParamsSchema,
      querySchema: projectScopeQuerySchema,
      responses: {
        200: { description: "The skill", schema: authoredSkillDocumentSchema },
        404: { description: "Skill not found", schema: errorResponseSchema },
      },
      handler: ({ params, query, serviceContext, user }) =>
        getAuthoredSkill(
          { context: serviceContext, userId: user.id, projectId: query.project_id },
          params.document_id,
        ),
    })
    .update({
      auth: true,
      summary: "Update an authored skill",
      paramSchema: documentParamsSchema,
      querySchema: projectScopeQuerySchema,
      bodySchema: authoredSkillInputSchema,
      responses: { 200: { description: "The skill", schema: authoredSkillDocumentSchema } },
      handler: ({ body, params, query, serviceContext, user }) =>
        updateAuthoredSkill(
          { context: serviceContext, userId: user.id, projectId: query.project_id },
          params.document_id,
          body,
        ),
    })
    .delete({
      auth: true,
      summary: "Delete an authored skill",
      paramSchema: documentParamsSchema,
      querySchema: projectScopeQuerySchema,
      responses: { 200: { description: "Deleted", schema: deletedResponseSchema } },
      handler: ({ params, query, serviceContext, user }) =>
        deleteAuthoredSkill(
          { context: serviceContext, userId: user.id, projectId: query.project_id },
          params.document_id,
        ),
    })
    .revisioned()
    .list({
      auth: true,
      summary: "List a skill's revisions",
      paramSchema: documentParamsSchema,
      querySchema: projectScopeQuerySchema,
      responses: {
        200: { description: "Revision history", schema: authoredSkillRevisionListSchema },
      },
      handler: async ({ params, query, serviceContext, user }) => {
        const history = await getAuthoredSkillHistory(
          { context: serviceContext, userId: user.id, projectId: query.project_id },
          params.document_id,
        );

        return {
          ...listPageOf(history.revisions, (revision) => revision.id),
          skill: history.skill,
          state: history.state,
        };
      },
    })
    .read({
      auth: true,
      summary: "Get one skill revision",
      paramSchema: revisionParamsSchema,
      querySchema: projectScopeQuerySchema,
      responses: {
        200: { description: "The revision", schema: authoredSkillVersionedDocumentSchema },
      },
      handler: ({ params, query, serviceContext, user }) =>
        getAuthoredSkillRevision(
          { context: serviceContext, userId: user.id, projectId: query.project_id },
          params.document_id,
          params.revision_id,
        ),
    })
    .draft({
      auth: true,
      summary: "Save a draft without activating it",
      paramSchema: documentParamsSchema,
      querySchema: projectScopeQuerySchema,
      bodySchema: authoredSkillDraftInputSchema,
      responses: {
        200: { description: "The skill", schema: authoredSkillVersionedDocumentSchema },
      },
      handler: ({ body, params, query, serviceContext, user }) =>
        saveAuthoredSkillDraft(
          { context: serviceContext, userId: user.id, projectId: query.project_id },
          params.document_id,
          body,
        ),
    })
    .promote({
      auth: true,
      summary: "Promote the current draft",
      paramSchema: documentParamsSchema,
      querySchema: projectScopeQuerySchema,
      bodySchema: authoredSkillPromotionInputSchema,
      responses: {
        200: { description: "The skill", schema: authoredSkillVersionedDocumentSchema },
      },
      handler: ({ body, params, query, serviceContext, user }) =>
        promoteAuthoredSkillDraft(
          { context: serviceContext, userId: user.id, projectId: query.project_id },
          params.document_id,
          body,
        ),
    })
    .rollback({
      auth: true,
      summary: "Roll back through a new immutable revision",
      paramSchema: documentParamsSchema,
      querySchema: projectScopeQuerySchema,
      bodySchema: authoredSkillRollbackInputSchema,
      responses: {
        200: { description: "The skill", schema: authoredSkillVersionedDocumentSchema },
      },
      handler: ({ body, params, query, serviceContext, user }) =>
        rollbackAuthoredSkill(
          { context: serviceContext, userId: user.id, projectId: query.project_id },
          params.document_id,
          body,
        ),
    });
});

export default app;
