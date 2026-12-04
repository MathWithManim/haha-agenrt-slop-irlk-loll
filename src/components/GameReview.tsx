import { useEffect, useState } from 'react'
import { Player, MoveRecord, MoveClassification, MoveAnalysis } from '../types'
import { initEngine, analyzeMoves } from '../lib/engine'

function notation(cell: number) {
  return `${Math.floor(cell / 9) + 1}-${(cell % 9) + 1}`
}

function classifyDrop(drop: number): MoveClassification {
  if (drop <= 0.1) return 'best'
  if (drop <= 0.25) return 'excellent'
  if (drop < 0.5) return 'good'
  if (drop < 0.8) return 'inaccuracy'
  if (drop < 1.2) return 'mistake'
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
    <div style={{ width: '100%', maxWidth: 420, margin: '0 auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--ink-muted)', marginBottom: 5 }}>
        <span>O</span>
        <span>EVALUATION</span>
        <span>X</span>
      </div>
      <div style={{ position: 'relative', height: 18, background: 'var(--danger)', borderRadius: 9, overflow: 'hidden', border: '1px solid #222' }}>
        <div style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: `${pct}%`, background: 'var(--success)', transition: 'width 300ms ease' }} />
        <div style={{ position: 'absolute', top: 0, bottom: 0, left: `${pct}%`, width: 3, background: '#fff', transform: 'translateX(-1px)', transition: 'left 300ms ease' }} />
      </div>
      <div style={{ textAlign: 'center', fontSize: 12, color: 'var(--ink-faint)', marginTop: 4 }}>
        {(v >= 0 ? 'X +' : 'O +') + Math.abs(v).toFixed(2)}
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
  const [selected, setSelected] = useState<number | null>(null)

  useEffect(() => {
    initEngine().then(() => setEngineReady(true)).catch((err) => setEngineError(String(err)))
  }, [])

  const handleAnalyze = async () => {
    if (!engineReady || isAnalyzing) return
    setIsAnalyzing(true)
    setAnalysis(null)
    try {
      const results = await analyzeMoves(moves)
      const analyses: MoveAnalysis[] = results.map((r: any, i: number) => {
        const san = `${moves[i]?.player ?? '?'} ${notation(moves[i]?.cell ?? 0)}`
        const base = { index: i, san, player: (moves[i]?.player ?? 'X') as Player, cell: moves[i]?.cell ?? 0 }
        if (r.error || r.result !== null) {
          return { ...base, valueBefore: 0, valueAfter: 0, drop: 0, classification: 'good' as MoveClassification }
        }
        const valueBefore = r.value ?? 0
        const next = results[i + 1]
        const valueAfter = next && next.value !== undefined ? -(next.value) : 0
        const drop = valueBefore - valueAfter
        return { ...base, valueBefore, valueAfter, drop, classification: classifyDrop(drop) }
      })
      setAnalysis(analyses)
    } catch (err) {
      setEngineError(String(err))
    } finally {
      setIsAnalyzing(false)
    }
  }

  const currentIdx = selected ?? (analysis ? analysis.length - 1 : 0)
  const current = analysis && analysis.length > 0 ? analysis[Math.min(currentIdx, analysis.length - 1)] : null
  const xAdvantage = current ? (current.player === 'X' ? current.valueBefore : -current.valueBefore) : 0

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

      {analysis && <EvalBar xAdvantage={xAdvantage} />}

      <div className="card panel-in review-list">
        <h2 style={{ fontSize: 18, margin: '0 0 10px 0' }}>Moves</h2>
        {analysis === null ? (
          <p style={{ color: 'var(--ink-muted)', fontSize: 13 }}>No analysis yet. Click "Analyze Game" to run the engine.</p>
        ) : (
          <div>
            {analysis.map((a, i) => (
              <div
                key={i}
                onClick={() => setSelected(i)}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '8px 10px',
                  borderBottom: '1px solid var(--border)',
                  fontSize: 13,
                  cursor: 'pointer',
                  background: i === currentIdx ? 'var(--accent-light)' : 'transparent',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ color: 'var(--ink-faint)', minWidth: 28 }}>{i + 1}.</span>
                  <span style={{ fontWeight: 700, color: a.player === 'X' ? 'var(--danger)' : 'var(--success)' }}>{a.player}</span>
                  <span>{notation(a.cell)}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <span style={{ color: 'var(--ink-muted)', fontSize: 12 }}>{a.valueBefore >= 0 ? '+' : ''}{a.valueBefore.toFixed(2)}</span>
                  <span style={{ color: clsColor[a.classification], fontWeight: 700, fontSize: 12 }}>{CLASS_LABELS[a.classification]}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
