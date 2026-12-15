import { z } from 'zod'

export const QashierDatasetEnum = z.enum([
  'CASH_MANAGEMENT',
  'SALES',
  'DAILY_REPORT',
  'CUSTOMERS',
])

export const QashierSourceModeEnum = z.enum([
  'ACTIVE_POLL',
  'PASSIVE_CAPTURE',
  'MANUAL_SYNC',
])

export const qashierDailyReportInputSchema = z.object({
  reportDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'reportDate must be YYYY-MM-DD (Asia/Manila)'),
  salesInfo: z.record(z.string(), z.unknown()),
  salesChart: z.record(z.string(), z.unknown()).nullable().optional(),
  latestTransactionTime: z.number().nullable().optional(),
})

export const qashierSyncPayloadSchema = z
  .object({
    dataset: QashierDatasetEnum,
    sourceMode: QashierSourceModeEnum.default('ACTIVE_POLL'),
    qashierClientId: z.string().min(1).default('SA0UpMfUUMYBereWjWtf'),
    qashierStoreId: z.string().min(1).optional(),
    windowStart: z.string().optional(),
    windowEnd: z.string().optional(),
    records: z.array(z.unknown()).max(5000).optional(),
    report: qashierDailyReportInputSchema.optional(),
  })
  .superRefine((val, ctx) => {
    if (val.dataset === 'DAILY_REPORT') {
      if (!val.report) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'report payload is required when dataset is DAILY_REPORT',
          path: ['report'],
        })
      }
      if (!val.qashierStoreId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'qashierStoreId is required when dataset is DAILY_REPORT',
          path: ['qashierStoreId'],
        })
      }
      return
    }

    if (!val.records) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'records array is required for CASH_MANAGEMENT, SALES, and CUSTOMERS datasets',
        path: ['records'],
      })
    }

    if ((val.dataset === 'CASH_MANAGEMENT' || val.dataset === 'SALES') && !val.qashierStoreId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'qashierStoreId is required for CASH_MANAGEMENT and SALES datasets',
        path: ['qashierStoreId'],
      })
    }
  })

export type QashierSyncPayload = z.infer<typeof qashierSyncPayloadSchema>
