import type {
  CandidateScore,
  CandidateTransform,
  GrassTintSettings,
  Point2,
  ResourcePackSettings,
} from './types'

export interface AutoAnalyzeJob {
  evidenceId: string
  quad: [Point2, Point2, Point2, Point2]
  referenceUrl: string
  animationTick?: number
  grassTint?: GrassTintSettings
  transforms: CandidateTransform[]
  /** Flat surface this face lies on, and its block position on that surface. */
  surface?: { id: string; u: number; v: number }
  /** Helps align its neighbours but was not selected, so it gets no result. */
  contextOnly?: boolean
}

export interface AutoAnalyzeRequest {
  mode?: import('./focus').Mode
  type: 'analyze'
  requestId: string
  sourceUrl: string
  size: number
  jobs: AutoAnalyzeJob[]
  resourcePack?: ResourcePackSettings
}

export interface AutoAnalyzeResult {
  evidenceId: string
  scores: CandidateScore[]
  warning?: string
  confidence: number
  /** Shift and scale at which the texture was found, in texels. */
  pose?: import('./focus').Pose
}

export interface AutoAnalyzeResponse {
  type: 'result' | 'error'
  requestId: string
  results: AutoAnalyzeResult[]
  error?: string
}
