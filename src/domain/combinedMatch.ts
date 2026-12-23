import { computeHomography, projectPoint, solveLinearSystem } from './geometry'
import { focusMatch, type Pose } from './focus'
import type { AutoAnalyzeJob, AutoAnalyzeResult } from './analysisProtocol'

// "Combined" analysis. Faces on one flat surface share nearly the same grid
// error, so clear faces can tell us where to look for the texture on blurry
// ones. Only this alignment is shared. Every rotation is still read from its
// own face, because neighbouring blocks rotate independently.

const CLEAR_CONFIDENCE = 0.1
const MIN_CLEAR_FACES = 4
/** Enough faces to fit a surface reliably without slowing down large grids. */
const FACES_PER_SURFACE = 40
/** Largest distance, in texels, at which a face still agrees with the surface. */
const INLIER_DISTANCE = 0.6

export interface ShiftSample {
  u: number
  v: number
  dx: number
  dy: number
  weight: number
}

export type ShiftField = (u: number, v: number) => { dx: number; dy: number }

export interface MatchItem {
  job: AutoAnalyzeJob
  /** The 16x16 reference texture in each possible rotation. */
  refs: Uint8ClampedArray[]
}

/**
 * Choose unselected faces that can help align the selected ones: those on the
 * same surfaces, nearest first, until each surface has enough faces.
 */
export function neighbouringJobs(
  selected: AutoAnalyzeJob[],
  others: AutoAnalyzeJob[],
): AutoAnalyzeJob[] {
  const surfaces = new Map<string, { u: number; v: number }[]>()
  for (const { surface } of selected) {
    if (surface) surfaces.set(surface.id, [...(surfaces.get(surface.id) ?? []), surface])
  }
  return [...surfaces].flatMap(([id, faces]) => {
    const u = faces.reduce((sum, face) => sum + face.u, 0) / faces.length
    const v = faces.reduce((sum, face) => sum + face.v, 0) / faces.length
    const distance = ({ surface }: AutoAnalyzeJob) =>
      Math.hypot(surface!.u - u, surface!.v - v)
    return others
      .filter((job) => job.surface?.id === id)
      .sort((a, b) => distance(a) - distance(b))
      .slice(0, Math.max(0, FACES_PER_SURFACE - faces.length))
      .map((job) => ({ ...job, contextOnly: true }))
  })
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = sorted.length >> 1
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

/**
 * Fit shift = base + slopeU * u + slopeV * v to the clear faces of a surface.
 * Returns undefined when they do not agree well enough to be trusted.
 */
export function fitShiftField(samples: ShiftSample[]): ShiftField | undefined {
  if (samples.length < MIN_CLEAR_FACES) return undefined
  const us = samples.map((s) => s.u)
  const vs = samples.map((s) => s.v)
  const [minU, maxU, minV, maxV] = [
    Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs),
  ]
  const span = Math.max(1, maxU - minU, maxV - minV) / 2
  // Clamping stops the slopes from running away outside the area we measured.
  const terms = (u: number, v: number) => [
    1,
    (Math.max(minU, Math.min(maxU, u)) - (minU + maxU) / 2) / span,
    (Math.max(minV, Math.min(maxV, v)) - (minV + maxV) / 2) / span,
  ]
  // The median is a safe first guess: a few wrong faces barely move it.
  let x = [median(samples.map((s) => s.dx)), 0, 0]
  let y = [median(samples.map((s) => s.dy)), 0, 0]
  const field: ShiftField = (u, v) => {
    const t = terms(u, v)
    return {
      dx: t.reduce((sum, term, i) => sum + term * x[i], 0),
      dy: t.reduce((sum, term, i) => sum + term * y[i], 0),
    }
  }
  const error = (s: ShiftSample) => {
    const at = field(s.u, s.v)
    return Math.hypot(at.dx - s.dx, at.dy - s.dy)
  }
  for (let pass = 0; pass < 5; pass += 1) {
    // Small diagonal values favour a constant shift unless slopes are supported.
    const matrix = [[0.001, 0, 0], [0, 0.5, 0], [0, 0, 0.5]]
    const right = { x: [0, 0, 0], y: [0, 0, 0] }
    for (const s of samples) {
      const t = terms(s.u, s.v)
      // Faces far from the current fit lose influence on the next one.
      const weight = s.weight / (1 + (error(s) / 0.5) ** 2)
      for (let i = 0; i < 3; i += 1) {
        right.x[i] += weight * t[i] * s.dx
        right.y[i] += weight * t[i] * s.dy
        for (let j = 0; j < 3; j += 1) matrix[i][j] += weight * t[i] * t[j]
      }
    }
    x = solveLinearSystem(matrix, right.x)
    y = solveLinearSystem(matrix, right.y)
  }
  const agreeing = samples.filter((s) => error(s) <= INLIER_DISTANCE).length
  return agreeing >= MIN_CLEAR_FACES && agreeing >= samples.length * 0.6
    ? field
    : undefined
}

