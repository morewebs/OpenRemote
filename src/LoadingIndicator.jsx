import './loading-indicator.css'

export default function LoadingIndicator({ label, size = 'normal', className = '' }) {
  return (
    <div className={`ui-loading ${className}`.trim()} role="status" data-size={size}>
      <span className="ui-loading-ring" aria-hidden="true" />
      <span className="ui-loading-label">{label}</span>
    </div>
  )
}
