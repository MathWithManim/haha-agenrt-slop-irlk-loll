import { useEffect, useState } from 'react'
import { Player, Square, MoveRecord, MoveClassification, MoveAnalysis } from '../types'
import { initEngine, analyzeMoves } from '../lib/engine'

const WIN_LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
]

function smallWinner(squares: Square[]): Player | 'draw' | null {
  for (const [a, b, c] of WIN_LINES) {
    if (squares[a] && squares[a] === squares[b] && squares[a] === squares[c]) return squares[a]
  }
  if (squares.every(Boolean)) return 'draw'
  return null
}

function notation(cell: number) {
  const board = Math.floor(cell / 9)
  const sq = cell % 9
  return `${String.fromCharCode(97 + board)}${sq + 1}`
}

function classifyDrop(drop: number): MoveClassification {
  // Negative drop = the move improved the position for the mover → Brilliant
  if (drop < -0.05) return 'brilliant'
  if (drop <= 0.02) return 'best'
  if (drop <= 0.06) return 'excellent'
  if (drop <= 0.12) return 'good'
  if (drop <= 0.25) return 'inaccuracy'
  if (drop <= 0.4) return 'mistake'
  return 'blunder'
}

const CLASS_LABELS: Record<MoveClassification, string> = {
  brilliant: 'Brilliant',
  best: 'Best',
  excellent: 'Excellent',
  good: 'Good',
  inaccuracy: 'Inaccuracy',
  mistake: 'Mistake',
  blunder: 'Blunder',
}

function EvalBar({ xAdvantage }: { xAdvantage: number }) {
  const v = Math.max(-1, Math.min(1, xAdvantage))
  // Vertical bar: O (red) fills from bottom, X (green) fills from top
  const xPct = ((v + 1) / 2) * 100
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, height: '100%', minHeight: 200 }}>
      <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--success)' }}>X</span>
      <div style={{ position: 'relative', width: 20, flex: 1, minHeight: 180, background: 'var(--danger)', borderRadius: 4, overflow: 'hidden', border: '1px solid #222' }}>
        {/* X (green) fills from top down */}
        <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: `${xPct}%`, background: 'var(--success)', transition: 'height 300ms ease' }} />
        {/* marker line */}
        <div style={{ position: 'absolute', top: `${xPct}%`, left: 0, right: 0, height: 3, background: '#fff', transform: 'translateY(-1px)', transition: 'top 300ms ease' }} />
      </div>
      <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--danger)' }}>O</span>
      <span style={{ fontSize: 11, color: 'var(--ink-faint)', writingMode: 'vertical-rl' }}>
        {v >= 0 ? `X +${v.toFixed(2)}` : `O +${Math.abs(v).toFixed(2)}`}
      </span>
    </div>
  )
}

function ReviewBoard({ moves, upTo }: { moves: MoveRecord[]; upTo: number }) {
  const squares: Square[] = Array(81).fill(null)
  const visible = moves.slice(0, upTo + 1)
  for (const m of visible) squares[m.cell] = m.player
  const bw: (Player | 'draw' | null)[] = Array.from({ length: 9 }, (_, i) => smallWinner(squares.slice(i * 9, (i + 1) * 9)))
  const lastCell = visible.length > 0 ? visible[visible.length - 1].cell : -1
  const lastInBoard = lastCell >= 0 ? lastCell % 9 : -1
  const activeBoard = lastInBoard >= 0 && bw[lastInBoard] == null && squares.slice(lastInBoard * 9, (lastInBoard + 1) * 9).some(s => s === null) ? lastInBoard : -1

  return (
    <div className="board-wrap">
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, width: '100%' }}>
        {Array.from({ length: 9 }).map((_, bi) => {
          const won = bw[bi] != null
          const active = activeBoard === bi && !won
          return (
            <div key={bi} className={`mini-board ${won ? 'won' : ''} ${active ? 'active' : ''}`}>
              {won && <div className="won-mark" style={{ color: bw[bi] === 'X' ? 'var(--danger)' : 'var(--success)' }}>{bw[bi]}</div>}
              {Array.from({ length: 9 }).map((_, ci) => {
                const cell = bi * 9 + ci
                const sq = squares[cell]
                const isLast = cell === lastCell
                const bg = sq === 'X' ? 'var(--danger-light)' : sq === 'O' ? 'var(--success-light)' : isLast ? 'var(--accent-light)' : 'transparent'
                const fg = sq === 'X' ? 'var(--danger)' : sq === 'O' ? 'var(--success)' : 'var(--ink-faint)'
                return (
                  <div key={ci} className="cell" style={{ background: bg, color: fg }}>{sq}</div>
                )
              })}
            </div>
          )
        })}
      </div>
    </div>
  )
}

interface GameReviewProps {
  moves: MoveRecord[]
  result: string
  onBack: () => void
}

