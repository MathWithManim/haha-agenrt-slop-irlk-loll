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
  if (drop <= 0.08) return 'best'
  if (drop <= 0.18) return 'excellent'
  if (drop <= 0.35) return 'good'
  if (drop <= 0.6) return 'inaccuracy'
  if (drop <= 1.0) return 'mistake'
  return 'blunder'
}

const CLASS_LABELS: Record<MoveClassification, string> = {
  best: 'Best',
  excellent: 'Excellent',
  good: 'Good',
  inaccuracy: 'Inaccuracy',
  mistake: 'Mistake',
  blunder: 'Blunder',
}

function EvalBar({ xAdvantage }: { xAdvantage: number }) {
  const v = Math.max(-1, Math.min(1, xAdvantage))
  const pct = ((v + 1) / 2) * 100
  return (
    <div style={{ width: '100%', maxWidth: 440, margin: '0 auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--ink-muted)', marginBottom: 5 }}>
        <span>O</span><span>EVALUATION</span><span>X</span>
      </div>
      <div style={{ position: 'relative', height: 18, background: 'var(--danger)', borderRadius: 9, overflow: 'hidden', border: '1px solid #222' }}>
        <div style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: `${pct}%`, background: 'var(--success)', transition: 'width 300ms ease' }} />
        <div style={{ position: 'absolute', top: 0, bottom: 0, left: `${pct}%`, width: 3, background: '#fff', transform: 'translateX(-1px)', transition: 'left 300ms ease' }} />
      </div>
      <div style={{ textAlign: 'center', fontSize: 12, color: 'var(--ink-faint)', marginTop: 4 }}>
        {v >= 0 ? `X +${v.toFixed(2)}` : `O +${Math.abs(v).toFixed(2)}`}
      </div>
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
    <div style={{ width: '100%', maxWidth: 440, margin: '0 auto' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
        {Array.from({ length: 9 }).map((_, bi) => {
          const won = bw[bi] != null
          const active = activeBoard === bi && !won
          return (
            <div key={bi} style={{ position: 'relative', display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 3, aspectRatio: '1', border: active ? '2px solid var(--accent)' : '1px solid var(--border)', borderRadius: 6, padding: 4, background: won ? 'var(--ground-alt)' : 'var(--ground)' }}>
              {won && <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', fontSize: '2rem', fontWeight: 900, opacity: 0.15, color: bw[bi] === 'X' ? 'var(--danger)' : 'var(--success)' }}>{bw[bi]}</div>}
              {Array.from({ length: 9 }).map((_, ci) => {
                const cell = bi * 9 + ci
                const sq = squares[cell]
                const isLast = cell === lastCell
                const bg = sq === 'X' ? 'var(--danger-light)' : sq === 'O' ? 'var(--success-light)' : isLast ? 'var(--accent-light)' : 'transparent'
                const fg = sq === 'X' ? 'var(--danger)' : sq === 'O' ? 'var(--success)' : 'var(--ink-faint)'
                return (
                  <div key={ci} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', aspectRatio: '1', fontSize: '1.2rem', fontWeight: 800, color: fg, background: bg, borderRadius: 4, border: '1px solid var(--border)' }}>{sq}</div>
                )
              })}
            </div>
          )
        })}
      </div>
      <p style={{ textAlign: 'center', fontSize: 12, color: 'var(--ink-muted)', margin: '8px 0 0 0' }}>
        Position after move {upTo + 1} · <strong>{visible.length % 2 === 0 ? 'X' : 'O'}</strong> to move
      </p>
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
      const analyses: MoveAnalysis[] = raw.map((r: any, i: number) => {
        const san = `${moves[i]?.player ?? '?'} ${notation(moves[i]?.cell ?? 0)}`
        const base = { index: i, san, player: (moves[i]?.player ?? 'X') as Player, cell: moves[i]?.cell ?? 0 }
        if (r.error) return { ...base, valueBefore: 0, valueAfter: 0, drop: 0, classification: 'good' as MoveClassification }
        const before = values[i] ?? 0
        const after = values[i + 1] ?? before
        const drop = moves[i]?.player === 'X' ? before - after : after - before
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

      {/* Carousel on top of grid — one move = 2 plies */}
      {moves.length > 0 && (
        <div className="notation-slider" style={{ width: '100%', maxWidth: 440, margin: '0 auto' }}>
          {Array.from({ length: Math.ceil(moves.length / 2) }).map((_, mi) => {
            const ply1 = moves[mi * 2]
            const ply2 = moves[mi * 2 + 1]
            const isCurrent = currentIdx === mi * 2 || currentIdx === mi * 2 + 1
            return (
              <button key={mi} type="button" onClick={() => setSelected(mi * 2 + (ply2 ? 1 : 0))} style={{
                display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 9px', margin: '0 3px', borderRadius: 6,
                background: isCurrent ? 'var(--accent-light)' : 'var(--ground-alt)',
                color: isCurrent ? 'var(--accent)' : 'var(--ink)',
                border: `1px solid ${isCurrent ? 'var(--accent)' : 'var(--border)'}`,
                fontSize: 12, whiteSpace: 'nowrap', cursor: 'pointer', flexShrink: 0,
              }}>
                <span style={{ color: 'var(--ink-faint)' }}>{mi + 1}.</span>
                <span style={{ fontWeight: 700, color: 'var(--danger)' }}>{notation(ply1.cell)}</span>
                {ply2 && <span style={{ fontWeight: 700, color: 'var(--success)' }}>{notation(ply2.cell)}</span>}
                {analysis && <span style={{ fontSize: 10, color: clsColor[analysis[mi * 2]?.classification ?? 'good'] }}>{CLASS_LABELS[analysis[mi * 2]?.classification ?? 'good']}</span>}
              </button>
            )
          })}
        </div>
      )}

      {/* Board + eval bar */}
      <ReviewBoard moves={moves} upTo={currentIdx} />
      {analysis && <EvalBar xAdvantage={xAdvantage} />}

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