/** Move a face outline by a shift measured in texels (1/16 of a block). */
export function shiftQuad(
  quad: AutoAnalyzeJob['quad'],
  { dx, dy }: { dx: number; dy: number },
): AutoAnalyzeJob['quad'] {
  const corners: AutoAnalyzeJob['quad'] = [
    { x: 0, y: 0 }, { x: 16, y: 0 }, { x: 16, y: 16 }, { x: 0, y: 16 },
  ]
  // The homography keeps perspective: one texel is smaller on distant blocks.
  const h = computeHomography(corners, quad)
  return corners.map((p) =>
    projectPoint(h, { x: p.x + dx, y: p.y + dy }),
  ) as AutoAnalyzeJob['quad']
}

/** Merge the detailed matcher's answer with the original gradient matcher's. */
export function combineMatches(
  focus: AutoAnalyzeResult,
  fast: AutoAnalyzeResult,
): AutoAnalyzeResult {
  const focusTop = focus.scores[0]
  const fastTop = fast.scores[0]
  if (!focusTop || !fastTop) return focus
  const focusClear = !focus.warning && focus.confidence >= CLEAR_CONFIDENCE
  const fastClear = fastTop.score > 0.25 && fast.confidence > 0.16

  // Part of this face is hidden or cut off. Keep it only when both matchers
  // clearly read the same rotation from what is left.
  if (focus.warning === 'Clipped' || focus.warning === 'Possible obstruction') {
    return fastClear && focusTop.variant === fastTop.variant
      ? { ...focus, warning: undefined, confidence: fast.confidence * 0.7 }
      : focus
  }

  if (focusTop.variant === fastTop.variant) {
    if (!focusClear && !fastClear) {
      if (focus.warning || fastTop.score <= 0.18 || fast.confidence <= 0.08) return focus
      const boost = Math.min(0.08, fast.confidence * 0.45, focus.confidence)
      return { ...focus, confidence: focus.confidence + boost }
    }
    return {
      ...focus,
      warning: undefined,
      confidence: Math.max(focus.confidence, fastClear ? fast.confidence * 0.85 : 0),
    }
  }
  if (focusClear && fastClear) {
    return { ...focus, warning: 'Conflicting rotations', confidence: 0 }
  }
  if (fastClear) {
    return { ...fast, warning: undefined, confidence: fast.confidence * 0.7 }
  }
  return focusClear ? { ...focus, confidence: focus.confidence * 0.85 } : focus
}

/** Run both passes. Returns one result per selected face, in the original order. */
export async function combinedMatch(
  image: ImageData,
  items: MatchItem[],
  fastMatch: (job: AutoAnalyzeJob) => Promise<AutoAnalyzeResult>,
): Promise<AutoAnalyzeResult[]> {
  // Pass 1: match every face alone and remember where its texture was found.
  const first = items.map(({ job, refs }) => focusMatch(image, job, refs, true))

  const samples = new Map<string, ShiftSample[]>()
  items.forEach(({ job }, index) => {
    const { pose, warning, confidence } = first[index]
    if (!job.surface || !pose || warning || confidence < CLEAR_CONFIDENCE) return
    const { id, u, v } = job.surface
    const list = samples.get(id) ?? []
    list.push({ u, v, dx: pose.dx, dy: pose.dy, weight: Math.min(confidence, 0.4) })
    samples.set(id, list)
  })
  const fields = new Map(
    [...samples].map(([id, list]) => [id, fitShiftField(list)] as const),
  )

  // Pass 2: look again, but only near the shift its surface predicts.
  const results: AutoAnalyzeResult[] = []
  for (const [index, { job, refs }] of items.entries()) {
    if (job.contextOnly) continue
    const shift = job.surface && fields.get(job.surface.id)?.(job.surface.u, job.surface.v)
    if (!shift) {
      results.push(combineMatches(first[index], await fastMatch(job)))
      continue
    }
    const near: Pose = { ...shift, sx: 0, sy: 0 }
    results.push(
      combineMatches(
        focusMatch(image, job, refs, false, near),
        await fastMatch({ ...job, quad: shiftQuad(job.quad, shift) }),
      ),
    )
  }
  return results
}
