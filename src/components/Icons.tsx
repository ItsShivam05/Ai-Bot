/** Small line icons (inherit currentColor) so the UI stays calm instead of using emoji. */
const base = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const

export const IconPhone = (): React.JSX.Element => (
  <svg {...base}><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" /></svg>
)
export const IconVolume = (): React.JSX.Element => (
  <svg {...base}><path d="M4 9v6h4l5 4V5L8 9H4z" /><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" /></svg>
)
export const IconMute = (): React.JSX.Element => (
  <svg {...base}><path d="M4 9v6h4l5 4V5L8 9H4z" /><path d="M17 9l4 6M21 9l-4 6" /></svg>
)
export const IconSliders = (): React.JSX.Element => (
  <svg {...base}><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></svg>
)
export const IconGear = (): React.JSX.Element => (
  <svg {...base}><circle cx="12" cy="12" r="3" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4" /></svg>
)
export const IconClose = (): React.JSX.Element => (
  <svg {...base}><path d="M6 6l12 12M18 6L6 18" /></svg>
)
export const IconGrip = (): React.JSX.Element => (
  <svg {...base}><circle cx="9" cy="6" r="1" /><circle cx="15" cy="6" r="1" /><circle cx="9" cy="12" r="1" /><circle cx="15" cy="12" r="1" /><circle cx="9" cy="18" r="1" /><circle cx="15" cy="18" r="1" /></svg>
)
export const IconSend = (): React.JSX.Element => (
  <svg {...base}><path d="M4 12l16-8-6 16-3-7-7-1z" /></svg>
)
export const IconMic = (): React.JSX.Element => (
  <svg {...base}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
)
export const IconFocus = (): React.JSX.Element => (
  <svg {...base}><path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4" /></svg>
)
export const IconMove = (): React.JSX.Element => (
  <svg {...base}><path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3" /></svg>
)
export const IconHistory = (): React.JSX.Element => (
  <svg {...base}><path d="M4 6h16M4 12h16M4 18h10" /></svg>
)
