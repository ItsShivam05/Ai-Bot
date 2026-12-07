import { HELPLINES } from '../../shared/constants'

export function HelplineCard({ onClose }: { onClose: () => void }): React.JSX.Element {
  return (
    <div data-interactive className="helpline" role="alert">
      <strong>Tum akele nahi ho. Abhi kisi se baat karo (free, India):</strong>
      <ul>
        {HELPLINES.map((h) => (
          <li key={h.name}>
            {h.name}: {h.numbers.join(' / ')}
          </li>
        ))}
      </ul>
      <button className="link-btn" onClick={onClose}>
        Theek hoon, band karo
      </button>
    </div>
  )
}
