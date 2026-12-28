/** A wifi fan with an exclamation mark: the connection is weak. Drawn here, no icon set. */
export function WeakWifiIcon({ size = '1em' }: { size?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden style={{ display: 'block' }}>
      <g fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
        <path d="M2.6 9.4a13.4 13.4 0 0 1 14.2-3" opacity="0.45" />
        <path d="M6.2 13.3a8.4 8.4 0 0 1 8.4-2" opacity="0.45" />
        <path d="M9.6 17a3.6 3.6 0 0 1 3.4-.8" />
        <path d="M19.6 5.5v8" strokeWidth="3" />
      </g>
      <circle cx="11.4" cy="19.8" r="1.5" fill="currentColor" />
      <circle cx="19.6" cy="18.3" r="1.8" fill="currentColor" />
    </svg>
  );
}
