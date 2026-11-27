import { useEffect } from 'react'
import './rules.css'

// Plain-language rules. KEEP IN SYNC with game/server/src/game.ts and the "RULES CHANGE" section of DECISIONS.md.
export default function RulesModal({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="rules-backdrop" onClick={onClose}>
      <div className="rules-card card" role="dialog" aria-modal="true" aria-label="How to play" onClick={(e) => e.stopPropagation()}>
        <h2>How to play</h2>
        <p>
          4 players, 4 secret chits: <strong>Raja</strong>, <strong>Mantri</strong>, <strong>Sipahi</strong> and{' '}
          <strong>Chor</strong>. Every round the chits are dealt again at random.
        </p>
        <ol>
          <li>
            The <strong>Raja</strong> reveals their chit and calls the Mantri.
          </li>
          <li>
            The <strong>Mantri</strong> reveals their chit.
          </li>
          <li>
            The Mantri has <strong>90 seconds</strong> to talk to the two hidden players and work out who is the Chor.
            The <strong>Chor</strong> bluffs, pretending to be the Sipahi. The <strong>Sipahi</strong> tells the truth.
          </li>
          <li>The Mantri picks the Chor. If time runs out, they get 10 more seconds to choose.</li>
        </ol>
        <h3>Points each round</h3>
        <table className="rules-table">
          <thead>
            <tr>
              <th></th>
              <th>Mantri is right</th>
              <th>Mantri is wrong</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Raja</td>
              <td>1000</td>
              <td>1000</td>
            </tr>
            <tr>
              <td>Mantri</td>
              <td>800 + 300 bonus</td>
              <td>800 − 300</td>
            </tr>
            <tr>
              <td>Sipahi</td>
              <td>500</td>
              <td>0</td>
            </tr>
            <tr>
              <td>Chor</td>
              <td>0</td>
              <td>500</td>
            </tr>
          </tbody>
        </table>
        <p>
          After the last round the highest total wins. A tie means a sudden-death extra round. If a player drops, the game
          waits 60 seconds for them to come back.
        </p>
        <button className="btn btn-primary" onClick={onClose}>
          Got it
        </button>
      </div>
    </div>
  )
}
