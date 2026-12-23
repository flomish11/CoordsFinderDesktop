import { describe, expect, it } from 'vitest'
import { combineMatches, combinedMatch, fitShiftField, neighbouringJobs, shiftQuad } from './combinedMatch'
import { currentMode, saveMode } from './focus'
import { surfacePosition } from './geometry'
import { transformPixels } from './imageAnalysis'
import type { AutoAnalyzeJob, AutoAnalyzeResult } from './analysisProtocol'

const result = (
  variant: number, confidence: number, warning?: string, score = 0.6,
): AutoAnalyzeResult => ({
  evidenceId: 'face',
  scores: [{ variant, score }, { variant: (variant + 1) % 4, score: score - confidence }],
  confidence,
  warning,
})

describe('surface alignment', () => {
  const samples = Array.from({ length: 16 }, (_, i) => ({
    u: i % 4, v: i >> 2, dx: 1 + 0.2 * (i % 4), dy: -0.5, weight: 0.3,
  }))

  it('recovers a shift that changes across the surface despite outliers', () => {
    const noisy = samples.map((s, i) => (i === 5 || i === 10 ? { ...s, dx: -2, dy: 2 } : s))
    const at = fitShiftField(noisy)!(3, 1)
    expect(at.dx).toBeCloseTo(1.6, 0)
    expect(Math.abs(at.dx - 1.6)).toBeLessThan(0.25)
    expect(Math.abs(at.dy + 0.5)).toBeLessThan(0.25)
  })

  it('does not extrapolate beyond the measured faces', () => {
    const field = fitShiftField(samples)!
    expect(field(50, 1)).toEqual(field(3, 1))
  })

  it('declines when there are too few faces or they disagree', () => {
    expect(fitShiftField(samples.slice(0, 3))).toBeUndefined()
    const scattered = samples.map((s, i) => ({ ...s, dx: 2 * Math.cos(i * 2.4), dy: 2 * Math.sin(i * 2.4) }))
    expect(fitShiftField(scattered)).toBeUndefined()
  })

  it('moves a quad by sixteenths of a block', () => {
    const quad: AutoAnalyzeJob['quad'] = [
      { x: 0, y: 0 }, { x: 64, y: 0 }, { x: 64, y: 64 }, { x: 0, y: 64 },
    ]
    const [corner] = shiftQuad(quad, { dx: 1, dy: -2 })
    expect(corner.x).toBeCloseTo(4)
    expect(corner.y).toBeCloseTo(-8)
  })

  it('groups only coplanar faces with the same normal', () => {
    const at = (x: number, y: number, z: number, ny = 1) =>
      surfacePosition({ id: '', blockCoordinate: { x, y, z }, normal: { x: 0, y: ny, z: 0 } })
    expect(at(1, 5, 2)).toMatchObject({ id: at(4, 5, 9).id, u: 1, v: 2 })
    expect(at(1, 6, 2).id).not.toBe(at(1, 5, 2).id)
    expect(at(1, 5, 2, -1).id).not.toBe(at(1, 5, 2).id)
  })
})

it('adds the nearest unselected faces from the same surface only', () => {
  const job = (id: string, u: number, evidenceId: string): AutoAnalyzeJob => ({
    evidenceId, referenceUrl: '', transforms: [], surface: { id, u, v: 0 },
    quad: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }],
  })
  const wall = Array.from({ length: 100 }, (_, i) => job('wall', 100 - i, `wall-${100 - i}`))
  const context = neighbouringJobs([job('wall', 0, 'selected')], [job('floor', 0, 'floor'), ...wall])
  expect(context).toHaveLength(39)
  expect(context[0]).toMatchObject({ evidenceId: 'wall-1', contextOnly: true })
  expect(context.every((face) => face.surface?.id === 'wall')).toBe(true)
})

it('starts on Combined even if an older version saved another mode', () => {
  localStorage.clear()
  localStorage.setItem('analysis-mode', 'Accurate')
  expect(currentMode()).toBe('Combined')
  saveMode('Deep')
  expect(currentMode()).toBe('Deep')
  localStorage.clear()
})

describe('combining both matchers', () => {
  it('uses the clear matcher when the other is unsure', () => {
    const combined = combineMatches(result(2, 0.02), result(1, 0.4))
    expect(combined.scores[0].variant).toBe(1)
    expect(combined.confidence).toBeCloseTo(0.28)
  })

  it('leaves clear disagreement to the user', () => {
    expect(combineMatches(result(2, 0.4), result(1, 0.4)))
      .toMatchObject({ warning: 'Conflicting rotations', confidence: 0 })
  })

  it('overrules an obstruction warning only on clear agreement', () => {
    const covered = result(2, 0, 'Possible obstruction')
    expect(combineMatches(covered, result(2, 0.4)).warning).toBeUndefined()
    for (const fast of [result(1, 0.4), result(2, 0.05)]) {
      expect(combineMatches(covered, fast)).toBe(covered)
    }
  })
})

it('uses clear neighbours to align a face, but keeps rotations separate', async () => {
  const tile = new Uint8ClampedArray(1024)
  for (let i = 0; i < 256; i += 1) {
    tile.fill(65 + Math.floor(55 * Math.sin(i * 13.231 + i * i)), 4 * i, 4 * i + 4)
  }
  const transforms: AutoAnalyzeJob['transforms'] = ['identity', 'rotate90', 'rotate180', 'rotate270']
  const refs = transforms.map((transform) => transformPixels(tile, 16, transform))
  // Six 64px blocks in a row, all outlined 4px (one texel) too far right.
  const variants = [0, 3, 1, 2, 2, 0]
  const width = 420
  const data = new Uint8ClampedArray(width * 72 * 4).fill(100)
  for (let y = 0; y < 64; y += 1) for (let x = 0; x < 384; x += 1) {
    const value = refs[variants[x >> 6]][4 * (((x & 63) >> 2) + 16 * (y >> 2))]
    data.fill(value, 4 * (y * width + x), 4 * (y * width + x) + 4)
  }
  const items = variants.map((_, i) => ({
    refs,
    job: {
      evidenceId: String(i), referenceUrl: '', transforms,
      quad: [
        { x: 64 * i + 4, y: 0 }, { x: 64 * i + 68, y: 0 },
        { x: 64 * i + 68, y: 64 }, { x: 64 * i + 4, y: 64 },
      ] as AutoAnalyzeJob['quad'],
      surface: { id: 'wall', u: i, v: 0 },
    },
  }))
  const quads: AutoAnalyzeJob['quad'][] = []
  const results = await combinedMatch({ data, width, height: 72 } as ImageData, items, async (job) => {
    quads.push(job.quad)
    return { ...result(0, 0), evidenceId: job.evidenceId }
  })
  expect(results.map((r) => r.scores[0].variant)).toEqual(variants)
  expect(results.map((r) => r.evidenceId)).toEqual(['0', '1', '2', '3', '4', '5'])
  // Selecting one face gives one result, still aligned by its neighbours.
  const single = await combinedMatch({ data, width, height: 72 } as ImageData,
    items.map((item, i) => ({ ...item, job: { ...item.job, contextOnly: i !== 2 } })),
    async (job) => ({ ...result(0, 0), evidenceId: job.evidenceId }))
  expect(single).toEqual([results[2]])
  // The gradient matcher receives outlines moved back onto the real blocks.
  quads.forEach((quad, i) => expect(Math.abs(quad[0].x - 64 * i)).toBeLessThan(1.5))
})
