// Hand-drawn glyphs in the spirit of the 2009-2010 desktop player. No vendor artwork.
type P = { size?: number; className?: string }

export const PlayIcon = ({ size = 14 }: P) => (
  <svg width={size} height={size} viewBox="0 0 14 14"><path d="M3 1.5v11l9.5-5.5z" fill="currentColor" /></svg>
)
export const PauseIcon = ({ size = 14 }: P) => (
  <svg width={size} height={size} viewBox="0 0 14 14"><rect x="2.5" y="1.5" width="3.4" height="11" fill="currentColor" /><rect x="8.1" y="1.5" width="3.4" height="11" fill="currentColor" /></svg>
)
export const PrevIcon = ({ size = 14 }: P) => (
  <svg width={size} height={size} viewBox="0 0 16 12"><path d="M8 6l7-5.5v11zM1 6l7-5.5v11z" fill="currentColor" /><rect x="0" y="0.5" width="1.6" height="11" fill="currentColor" /></svg>
)
export const NextIcon = ({ size = 14 }: P) => (
  <svg width={size} height={size} viewBox="0 0 16 12"><path d="M8 6L1 .5v11zM15 6L8 .5v11z" fill="currentColor" /><rect x="14.4" y="0.5" width="1.6" height="11" fill="currentColor" /></svg>
)
export const SpeakerLow = () => (
  <svg width="10" height="10" viewBox="0 0 10 10"><path d="M0 3.5h2.5L5.5 1v8L2.5 6.5H0z" fill="currentColor" /></svg>
)
export const SpeakerHigh = () => (
  <svg width="15" height="11" viewBox="0 0 15 11"><path d="M0 4h2.5L5.5 1.5v8L2.5 7H0z" fill="currentColor" /><path d="M7.5 3.2a3 3 0 010 4.6M9.5 1.5a5.5 5.5 0 010 8M11.5 0a8 8 0 010 11" stroke="currentColor" strokeWidth="1.1" fill="none" /></svg>
)
export const PlayingSpeaker = () => (
  <svg width="13" height="10" viewBox="0 0 15 11"><path d="M0 4h2.5L5.5 1.5v8L2.5 7H0z" fill="currentColor" /><path d="M7.5 3.2a3 3 0 010 4.6M9.5 1.5a5.5 5.5 0 010 8" stroke="currentColor" strokeWidth="1.2" fill="none" /></svg>
)
export const ListViewIcon = () => (
  <svg width="16" height="12" viewBox="0 0 16 12">{[0, 4, 8].map((y) => <rect key={y} x="1" y={y + 1} width="14" height="2" fill="currentColor" />)}</svg>
)
export const GridViewIcon = () => (
  <svg width="16" height="12" viewBox="0 0 16 12">{[1, 6, 11].flatMap((x) => [0.5, 6.5].map((y) => <rect key={`${x}${y}`} x={x} y={y} width="4" height="5" fill="currentColor" />))}</svg>
)
export const CoverFlowIcon = () => (
  <svg width="18" height="12" viewBox="0 0 18 12"><path d="M1 2l4 1v6l-4 1z M17 2l-4 1v6l4 1z" fill="currentColor" /><rect x="6" y="1" width="6" height="10" fill="currentColor" /></svg>
)
export const SearchGlass = () => (
  <svg width="12" height="12" viewBox="0 0 12 12"><circle cx="4.8" cy="4.8" r="3.6" stroke="currentColor" strokeWidth="1.5" fill="none" /><path d="M7.6 7.6L11 11" stroke="currentColor" strokeWidth="1.8" /></svg>
)
export const ShuffleIcon = () => (
  <svg width="16" height="12" viewBox="0 0 16 12"><path d="M0 3h3c3 0 4.5 6 8 6h2M0 9h3c3 0 4.5-6 8-6h2" stroke="currentColor" strokeWidth="1.5" fill="none" /><path d="M12.5 0.5l3 2.5-3 2.5zM12.5 6.5l3 2.5-3 2.5z" fill="currentColor" /></svg>
)
export const RepeatIcon = ({ one }: { one?: boolean }) => (
  <svg width="16" height="12" viewBox="0 0 16 12">
    <path d="M2 7V4.5A1.5 1.5 0 013.5 3H12M14 5v2.5A1.5 1.5 0 0112.5 9H4" stroke="currentColor" strokeWidth="1.5" fill="none" />
    <path d="M11 0.5l3 2.5-3 2.5zM5 6.5l-3 2.5 3 2.5z" fill="currentColor" />
    {one && <text x="8" y="7.3" fontSize="5.5" textAnchor="middle" fill="currentColor" fontWeight="bold">1</text>}
  </svg>
)
export const ArtworkIcon = () => (
  <svg width="14" height="12" viewBox="0 0 14 12"><rect x="0.75" y="0.75" width="12.5" height="10.5" stroke="currentColor" strokeWidth="1.3" fill="none" /><path d="M2 10l3.5-4 2.5 2.5 1.5-1.5L12 10z" fill="currentColor" /></svg>
)
export const FolderIcon = ({ size = 16 }: P) => (
  <svg width={size} height={size} viewBox="0 0 16 16"><path d="M1 3.6A1.1 1.1 0 012.1 2.5h3.6l1.5 1.7h6.7A1.1 1.1 0 0115 5.3v7.6a1.1 1.1 0 01-1.1 1.1H2.1A1.1 1.1 0 011 12.9z" fill="currentColor" /><path d="M1 6h14" stroke="#fff" strokeOpacity=".55" /></svg>
)
export const PlusIcon = () => (
  <svg width="11" height="11" viewBox="0 0 11 11"><path d="M5.5 1v9M1 5.5h9" stroke="currentColor" strokeWidth="2" /></svg>
)
export const SpeakersIcon = () => (
  <svg width="18" height="13" viewBox="0 0 18 13"><path d="M1 1h16v8.5H1z" stroke="currentColor" strokeWidth="1.4" fill="none" /><path d="M5 13l4-4.5 4 4.5z" fill="currentColor" /></svg>
)
export const MusicNote = ({ size = 16 }: P) => (
  <svg width={size} height={size} viewBox="0 0 16 16"><path d="M5.5 2.5L14 1v10.2a2.3 2 0 11-1.5-1.9V4.3L7 5.3v7.9a2.3 2 0 11-1.5-1.9z" fill="currentColor" /></svg>
)
export const AlbumsIcon = ({ size = 16 }: P) => (
  <svg width={size} height={size} viewBox="0 0 16 16"><rect x="1" y="3" width="11" height="11" rx="1" fill="currentColor" opacity=".55" /><rect x="4" y="1" width="11" height="11" rx="1" fill="currentColor" /><circle cx="9.5" cy="6.5" r="2.2" fill="#fff" opacity=".8" /></svg>
)
export const ClockIcon = ({ size = 16 }: P) => (
  <svg width={size} height={size} viewBox="0 0 16 16"><circle cx="8" cy="8" r="6.6" fill="currentColor" /><path d="M8 3.8V8l3 1.8" stroke="#fff" strokeWidth="1.5" fill="none" /></svg>
)
export const StoreIcon = ({ size = 16 }: P) => (
  <svg width={size} height={size} viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="currentColor" /><path d="M6 4.5l5 1v5.3a1.2 1 0 11-1-.9V6.3l-3-.6v5.6a1.2 1 0 11-1-.9z" fill="#fff" /></svg>
)
export const PlaylistIcon = ({ size = 16 }: P) => (
  <svg width={size} height={size} viewBox="0 0 16 16"><rect x="1" y="1" width="14" height="14" rx="2" fill="currentColor" /><path d="M6.5 4l5-1v6.8a1.3 1.1 0 11-1-1V5l-3 .6v5.3a1.3 1.1 0 11-1-1z" fill="#fff" /></svg>
)
export const DeviceIcon = ({ type, size = 16 }: P & { type: string }) =>
  type === 'Smartphone' ? (
    <svg width={size} height={size} viewBox="0 0 16 16"><rect x="4" y="0.5" width="8" height="15" rx="1.8" fill="currentColor" /><rect x="5" y="2.2" width="6" height="10" fill="#fff" opacity=".85" /><circle cx="8" cy="14" r=".8" fill="#fff" /></svg>
  ) : type === 'Speaker' || type === 'AVR' || type === 'TV' ? (
    <svg width={size} height={size} viewBox="0 0 16 16"><rect x="3" y="0.5" width="10" height="15" rx="1.5" fill="currentColor" /><circle cx="8" cy="10" r="3" fill="#fff" opacity=".85" /><circle cx="8" cy="4" r="1.4" fill="#fff" opacity=".85" /></svg>
  ) : (
    <svg width={size} height={size} viewBox="0 0 16 16"><rect x="1" y="2" width="14" height="9.5" rx="1" fill="currentColor" /><rect x="2.3" y="3.2" width="11.4" height="7" fill="#fff" opacity=".85" /><path d="M5 14.5h6l-.8-3H5.8z" fill="currentColor" /></svg>
  )
