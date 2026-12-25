export type MediaKind = 'photo' | 'video'

export interface ExifMeta {
  make?: string
  model?: string
  lens?: string
  fNumber?: number
  exposureTime?: number
  iso?: number
  focalLength?: number
  orientation?: number
  fromExif: boolean
}

export interface EditRecipe {
  rotate: number
  straighten: number
  crop: { x: number; y: number; w: number; h: number } | null
  brightness: number
  contrast: number
  exposure: number
  highlights: number
  shadows: number
  saturation: number
  sharpness: number
  annotate: Annotation[]
  updatedAt: number
}

export interface Annotation {
  id: string
  kind: 'arrow' | 'box' | 'text' | 'redact'
  color: string
  /** normalised 0..1 coordinates */
  x1: number
  y1: number
  x2: number
  y2: number
  text?: string
}

export interface MediaRecord {
  id: string
  /** Coordinates recorded at capture, when the setting is on. */
  lat?: number
  lon?: number
  place?: string
  kind: MediaKind
  mime: string
  ext: string
  bytes: number
  width: number
  height: number
  createdAt: number
  importedAt: number
  caseId: string | null
  favorite: boolean
  deletedAt: number | null
  source: 'integrated' | 'sensor' | 'system' | 'import'
  sha256: string
  verifiedAt: number
  encrypted: boolean
  originalName?: string
  exif: ExifMeta
  durationSec?: number
  hasAudio?: boolean
  edit?: EditRecipe
  exportedAt?: number
  missing?: boolean
  checksumBad?: boolean
  quarantined?: boolean
}

export interface CaseRecord {
  id: string
  number: string
  title?: string
  incidentType?: string
  officer?: string
  agency?: string
  notes?: string
  location?: string
  incidentDate?: string
  createdAt: number
  updatedAt: number
  archived: boolean
}

export interface PendingSave {
  id: string
  desc: string
  startedAt: number
}

export interface AuditEvent {
  seq?: number
  at: number
  kind: string
  mediaId?: string
  caseId?: string
  detail?: string
}

export interface Settings {
  theme: 'system' | 'light' | 'dark'
  captureMethod: 'integrated' | 'system'
  grid: boolean
  level: boolean
  aspect: 'original' | '4:3' | '16:9' | '1:1'
  /** A look applied to the saved file. */
  /** Prefix for generated case numbers, e.g. "25-". */
  casePrefix: string
  /** Next number to hand out for that prefix. */
  caseNext: number
  /** Burn date, time, case and place into the photo. */
  stamp: boolean
  /** Record coordinates with each capture. */
  gps: boolean
  look: 'none' | 'vivid' | 'mono' | 'warm'
  /** Shoot by itself every N seconds while the preview is up. */
  autoEvery: 0 | 5 | 10
  /** Output encoding for stills. */
  format: 'jpeg' | 'png' | 'webp'
  mirrorFront: boolean
  selfTimer: 0 | 3 | 10
  burst: boolean
  videoResolution: '1080' | '720' | '2160'
  videoFps: 30 | 60
  quality: number
  lockEnabled: boolean
  biometric: boolean
  lockTimeout: number
  passphraseSet: boolean
  lowStorageWarnMb: number
  lowStorageBlockMb: number
  filenameWithCase: boolean
  exportManifest: boolean
  exportChecksums: boolean
  exportMetadata: boolean
  /** Days after export before an item moves to the trash. 0 keeps it. */
  retentionDays: 0 | 30 | 60 | 90
  workEmail: string
  defaultIncidentType: string
  officer: string
  agency: string
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  // The sheet is the default: it hands off to the iPhone's own camera, keeps the
  // full-resolution still and never opens a browser camera stream.
  captureMethod: 'integrated',
  grid: true,
  level: true,
  aspect: 'original',
  casePrefix: '',
  caseNext: 1,
  stamp: false,
  gps: false,
  look: 'none',
  autoEvery: 0,
  format: 'jpeg',
  mirrorFront: true,
  selfTimer: 0,
  burst: false,
  videoResolution: '1080',
  videoFps: 30,
  quality: 0.94,
  lockEnabled: false,
  biometric: false,
  lockTimeout: 60_000,
  passphraseSet: false,
  lowStorageWarnMb: 400,
  lowStorageBlockMb: 90,
  filenameWithCase: true,
  exportManifest: true,
  exportChecksums: true,
  exportMetadata: true,
  retentionDays: 30,
  workEmail: '',
  defaultIncidentType: '',
  officer: '',
  agency: '',
}
