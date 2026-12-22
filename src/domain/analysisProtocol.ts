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
}

export interface AutoAnalyzeResponse {
  type: 'result' | 'error'
  requestId: string
  results: AutoAnalyzeResult[]
  error?: string
}