export default function GameReview({ moves, result, onBack }: GameReviewProps) {
  const [engineReady, setEngineReady] = useState(false)
  const [engineError, setEngineError] = useState<string | null>(null)
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [analysis, setAnalysis] = useState<MoveAnalysis[] | null>(null)
  const [evals, setEvals] = useState<number[]>([])
  const [selected, setSelected] = useState<number | null>(null)

  useEffect(() => {
    initEngine().then(() => setEngineReady(true)).catch((err) => setEngineError(String(err)))
  }, [])

  const handleAnalyze = async () => {
    if (!engineReady || isAnalyzing) return
    setIsAnalyzing(true)
    setAnalysis(null)
    try {
      const raw = await analyzeMoves(moves)
      const values: number[] = raw.map((r: any) => r.value ?? 0)
      setEvals(values)
      const analyses: MoveAnalysis[] = moves.map((m: MoveRecord, i: number) => {
        const san = `${m.player} ${notation(m.cell)}`
        const base = { index: i, san, player: m.player as Player, cell: m.cell }
        if (raw[i]?.error || raw[i + 1]?.error) return { ...base, valueBefore: 0, valueAfter: 0, drop: 0, classification: 'good' as MoveClassification }
        const before = values[i] ?? 0
        const after = values[i + 1] ?? before
        // Values are X-perspective. If X's eval drops, X blundered. If it rises, O blundered.
        const drop = m.player === 'X' ? before - after : after - before
        return { ...base, valueBefore: before, valueAfter: after, drop, classification: classifyDrop(drop) }
      })
      setAnalysis(analyses)
    } catch (err) {
      setEngineError(String(err))
    } finally {
      setIsAnalyzing(false)
    }
  }

  const currentIdx = selected ?? 0
  const xAdvantage = evals.length > 0 ? (evals[Math.min(currentIdx + 1, evals.length - 1)] ?? 0) : 0

  const clsColor: Record<MoveClassification, string> = {
    brilliant: '#00bcd4',
    best: 'var(--success)',
    excellent: '#7cb342',
    good: '#ffb300',
    inaccuracy: '#fb8c00',
    mistake: '#e64a19',
    blunder: 'var(--danger)',
  }

  return (
    <div className="review-screen">
      <div className="review-header">
        <h1 style={{ fontSize: 24, margin: 0 }}>Game Review</h1>
        <button className="button" onClick={onBack} style={{ padding: '6px 12px', fontSize: 14 }}>Back to Game</button>
      </div>

      <div className="card panel-in">
        <p style={{ margin: 0, color: 'var(--ink-muted)', fontSize: 14 }}>Result: <strong style={{ color: 'var(--ink)' }}>{result}</strong></p>
        <p style={{ margin: '4px 0 0 0', color: 'var(--ink-muted)', fontSize: 13 }}>{moves.length} moves played · Engine analysis by ultimateTTT WASM</p>
      </div>

      {engineError && (
        <div style={{ color: 'var(--danger)', fontSize: 13, padding: 10, background: 'var(--danger-light)', borderRadius: 6 }}>
          Engine unavailable: {engineError}<br />Drop engine.wasm + net.bin into public/ and rebuild.
        </div>
      )}
      {!engineReady && !engineError && <p style={{ color: 'var(--ink-muted)', fontSize: 13 }}>Loading engine…</p>}
      {engineReady && !isAnalyzing && analysis === null && (
        <button className="button primary" onClick={handleAnalyze} style={{ width: '100%' }}>Analyze Game</button>
      )}
      {isAnalyzing && <p style={{ color: 'var(--ink-muted)', fontSize: 13 }}>Analyzing moves…</p>}

      {/* Carousel on top of grid — one number per person's move */}
      {moves.length > 0 && (
        <div className="notation-slider" style={{ width: '100%', maxWidth: 440, margin: '0 auto' }}>
          {moves.map((m, i) => {
            const isCurrent = currentIdx === i
            return (
              <button key={i} type="button" onClick={() => setSelected(i)} style={{
                display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 9px', margin: '0 3px', borderRadius: 6,
                background: isCurrent ? 'var(--accent-light)' : 'var(--ground-alt)',
                color: isCurrent ? 'var(--accent)' : 'var(--ink)',
                border: `1px solid ${isCurrent ? 'var(--accent)' : 'var(--border)'}`,
                fontSize: 12, whiteSpace: 'nowrap', cursor: 'pointer', flexShrink: 0,
              }}>
                <span style={{ color: 'var(--ink-faint)' }}>{i + 1}.</span>
                <span style={{ fontWeight: 700, color: m.player === 'X' ? 'var(--danger)' : 'var(--success)' }}>{notation(m.cell)}</span>
                {analysis && <span style={{ fontSize: 10, color: clsColor[analysis[i]?.classification ?? 'good'] }}>{CLASS_LABELS[analysis[i]?.classification ?? 'good']}</span>}
              </button>
            )
          })}
        </div>
      )}

      {/* Board + vertical eval bar on the right */}
      <div style={{ display: 'flex', gap: 12, alignItems: 'stretch', justifyContent: 'center', width: '100%', maxWidth: 500, margin: '0 auto' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <ReviewBoard moves={moves} upTo={currentIdx} />
        </div>
        {analysis && (
          <div style={{ flex: '0 0 24px' }}>
            <EvalBar xAdvantage={xAdvantage} />
          </div>
        )}
      </div>

      {/* Move navigation */}
      {moves.length > 0 && (
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center', alignItems: 'center' }}>
          <button className="button" onClick={() => setSelected(Math.max(0, currentIdx - 1))} disabled={currentIdx === 0} style={{ padding: '6px 12px', fontSize: 13 }}>← Prev</button>
          <span style={{ fontSize: 13, color: 'var(--ink-muted)' }}>Move {currentIdx + 1} / {moves.length}</span>
          <button className="button" onClick={() => setSelected(Math.min(moves.length - 1, currentIdx + 1))} disabled={currentIdx === moves.length - 1} style={{ padding: '6px 12px', fontSize: 13 }}>Next →</button>
        </div>
      )}
    </div>
  )
}
