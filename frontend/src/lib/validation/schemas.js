import { z } from "zod";

export const PROJECT_STACKS = ["NESTJS", "FASTAPI", "UNKNOWN"];
export const INCIDENT_STATES = [
  "DETECTED",
  "ANALYZING",
  "SUSPECT_FOUND",
  "NOTIFIED",
  "RESOLVED",
  "DISMISSED",
];
export const INCIDENT_SEVERITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
export const NOTIFICATION_CHANNELS = ["TELEGRAM", "EMAIL"];

export const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters."),
});

export const registerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters."),
  email: z.string().trim().email("Enter a valid email address."),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters."),
});

export const sendOtpSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
});

export const verifyOtpSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  otp: z
    .string()
    .trim()
    .length(6, "Verification code must be 6 characters."),
});

export const resetPasswordSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  otp: z
    .string()
    .trim()
    .length(6, "Reset code must be 6 characters."),
  newPassword: z
    .string()
    .min(8, "New password must be at least 8 characters."),
});

export const createProjectSchema = z.object({
  githubRepoFullName: z
    .string()
    .trim()
    .regex(
      /^[^/\s]+\/[^/\s]+$/,
      "Repository must be in the form owner/repo."
    ),
});

export const updateProjectSchema = z.object({
  name: z.string().trim().min(1, "Project name cannot be empty.").optional(),
  stack: z.enum(PROJECT_STACKS).optional(),
  lokiLabels: z.record(z.string(), z.string()).nullable().optional(),
  prometheusJob: z.string().trim().nullable().optional(),
});

export const updateIncidentStateSchema = z.object({
  state: z.enum(INCIDENT_STATES),
  reason: z.string().trim().optional(),
});

export const updateNotificationSettingsSchema = z.object({
  telegramEnabled: z.boolean().optional(),
  telegramChatId: z
    .union([
      z
        .string()
        .trim()
        .regex(/^-?\d+$/, "Telegram chat ID must be a valid numeric ID."),
      z.literal(""),
      z.null(),
    ])
    .transform((val) => (val === "" ? null : val))
    .optional(),
  emailEnabled: z.boolean().optional(),
  extraEmailRecipients: z
    .array(z.string().trim().email("Each recipient must be a valid email."))
    .max(20, "Maximum 20 extra email recipients allowed.")
    .optional(),
  cooldownMinutes: z.coerce
    .number()
    .int("Cooldown must be a whole number.")
    .min(0, "Cooldown cannot be negative.")
    .max(10080, "Cooldown cannot exceed 10080 minutes (7 days).")
    .optional(),
  minSeverity: z.enum(INCIDENT_SEVERITIES).optional(),
});

export const sendTestNotificationSchema = z.object({
  channel: z.enum(NOTIFICATION_CHANNELS),
});

/**
 * Validates input against a Zod schema and returns field-level errors + firstError.
 */
export function validateWithSchema(schema, input) {
  const result = schema.safeParse(input);
  if (result.success) {
    return { success: true, data: result.data, errors: {}, firstError: null };
  }

  const errors = {};
  for (const issue of result.error.issues) {
    const key = issue.path.join(".") || "_form";
    if (!errors[key]) {
      errors[key] = issue.message;
    }
  }

  const firstError = result.error.issues[0]?.message || "Validation failed.";
  return { success: false, data: null, errors, firstError };
}

