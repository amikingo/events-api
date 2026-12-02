import type { HolderFieldKey, HolderFields, HolderFieldSetting, RegistrationMode } from "../models/event.js";

/**
 * An event's attendee registration form (2 December 2026): what each ticket holder is asked, in order. Pure rules,
 * shared by checkout, the single-registration routes, printed batches and the event's responses.
 *
 * - The five built-in details (name, mobile, email, affiliation, country) keep their storage on the guest profile and
 *   their existing rules (`holderFieldIssues`); every form lists all five, hidden ones included, so their place in the
 *   order is kept.
 * - Custom questions are short text or multiple choice. Their answers live on the ticket (`registration.form_answers`),
 *   with the wording that applied when the guest answered, so later edits never change an answer.
 * - Each question is HIDDEN (not asked, an answer is refused), OPTIONAL (asked, may be blank) or REQUIRED (asked, needed
 *   for every ticket holder). Required implies shown.
 * - An event saved before this feature has no form: `effectiveForm` builds the same behaviour from its
 *   `registration_mode` and `holder_fields`.
 */

export const BUILT_IN_KEYS = ["name", "mobile", "email", "affiliation", "country"] as const satisfies readonly HolderFieldKey[];
export type QuestionSetting = HolderFieldSetting;

export type BuiltInQuestion = { id: HolderFieldKey; kind: "BUILT_IN"; setting: QuestionSetting };
export type TextQuestion = { id: string; kind: "TEXT"; prompt: string; setting: QuestionSetting };
export type ChoiceOption = { id: string; label: string };
export type ChoiceQuestion = { id: string; kind: "CHOICE"; prompt: string; options: ChoiceOption[]; setting: QuestionSetting };
export type CustomQuestion = TextQuestion | ChoiceQuestion;
export type FormQuestion = BuiltInQuestion | CustomQuestion;

/** What a form was based on, so the editor can say "Based on Conference (your default)". */
export type FormSource = { kind: "STARTER" | "SAVED" | "BLANK"; id: string | null; name: string | null };

export type RegistrationForm = { version: 1; source: FormSource; questions: FormQuestion[] };

/** One answer to a custom question, as kept on the ticket: the question's wording then, and the chosen option. */
export type FormAnswer = {
  question_id: string;
  kind: "TEXT" | "CHOICE";
  prompt: string;
  /** The text, or the chosen option's label. */
  value: string;
  option_id: string | null;
};

/** A holder's answers as sent: question id → text, or the chosen option's id. */
export type AnswerInput = Record<string, string>;

export type AnswerIssue = { path: string; message: string; code: "required" | "not_collected" | "invalid_choice" };

export const MAX_CUSTOM_QUESTIONS = 20;
export const MAX_ANSWER_LENGTH = 500;

const LABELS: Record<HolderFieldKey, string> = { name: "Name", mobile: "Mobile number", email: "Email", affiliation: "Organization or affiliation", country: "Country" };

const isCustom = (question: FormQuestion): question is CustomQuestion => question.kind !== "BUILT_IN";
const given = (value: string | null | undefined): value is string => typeof value === "string" && value.trim() !== "";

/** A built-in question's label, or a custom question's prompt. */
export function questionLabel(question: FormQuestion): string {
  return question.kind === "BUILT_IN" ? LABELS[question.id] : question.prompt;
}

/** The five built-ins with these settings, in their usual order, and no custom questions. */
function builtIns(settings: HolderFields): BuiltInQuestion[] {
  return BUILT_IN_KEYS.map((id) => ({ id, kind: "BUILT_IN", setting: settings[id] }));
}

const ALL_HIDDEN: HolderFields = { name: "HIDDEN", mobile: "HIDDEN", email: "HIDDEN", affiliation: "HIDDEN", country: "HIDDEN" };

/** A form that asks nothing: today's quick checkout, buyer contact once. */
export function blankForm(source: FormSource = { kind: "BLANK", id: null, name: null }): RegistrationForm {
  return { version: 1, source, questions: builtIns(ALL_HIDDEN) };
}

/** The behaviour of an event saved before forms existed: QUICK asks nothing; DETAILED asks the built-ins as set. */
export function legacyForm(mode: RegistrationMode, holderFields: HolderFields): RegistrationForm {
  if (mode === "QUICK") return blankForm();
  return { version: 1, source: { kind: "BLANK", id: null, name: null }, questions: builtIns(holderFields) };
}

/** The form an event uses: its own copy, or the one its older settings describe. */
export function effectiveForm(event: { registration_form: RegistrationForm | null; registration_mode: RegistrationMode; holder_fields: HolderFields }): RegistrationForm {
  return event.registration_form ?? legacyForm(event.registration_mode, event.holder_fields);
}

