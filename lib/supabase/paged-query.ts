export type PagedQueryResult = {
  data: unknown[] | null
  count?: number | null
  error: unknown
}

/**
 * Fetches all rows up to `maxRows` across PostgREST 1,000-row page limits in parallel chunks.
 */
export async function fetchPagedQuery<T>(
  buildPage: (from: number, to: number) => PromiseLike<PagedQueryResult>,
  maxRows = 5000
): Promise<T[]> {
  const chunk = 1000
  const first = await buildPage(0, chunk - 1)
  if (first.error || !first.data || first.data.length === 0) return []

  const results: T[] = [...(first.data as T[])]
  if (first.data.length < chunk) return results

  const totalTarget = first.count ? Math.min(first.count, maxRows) : maxRows
  const ranges: Array<[number, number]> = []
  for (let from = chunk; from < totalTarget; from += chunk) {
    ranges.push([from, Math.min(from + chunk - 1, totalTarget - 1)])
  }
  if (ranges.length === 0) return results

  const pages = await Promise.all(ranges.map(([f, t]) => buildPage(f, t)))
  for (const p of pages) {
    if (!p.error && p.data && p.data.length > 0) {
      results.push(...(p.data as T[]))
    }
  }
  return results
}
