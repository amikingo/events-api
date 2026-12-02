import { z } from "zod";
import type { RequestContract } from "../middleware/validate.js";
import { BUILT_IN_KEYS, MAX_ANSWER_LENGTH, MAX_CUSTOM_QUESTIONS } from "../utils/registration-form.js";
import { organizationIdParamsSchema, uuidSchema } from "./common.js";

/**
 * Attendee registration forms (2 December 2026). A form lists all five built-in details (name, mobile, email,
 * affiliation, country) once each, plus up to 20 custom questions (short text or multiple choice), in display order.
 * Each is HIDDEN, OPTIONAL or REQUIRED. Custom questions and options may carry their existing ids (kept, so earlier
 * answers still match); new ones get ids from the server.
 */
const settingSchema = z.enum(["REQUIRED", "OPTIONAL", "HIDDEN"]);
const promptSchema = z.string().trim().min(1).max(200);

const builtInQuestionSchema = z.strictObject({ id: z.enum(BUILT_IN_KEYS), kind: z.literal("BUILT_IN"), setting: settingSchema });
const textQuestionSchema = z.strictObject({ id: uuidSchema.optional(), kind: z.literal("TEXT"), prompt: promptSchema, setting: settingSchema });
const optionSchema = z.strictObject({ id: uuidSchema.optional(), label: z.string().trim().min(1).max(100) });
const choiceQuestionSchema = z.strictObject({
  id: uuidSchema.optional(),
  kind: z.literal("CHOICE"),
  prompt: promptSchema,
  options: z.array(optionSchema).min(2).max(20),
  setting: settingSchema,
});
const questionSchema = z.discriminatedUnion("kind", [builtInQuestionSchema, textQuestionSchema, choiceQuestionSchema]);

const sourceSchema = z.strictObject({
  kind: z.enum(["STARTER", "SAVED", "BLANK"]),
  id: z.string().trim().min(1).max(80).nullable().optional(),
  name: z.string().trim().min(1).max(120).nullable().optional(),
});

export const formInputSchema = z
  .strictObject({
    source: sourceSchema.optional(),
    questions: z.array(questionSchema).min(BUILT_IN_KEYS.length).max(BUILT_IN_KEYS.length + MAX_CUSTOM_QUESTIONS),
  })
  .superRefine((value, ctx) => {
    for (const key of BUILT_IN_KEYS) {
      const count = value.questions.filter((question) => question.kind === "BUILT_IN" && question.id === key).length;
      if (count !== 1) ctx.addIssue({ code: "custom", path: ["questions"], message: `List the built-in "${key}" question exactly once` });
    }
    const ids = new Set<string>();
    value.questions.forEach((question, index) => {
      if (question.kind === "BUILT_IN") return;
      if (question.id !== undefined) {
        if (ids.has(question.id)) ctx.addIssue({ code: "custom", path: ["questions", index, "id"], message: "Each question needs its own id" });
        ids.add(question.id);
      }
      if (question.kind !== "CHOICE") return;
      const labels = new Set<string>();
      const optionIds = new Set<string>();
      question.options.forEach((option, optionIndex) => {
        const label = option.label.toLowerCase();
        if (labels.has(label)) ctx.addIssue({ code: "custom", path: ["questions", index, "options", optionIndex, "label"], message: "Each choice must be different" });
        labels.add(label);
        if (option.id !== undefined) {
          if (optionIds.has(option.id)) ctx.addIssue({ code: "custom", path: ["questions", index, "options", optionIndex, "id"], message: "Each choice needs its own id" });
          optionIds.add(option.id);
        }
      });
    });
    // A holder's built-in details live on their guest profile, which needs a name (the existing holder-field rule).
    const name = value.questions.find((question) => question.kind === "BUILT_IN" && question.id === "name");
    if (name?.setting === "HIDDEN") {
      value.questions.forEach((question, index) => {
        if (question.kind === "BUILT_IN" && question.id !== "name" && question.setting !== "HIDDEN") {
          ctx.addIssue({ code: "custom", path: ["questions", index, "setting"], message: "With the name hidden, this detail can't be collected either" });
        }
      });
    }
  });

/** A ticket holder's answers to the custom questions: question id → text, or the chosen option's id. */
export const answersSchema = z
  .record(uuidSchema, z.string().trim().max(MAX_ANSWER_LENGTH))
  .refine((value) => Object.keys(value).length <= MAX_CUSTOM_QUESTIONS, `At most ${MAX_CUSTOM_QUESTIONS} answers`)
  .optional();

const formNameSchema = z.string().trim().min(1).max(120);

export const savedFormCreateSchema = z.strictObject({ name: formNameSchema, form: formInputSchema });
export const savedFormUpdateSchema = z
  .strictObject({ name: formNameSchema.optional(), form: formInputSchema.optional() })
  .refine((value) => value.name !== undefined || value.form !== undefined, "Send name, form or both");
export const savedFormCopySchema = z.strictObject({ name: formNameSchema.optional() });

/** A category key: lower case letters and digits joined by "-" (e.g. "conference"), as categories are matched. */
export const categoryKeySchema = z
  .string()
  .max(80)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lower-case letters and digits joined by -");

export const formParamsSchema = organizationIdParamsSchema.extend({ formId: uuidSchema });
export const formDefaultParamsSchema = organizationIdParamsSchema.extend({ categoryKey: categoryKeySchema });
const eventFormParamsSchema = organizationIdParamsSchema.extend({ eventId: uuidSchema });

export type FormInput = z.output<typeof formInputSchema>;
export type AnswersInput = z.output<typeof answersSchema>;
export type SavedFormCreateInput = z.output<typeof savedFormCreateSchema>;
export type SavedFormUpdateInput = z.output<typeof savedFormUpdateSchema>;

// One contract per endpoint (see middleware/validate.ts).
export const listFormsRequest = { params: organizationIdParamsSchema } satisfies RequestContract;
export const createFormRequest = { params: organizationIdParamsSchema, body: savedFormCreateSchema } satisfies RequestContract;
export const getFormRequest = { params: formParamsSchema } satisfies RequestContract;
export const updateFormRequest = { params: formParamsSchema, body: savedFormUpdateSchema } satisfies RequestContract;
export const copyFormRequest = { params: formParamsSchema, body: savedFormCopySchema } satisfies RequestContract;
export const deleteFormRequest = { params: formParamsSchema } satisfies RequestContract;
export const suggestFormRequest = {
  params: organizationIdParamsSchema,
  query: z.strictObject({ category: z.string().trim().max(80).optional() }),
} satisfies RequestContract;
export const listFormDefaultsRequest = { params: organizationIdParamsSchema } satisfies RequestContract;
export const setFormDefaultRequest = { params: formDefaultParamsSchema, body: z.strictObject({ form_id: uuidSchema }) } satisfies RequestContract;
export const clearFormDefaultRequest = { params: formDefaultParamsSchema } satisfies RequestContract;
export const getEventFormRequest = { params: eventFormParamsSchema } satisfies RequestContract;
export const saveEventFormRequest = { params: eventFormParamsSchema, body: z.strictObject({ form: formInputSchema }) } satisfies RequestContract;