/** The settings older code reads, kept in step with the form: built-in settings, and QUICK when nothing is asked. */
export function derivedSettings(form: RegistrationForm): { holder_fields: HolderFields; registration_mode: RegistrationMode } {
  const holder_fields = { ...ALL_HIDDEN };
  for (const question of form.questions) if (question.kind === "BUILT_IN") holder_fields[question.id] = question.setting;
  return { holder_fields, registration_mode: collectsAttendees(form) ? "DETAILED" : "QUICK" };
}

/** The questions an attendee sees, in order. */
export function visibleQuestions(form: RegistrationForm): FormQuestion[] {
  return form.questions.filter((question) => question.setting !== "HIDDEN");
}

/** Whether each ticket holder is asked anything (else: the quick checkout, no holders). */
export function collectsAttendees(form: RegistrationForm): boolean {
  return visibleQuestions(form).length > 0;
}

/** The questions every ticket holder must answer, for "unnamed tickets can't be printed" (built-in and custom). */
export function requiredQuestions(form: RegistrationForm): Array<{ id: string; label: string }> {
  return form.questions.filter((question) => question.setting === "REQUIRED").map((question) => ({ id: question.id, label: questionLabel(question) }));
}

/**
 * The problems with one holder's answers to the custom questions, each naming the ticket (`ticket`, e.g. "Ticket 2
 * (VIP)") and the question. A hidden or unknown question is refused; a choice must be one of its options; a required
 * question must be answered.
 */
export function answerIssues(form: RegistrationForm, answers: AnswerInput | undefined, pathPrefix: string, ticket: string): AnswerIssue[] {
  const issues: AnswerIssue[] = [];
  const byId = new Map(form.questions.filter(isCustom).map((question) => [question.id, question]));
  const sent = answers ?? {};
  for (const [id, value] of Object.entries(sent)) {
    const question = byId.get(id);
    if (!question || question.setting === "HIDDEN") {
      if (given(value)) issues.push({ path: `${pathPrefix}.${id}`, message: `${ticket}: this event doesn't ask that question`, code: "not_collected" });
      continue;
    }
    if (question.kind === "CHOICE" && given(value) && !question.options.some((option) => option.id === value)) {
      issues.push({ path: `${pathPrefix}.${id}`, message: `${ticket}: choose one of the listed answers to “${question.prompt}”`, code: "invalid_choice" });
    }
  }
  for (const question of byId.values()) {
    if (question.setting === "REQUIRED" && !given(sent[question.id])) {
      issues.push({ path: `${pathPrefix}.${question.id}`, message: `${ticket}: answer “${question.prompt}”`, code: "required" });
    }
  }
  return issues;
}

/** The answers kept on the ticket: each answered visible custom question with its wording now. Null when none. */
export function snapshotAnswers(form: RegistrationForm, answers: AnswerInput | undefined): FormAnswer[] | null {
  if (!answers) return null;
  const kept: FormAnswer[] = [];
  for (const question of form.questions) {
    if (!isCustom(question) || question.setting === "HIDDEN") continue;
    const value = answers[question.id];
    if (!given(value)) continue;
    if (question.kind === "TEXT") {
      kept.push({ question_id: question.id, kind: "TEXT", prompt: question.prompt, value: value.trim(), option_id: null });
    } else {
      const option = question.options.find((candidate) => candidate.id === value);
      if (option) kept.push({ question_id: question.id, kind: "CHOICE", prompt: question.prompt, value: option.label, option_id: option.id });
    }
  }
  return kept.length > 0 ? kept : null;
}

/** "Ticket 2 (VIP)": how an issue names the ticket it's about (1-based across the whole order). */
export function ticketLabel(position: number, ticketTypeName: string): string {
  return `Ticket ${position} (${ticketTypeName})`;
}

/** The key categories are matched by: lower case, letters and digits joined by "-" (the website's own category id). */
export function categoryKey(category: string | null | undefined): string | null {
  const key = (category ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return key === "" ? null : key;
}

/**
 * The platform's starting examples, offered when an organizer has no default of their own for the category. Read only:
 * applying one copies it into the event; editing it means saving it as the organizer's own form.
 * - Festival: no attendee questions (buyer contact once, quick checkout).
 * - Conference: each attendee's name and organization or affiliation.
 */
export const STARTERS: ReadonlyArray<{ key: string; name: string; form: RegistrationForm }> = [
  { key: "festival", name: "Festival", form: { version: 1, source: { kind: "STARTER", id: "festival", name: "Festival" }, questions: builtIns(ALL_HIDDEN) } },
  {
    key: "conference",
    name: "Conference",
    form: {
      version: 1,
      source: { kind: "STARTER", id: "conference", name: "Conference" },
      questions: builtIns({ name: "REQUIRED", mobile: "HIDDEN", email: "HIDDEN", affiliation: "REQUIRED", country: "HIDDEN" }),
    },
  },
];

export function starterFor(key: string | null): (typeof STARTERS)[number] | null {
  return STARTERS.find((starter) => starter.key === key) ?? null;
}
