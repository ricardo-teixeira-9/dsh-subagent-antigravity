/**
 * Deterministic use-case matching over a delegation's task text.
 *
 * Scores each stored use case against the task description + prompt and picks
 * the best above a threshold. Pure and synchronous so the provider can call it
 * on every delegation without I/O. Ties break by insertion order (the table's
 * key order), which is stable for a given storage snapshot.
 *
 * @module dsh-subagent-antigravity/host/matching
 */

import type { UseCase } from './types.ts'

/** Minimum score (0..1) a use case must reach to be applied. */
export const MATCH_THRESHOLD = 0.34

/** Tokens too generic to carry signal on their own. */
const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'then', 'they', 'their',
  'will', 'into', 'your', 'you', 'our', 'out', 'has', 'have', 'are', 'was', 'were',
  'been', 'being', 'had', 'does', 'did', 'doing', 'done', 'can', 'could',
  'should', 'would', 'may', 'might', 'must', 'shall', 'not', 'but', 'all', 'any',
  'some', 'one', 'two', 'how', 'what', 'when', 'where', 'which', 'who', 'whom',
  'whose', 'why', 'please', 'need', 'want', 'like', 'just', 'also', 'very', 'more',
  'most', 'much', 'many', 'make', 'made', 'using', 'use', 'used', 'task', 'work',
  'code', 'file', 'files', 'project', 'repo', 'repository', 'directory', 'folder',
])

/** Lowercase, split on non-alphanumerics, drop stop words and short tokens. */
export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(token => token.length >= 3 && !STOP_WORDS.has(token))
}

/**
 * Score one use case against the task text.
 *
 * Signal sources, strongest first:
 * - an explicit keyword appearing as a whole token in the task: +0.5 each
 * - a description token appearing in the task: +0.12 each (capped at 0.6)
 * The score is clamped to [0, 1].
 *
 * @param useCase - the stored use case.
 * @param taskText - the delegation's description + prompt, lowercased outside.
 * @param taskTokens - precomputed tokens of `taskText`.
 * @returns a 0..1 score.
 */
export function scoreUseCase(useCase: UseCase, taskText: string, taskTokens: readonly string[]): number {
  const keywordSet = new Set(taskTokens)
  let score = 0
  for (const keyword of useCase.keywords) {
    const normalized = keyword.trim().toLowerCase()
    if (normalized === '') continue
    if (keywordSet.has(normalized)) score += 0.5
    else if (taskText.includes(normalized)) score += 0.25
  }
  const descriptionTokens = tokenize(useCase.description)
  if (descriptionTokens.length > 0) {
    const taskSet = new Set(taskTokens)
    let hits = 0
    for (const token of descriptionTokens) {
      if (taskSet.has(token)) hits += 1
    }
    score += Math.min(0.6, hits * 0.12)
  }
  return Math.max(0, Math.min(1, score))
}

/**
 * Pick the use case that best matches the task text.
 *
 * @param useCases - all stored use cases.
 * @param taskText - the delegation's description + prompt.
 * @returns the best use case and its score, or `undefined` when nothing clears
 *   {@link MATCH_THRESHOLD}.
 */
export function matchUseCase(
  useCases: readonly UseCase[],
  taskText: string,
): { readonly useCase: UseCase; readonly score: number } | undefined {
  const normalized = taskText.toLowerCase()
  const taskTokens = tokenize(normalized)
  if (taskTokens.length === 0) return undefined
  let best: { readonly useCase: UseCase; readonly score: number } | undefined
  for (const useCase of useCases) {
    const score = scoreUseCase(useCase, normalized, taskTokens)
    if (score < MATCH_THRESHOLD) continue
    if (best === undefined || score > best.score) best = { useCase, score }
  }
  return best
}