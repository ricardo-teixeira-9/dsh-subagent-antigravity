/**
 * Durable storage for Antigravity use cases.
 *
 * One table (`use_cases`) keyed by use-case id, validated by a zod schema at
 * the durable boundary. Domain and table names follow the storage backend's
 * `^[a-z][a-z0-9_]*$` rule.
 *
 * @module dsh-subagent-antigravity/host/domain
 */

import { z } from 'zod'
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'
import type { UseCase } from './types.ts'

const useCaseSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  description: z.string(),
  keywords: z.array(z.string()),
  model: z.string(),
  effort: z.string(),
  mode: z.string(),
  sandbox: z.boolean(),
  // Backward compatibility: records stored before the per-use-case preset
  // feature lack the field; default to '' ("inherit the plugin-level config").
  permissionPreset: z.string().default(''),
  createdAt: z.number(),
  updatedAt: z.number(),
})

export const useCaseDomain = defineDomain({
  name: 'antigravity_use_cases',
  version: 1,
  // The zod input type has `permissionPreset: string | undefined` (it defaults
  // to '' for legacy records) while UseCase.permissionPreset is a required
  // string; the cast bridges that deliberate gap.
  tables: { use_cases: domainTable<string, UseCase>(useCaseSchema as z.ZodType<UseCase>) },
})

export type UseCaseDomain = typeof useCaseDomain