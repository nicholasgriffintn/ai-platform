import z from "zod/v4";

export const checkoutSchema = z.object({
  plan_id: z.string(),
  success_url: z.url(),
  cancel_url: z.url(),
});

export const checkoutSessionResponseSchema = z.object({
  session_id: z.string(),
  url: z.string(),
});

export const subscriptionStatusSchema = z.object({
  status: z.string(),
  cancel_at_period_end: z.boolean(),
  trial_end: z.number().nullable(),
  current_period_end: z.number().nullable().optional(),
  cancel_at: z.number().nullable().optional(),
  days_until_due: z.number().optional(),
  currency: z.string().optional(),
  items: z
    .object({
      data: z.array(
        z.object({
          current_period_start: z.number(),
          current_period_end: z.number(),
          price: z.object({
            unit_amount: z.number().nullable(),
            recurring: z.object({ interval: z.string() }).nullable(),
          }),
        }),
      ),
    })
    .optional(),
});

export const billingPortalSchema = z.object({
  return_url: z.url(),
});

export const billingPortalResponseSchema = z.object({
  url: z.string(),
});

export const updateSubscriptionSchema = z
  .object({
    overage_enabled: z.boolean().optional(),
    cancel_at_period_end: z.boolean().optional(),
  })
  .refine(
    (update) => update.overage_enabled !== undefined || update.cancel_at_period_end !== undefined,
    { error: "Set overage_enabled or cancel_at_period_end" },
  );

export const subscriptionUpdateResponseSchema = z.object({
  overage_enabled: z.boolean().optional(),
  status: z.string().optional(),
  cancel_at_period_end: z.boolean().optional(),
  days_until_due: z.number().optional(),
});

export type SubscriptionStatus = z.infer<typeof subscriptionStatusSchema>;
export type UpdateSubscription = z.infer<typeof updateSubscriptionSchema>;
export type SubscriptionUpdateResponse = z.infer<typeof subscriptionUpdateResponseSchema>;
