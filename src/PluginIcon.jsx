import {
  AmazonLogo,
  AndroidLogo,
  BookOpen,
  ChartLine,
  CloudArrowUp,
  Code,
  Cpu,
  Database,
  FilePdf,
  FigmaLogo,
  GitCommit,
  GithubLogo,
  GitlabLogo,
  GitPullRequest,
  Lightning,
  MapPin,
  MathOperations,
  Microphone,
  Palette,
  PuzzlePiece,
  ShieldCheck,
  SlackLogo,
  Terminal,
  TestTube,
  Wrench,
} from '@phosphor-icons/react'
import { useState } from 'react'
import { HarnessMark } from './brand-marks.jsx'
import { PLUGIN_LOGO_PATHS } from './plugin-logo-paths.js'
import { resolvePluginMark } from './plugins.js'

// Draw from bundled marks and glyphs. Resolving a catalog homepage to a
// remote avatar would disclose the plugins this computer has listed.
const imageAssets = import.meta.glob('./assets/plugin-marks/*.{png,svg,ico,webp}', {
  eager: true,
  import: 'default',
  query: '?url&no-inline',
})
const pluginImages = Object.fromEntries(Object.entries(imageAssets).map(([file, url]) => [
  file.slice(file.lastIndexOf('/') + 1, file.lastIndexOf('.')), url,
]))

const PLUGIN_MARKS = {
  ...PLUGIN_LOGO_PATHS,
  ...pluginImages,
  'agentforce-adlc': pluginImages.salesforce,
  'setup-agent-analytics': pluginImages.pendo,
  'setup-mcp-agent-analytics': pluginImages.pendo,
  'amazon-location-service': AmazonLogo,
  'amazon-selling-partner': AmazonLogo,
  android: AndroidLogo,
  aws: AmazonLogo,
  'code-review': GitPullRequest,
  'commit-commands': GitCommit,
  'databases-on-aws': AmazonLogo,
  'deploy-on-aws': AmazonLogo,
  'desktop-commander': Terminal,
  dictation: Microphone,
  figma: FigmaLogo,
  freebuff: ({ size }) => <HarnessMark harness="freebuff" size={size} />,
  'frontend-design': Palette,
  github: GithubLogo,
  gitlab: GitlabLogo,
  'migration-to-aws': AmazonLogo,
  pdf: FilePdf,
  'pr-review-toolkit': GitPullRequest,
  slack: SlackLogo,
  ssh: Terminal,
}

const CATEGORY_ICONS = {
  ai: Cpu,
  automation: Lightning,
  coding: Code,
  data: Database,
  database: Database,
  deployment: CloudArrowUp,
  design: Palette,
  dev: Code,
  development: Code,
  harness: Terminal,
  learning: BookOpen,
  location: MapPin,
  math: MathOperations,
  migration: CloudArrowUp,
  monitoring: ChartLine,
  productivity: Lightning,
  security: ShieldCheck,
  testing: TestTube,
  tools: Wrench,
  utilities: Wrench,
}

export default function PluginIcon({ name, id, category, icon, size = 36 }) {
  const [failedIcon, setFailedIcon] = useState(null)
  const catalogMark = typeof icon === 'string' && icon.startsWith('data:image/png;base64,') && icon !== failedIcon
    ? icon
    : null
  const categoryKey = (category ?? '').trim().toLowerCase()
  const categoryIcon = Object.hasOwn(CATEGORY_ICONS, categoryKey) ? CATEGORY_ICONS[categoryKey] : PuzzlePiece
  const brandMark = catalogMark ?? resolvePluginMark(PLUGIN_MARKS, id, name)
  const Mark = brandMark ?? categoryIcon
  const glyphSize = Math.max(14, Math.round(size * (brandMark ? 0.67 : 0.58)))

  let graphic
  if (typeof Mark === 'string') {
    graphic = <img className="pg-icon-image" src={Mark} width={size} height={size} alt="" loading="lazy"
      onError={catalogMark ? () => setFailedIcon(catalogMark) : undefined} />
  } else if (Mark.path) {
    graphic = (
      <svg width={glyphSize} height={glyphSize} viewBox="0 0 24 24" fill="currentColor">
        <path d={Mark.path} />
      </svg>
    )
  } else {
    graphic = <Mark size={glyphSize} />
  }

  return (
    <span
      className="pg-icon-tile"
      data-fallback={!brandMark || undefined}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {graphic}
    </span>
  )
}
