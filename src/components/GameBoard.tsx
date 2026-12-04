import { useEffect, useState, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { Game, Player, Square, Message, MoveRecord, MoveClassification, MoveAnalysis } from '../types'

const WIN_LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
]

function smallWinner(squares: Square[]): Player | 'draw' | null {
  for (const [a, b, c] of WIN_LINES) {
    if (squares[a] && squares[a] === squares[b] && squares[a] === squares[c]) return squares[a]
  }
  if (squares.every(Boolean)) return 'draw'
  return null
}

function macroWinner(bw: (Player | 'draw' | null)[]): Player | null {
  for (const [a, b, c] of WIN_LINES) {
    const v = bw[a]
    if (v && v !== 'draw' && v === bw[b] && v === bw[c]) return v
  }
  return null
}

function notation(cell: number) {
  return `${Math.floor(cell / 9) + 1}-${(cell % 9) + 1}`
}

let engineWorker: Worker | null = null
let workerReady = false
let workerInitError: string | null = null

function getWorker(): Worker {
  if (!engineWorker) {
    engineWorker = new Worker(new URL('./engineWorker.ts', import.meta.url))
    engineWorker.onmessage = (e: MessageEvent) => {
      const { type, payload } = e.data as { type: string; payload: any }
      if (type === 'READY') {
        workerReady = true
      } else if (type === 'ERROR') {
        workerInitError = payload.error
        workerReady = false
      } else if (type === 'ANALYZE_RESULT') {
        const resolve = workerAnalyzeResolve
        if (resolve) {
          workerAnalyzeResolve = null
          resolve(payload.results)
        }
      }
    }
    engineWorker.onerror = (err) => {
      workerInitError = err.message
      workerReady = false
      initReject?.(err)
    }
  }
  return engineWorker
}

let workerAnalyzeResolve: ((results: any[]) => void) | null = null
let initReject: ((e: unknown) => void) | null = null

async function initEngine(wasmUrl: string = '/engine.wasm', netUrl: string = '/net.bin'): Promise<void> {
  if (workerReady) return
  if (workerInitError) throw new Error(workerInitError)
  const w = getWorker()
  w.postMessage({ type: 'INIT', payload: { wasmUrl, netUrl } })
  return initPromise
}

const initPromise = new Promise<void>((resolve, reject) => {
  initReject = reject
  ;(async () => {
    try {
      await initEngine()
      resolve()
    } catch (err) {
      reject(err)
    }
  })()
})

function analyzeMoves(moves: MoveRecord[]): Promise<any[]> {
  return new Promise((resolve) => {
    workerAnalyzeResolve = resolve
    getWorker().postMessage({ type: 'ANALYZE', payload: { moves } })
  })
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

function AnalysisRow({ a }: { a: any }) {
  const pct = Math.max(0, Math.min(100, ((a.valueBefore + 1) / 2) * 100))
  const barColor = a.valueBefore > 0 ? 'var(--success)' : 'var(--danger)'
  const cls = CLASS_LABELS[a.classification as MoveClassification]
  const clsColor: Record<MoveClassification, string> = {
    best: 'var(--success)',
    excellent: '#7cb342',
    good: '#ffb300',
    inaccuracy: '#fb8c00',
    mistake: '#e64a19',
    blunder: 'var(--danger)',
  }

  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 8px', borderBottom: '1px solid var(--border)', fontSize: 12, alignItems: 'center' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ fontWeight: 600, color: a.player === 'X' ? 'var(--danger)' : 'var(--success)' }}>{a.player}</span>
        <span style={{ fontSize: 11, color: 'var(--ink-faint)', marginLeft: 4 }}>{a.san}</span>
      </div>
      <div style={{ width: 70, display: 'flex', alignItems: 'center', gap: 6 }}>
        <div style={{ width: 44, height: 6, background: '#3a3a3a', borderRadius: 3, overflow: 'hidden', border: '1px solid #222' }}>
          <div style={{ width: `${pct}%`, height: '100%', background: barColor }} />
        </div>
        <span style={{ fontSize: 10, color: 'var(--ink-muted)', minWidth: 24, textAlign: 'right' }}>{a.valueBefore >= 0 ? '+' : ''}{a.valueBefore.toFixed(2)}</span>
      </div>
      <span style={{ fontSize: 11, color: clsColor[a.classification as MoveClassification], fontWeight: 600 }}>{cls}</span>
    </div>
  )
}

export default function GameBoard({ gameId, onBack, mode }: { gameId?: string; onBack: () => void; mode: 'online' | 'local' }) {
  const [game, setGame] = useState<Game | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [loading, setLoading] = useState(true)
  const [myPlayer, setMyPlayer] = useState<Player | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [chatInput, setChatInput] = useState('')

  const [squares, setSquares] = useState<Square[]>(Array(81).fill(null))
  const [boardWinners, setBoardWinners] = useState<(Player | 'draw' | null)[]>(Array(9).fill(null))
  const [activeBoard, setActiveBoard] = useState<number | null>(null)
  const [scores, setScores] = useState({ X: 0, O: 0 })

  const [moveHistory, setMoveHistory] = useState<MoveRecord[]>([])
  const [playbackIndex, setPlaybackIndex] = useState<number | null>(null)
  const [animatedCell, setAnimatedCell] = useState<number | null>(null)

  const [showReview, setShowReview] = useState(false)
  const [showOptions, setShowOptions] = useState(false)
  const [analysis, setAnalysis] = useState<MoveAnalysis[] | null>(null)
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [engineReady, setEngineReady] = useState(false)
  const [engineError, setEngineError] = useState<string | null>(null)

  const clientId = localStorage.getItem('ttt_client') || crypto.randomUUID()
  localStorage.setItem('ttt_client', clientId)

  const boardOf = (c: number) => Math.floor(c / 9)
  const cellInBoard = (c: number) => c % 9

  const isPlayback = playbackIndex !== null
  const effectiveHist = isPlayback ? moveHistory.slice(0, playbackIndex + 1) : moveHistory
  const effectiveSquares: Square[] = Array(81).fill(null)
  for (const m of effectiveHist) effectiveSquares[m.cell] = m.player
  const effectiveBW: (Player | 'draw' | null)[] = Array.from({ length: 9 }, (_, i) =>
    smallWinner(effectiveSquares.slice(i * 9, (i + 1) * 9))
  )

  const lastCell = effectiveHist.length > 0 ? effectiveHist[effectiveHist.length - 1].cell : null
  const effectiveActiveBoard = (() => {
    if (lastCell === null) return null
    const b = cellInBoard(lastCell)
    const done = effectiveBW[b] != null
    const full = effectiveSquares.slice(b * 9, (b + 1) * 9).every(Boolean)
    return (done || full) ? null : b
  })()

  const turn = effectiveHist.length % 2 === 0 ? 'X' : 'O'
  const mw = macroWinner(effectiveBW)
  const finished = mw != null || effectiveSquares.every(Boolean)
  const winner = finished ? (mw ?? (effectiveSquares.every(Boolean) ? 'draw' : null)) : null

  const canPlay = mode === 'online' ? turn === myPlayer && !finished && !isPlayback : !finished && !isPlayback

  const fetchGame = useCallback(async () => {
    if (!gameId) return
    const { data, error: err } = await supabase.from('games').select('*').eq('id', gameId).single()
    if (err || !data) { setError('Game not found'); setLoading(false); return }
    const g = data as Game
    setGame(g)
    setMoveHistory((g.move_history as MoveRecord[]) || [])
    if (g.player_x === clientId) setMyPlayer('X')
    else if (g.player_o === clientId) setMyPlayer('O')
    else if (!g.player_o) {
      await supabase.from('games').update({ player_o: clientId }).eq('id', gameId)
      setMyPlayer('O')
      const { data: g2 } = await supabase.from('games').select('*').eq('id', gameId).single()
      setGame(g2 as Game)
      setMoveHistory((g2.move_history as MoveRecord[]) || [])
    } else setMyPlayer(null)
    setLoading(false)
  }, [gameId, clientId])

  useEffect(() => {
    if (mode === 'online') { fetchGame() } else { setLoading(false) }
  }, [mode, fetchGame])

  useEffect(() => {
    if (mode !== 'online' || !gameId) return
    const channel = supabase.channel(`game:${gameId}`)
    channel
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'games', filter: `id=eq.${gameId}` }, (payload) => {
        const g = payload.new as Game
        setGame(g)
        setMoveHistory((g.move_history as MoveRecord[]) || [])
        setPlaybackIndex(null)
      })
      .subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [mode, gameId])

  useEffect(() => {
    if (mode !== 'online' || !gameId) return
    const load = async () => {
      const { data } = await supabase.from('messages').select('*').eq('game_id', gameId).order('created_at', { ascending: true })
      if (data) setMessages(data as Message[])
    }
    load()
    const channel = supabase.channel(`chat:${gameId}`)
    channel
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `game_id=eq.${gameId}` }, (payload) => {
        setMessages((prev) => [...prev, payload.new as Message])
      })
      .subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [mode, gameId])

  useEffect(() => {
    initEngine().then(() => setEngineReady(true)).catch((err) => {
      setEngineError(String(err))
      setEngineReady(false)
    })
  }, [])

  const localHandleClick = (cell: number) => {
    if (isPlayback || finished || squares[cell]) return
    const b = boardOf(cell)
    if (activeBoard !== null && b !== activeBoard) {
      const done = boardWinners[activeBoard] != null
      const full = squares.slice(activeBoard * 9, (activeBoard + 1) * 9).every(Boolean)
      if (!done && !full) return
    }

    const next = [...squares]
    next[cell] = turn

    const nextBW = [...boardWinners]
    const sw = smallWinner(next.slice(b * 9, (b + 1) * 9))
    if (sw) nextBW[b] = sw

    let nextActive: number | null = cellInBoard(cell)
    const targetDone = nextBW[nextActive] != null
    const targetFull = next.slice(nextActive * 9, (nextActive + 1) * 9).every(Boolean)
    if (targetDone || targetFull) nextActive = null

    const mw2 = macroWinner(nextBW)
    setSquares(next)
    setBoardWinners(nextBW)
    setActiveBoard(nextActive)
    setMoveHistory([...moveHistory, { cell, player: turn, ts: new Date().toISOString() }])
    setAnimatedCell(cell)
    setTimeout(() => setAnimatedCell(null), 250)
    if (mw2) {
      setScores((s) => ({ ...s, [mw2 as 'X' | 'O']: (s[mw2 as 'X' | 'O'] || 0) + 1 }))
    }
  }

  const onlineHandleClick = async (cell: number) => {
    if (!game || game.status !== 'active' || game.winner || isPlayback) return
    if (game.current_turn !== myPlayer) return
    if (game.squares[cell]) return
    const b = boardOf(cell)
    if (game.active_board !== null && b !== game.active_board) {
      const done = (game.board_winners as (Player | 'draw' | null)[])[game.active_board] != null
      const full = game.squares.slice(game.active_board * 9, (game.active_board + 1) * 9).every(Boolean)
      if (!done && !full) return
    }

    const nextSquares = [...game.squares]
    nextSquares[cell] = myPlayer
    const nextBW = [...(game.board_winners as (Player | 'draw' | null)[])]
    const sw = smallWinner(nextSquares.slice(b * 9, (b + 1) * 9))
    if (sw) nextBW[b] = sw

    let nextActive: number | null = cellInBoard(cell)
    const targetDone = nextBW[nextActive] != null
    const targetFull = nextSquares.slice(nextActive * 9, (nextActive + 1) * 9).every(Boolean)
    if (targetDone || targetFull) nextActive = null

    const mw2 = macroWinner(nextBW)
    const update: any = {
      squares: nextSquares,
      board_winners: nextBW,
      active_board: nextActive,
      current_turn: myPlayer === 'X' ? 'O' : 'X',
      move_history: [...moveHistory, { cell, player: myPlayer, ts: new Date().toISOString() }],
    }
    if (mw2) { update.winner = mw2; update.status = 'finished' }
    else if (nextSquares.every(Boolean)) { update.winner = 'draw'; update.status = 'finished' }

    const { error: err } = await supabase.from('games').update(update).eq('id', gameId)
    if (err) setError(err.message)
    setAnimatedCell(cell)
    setTimeout(() => setAnimatedCell(null), 250)
  }

  const handleClick = (cell: number) => {
    if (mode === 'local') localHandleClick(cell)
    else onlineHandleClick(cell)
  }

  const gotoIndex = (idx: number) => { setPlaybackIndex(idx); setAnimatedCell(null) }
  const gotoLatest = () => { setPlaybackIndex(null); setAnimatedCell(null) }
  const stepBack = () => { if (playbackIndex === null) setPlaybackIndex(moveHistory.length - 1); else setPlaybackIndex(Math.max(0, playbackIndex - 1)); setAnimatedCell(null) }
  const stepForward = () => { if (playbackIndex === null) return; setPlaybackIndex(Math.min(moveHistory.length - 1, playbackIndex + 1)); setAnimatedCell(null) }

  const resign = () => {
    if (mode === 'online' && gameId) {
      supabase.from('games').update({ winner: myPlayer === 'X' ? 'O' : 'X', status: 'finished' }).eq('id', gameId)
    } else {
      setSquares(Array(81).fill(null))
      setBoardWinners(Array(9).fill(null))
      setActiveBoard(null)
      setMoveHistory([])
      setPlaybackIndex(null)
      setAnimatedCell(null)
      setScores({ X: 0, O: 0 })
    }
  }

  const handleAnalyze = async () => {
    if (!engineReady || isAnalyzing || moveHistory.length === 0) return
    setIsAnalyzing(true)
    setAnalysis(null)
    try {
      const results = await analyzeMoves(moveHistory)
      const analyses: MoveAnalysis[] = results.map((r: any, i: number) => {
        if (r.error || r.result !== null) {
          return {
            index: i,
            san: `${moveHistory[i]?.player ?? '?'} ${notation(moveHistory[i]?.cell ?? 0)}`,
            player: moveHistory[i]?.player ?? 'X',
            cell: moveHistory[i]?.cell ?? 0,
            valueBefore: 0,
            valueAfter: 0,
            drop: 0,
            classification: 'good',
          }
        }
        const valueBefore = r.value ?? 0
        const next = results[i + 1]
        const valueAfter = next && next.value !== undefined ? -(next.value) : 0
        const drop = valueBefore - valueAfter
        return {
          index: i,
          san: `${moveHistory[i]?.player ?? '?'} ${notation(moveHistory[i]?.cell ?? 0)}`,
          player: moveHistory[i]?.player ?? 'X',
          cell: moveHistory[i]?.cell ?? 0,
          valueBefore,
          valueAfter,
          drop,
          classification: classifyDrop(drop),
        }
      })
      setAnalysis(analyses)
    } catch (err) {
      setEngineError(String(err))
    } finally {
      setIsAnalyzing(false)
    }
  }

  const closeReview = () => { setShowReview(false) }
  const openOptions = () => { setShowOptions(true) }
  const closeOptions = () => { setShowOptions(false) }

  const resetLocal = () => {
    setSquares(Array(81).fill(null))
    setBoardWinners(Array(9).fill(null))
    setActiveBoard(null)
    setScores({ X: 0, O: 0 })
    setMoveHistory([])
    setPlaybackIndex(null)
    setAnimatedCell(null)
  }

  if (loading) return <div className="card">Loading game…</div>

  const isMobile = window.innerWidth < 640
  const histLen = moveHistory.length

  const renderCell = (cell: number) => {
    const sq = effectiveSquares[cell]
    const boardIdx = boardOf(cell)
    const boardWon = effectiveBW[boardIdx] != null
    const isWonCell = boardWon || !!sq
    const isLast = cell === animatedCell

    let isPlayable = canPlay
    if (mode === 'local') {
      if (isPlayback || finished || squares[cell]) isPlayable = false
      else {
        const b = boardOf(cell)
        if (activeBoard !== null && b !== activeBoard) {
          const done = boardWinners[activeBoard] != null
          const full = squares.slice(activeBoard * 9, (activeBoard + 1) * 9).every(Boolean)
          if (!done && !full) isPlayable = false
        }
      }
    }

    return (
      <button key={cell} type="button" onClick={() => handleClick(cell)} disabled={isWonCell || !isPlayable}
        className={`cell ${sq ? 'filled' : ''} ${sq === 'X' ? 'x' : 'o'} ${isLast ? 'cell-new' : ''} ${isWonCell ? 'won-cell' : ''}`}>
        {sq}
      </button>
    )
  }

  const renderMiniBoard = (bi: number) => {
    const boardWon = effectiveBW[bi] != null
    const active = effectiveActiveBoard === bi && !boardWon && canPlay
    return (
      <div key={bi} className={`mini-board ${boardWon ? 'won' : ''} ${active ? 'active' : ''}`}>
        {boardWon && (
          <div className="won-mark win-celebrate" style={{ color: effectiveBW[bi] === 'X' ? 'var(--danger)' : 'var(--success)' }}>
            {effectiveBW[bi]}
          </div>
        )}
        {Array.from({ length: 9 }).map((_, ci) => renderCell(bi * 9 + ci))}
      </div>
    )
  }

  const notationChip = (m: MoveRecord, i: number) => {
    const isCurrent = i === playbackIndex
    return (
      <button key={i} type="button" onClick={() => gotoIndex(i)} style={{
        display: 'inline-block', padding: '4px 8px', margin: '2px 4px', borderRadius: 6,
        background: isCurrent ? 'var(--accent-light)' : 'var(--ground-alt)',
        color: isCurrent ? 'var(--accent)' : 'var(--ink)',
        border: `1px solid ${isCurrent ? 'var(--accent)' : 'var(--border)'}`,
        fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap', cursor: 'pointer',
      }}>{i + 1}. {m.player} {notation(m.cell)}</button>
    )
  }

  return (
    <>
      <div style={{ display: 'flex', flexDirection: 'column', width: '100%', maxWidth: 1200, margin: '0 auto', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
          <h1 style={{ fontSize: 24 }}>Super Tic Tac Toe</h1>
          <button className="button" onClick={onBack} style={{ padding: '6px 12px', fontSize: 14 }}>Back to Lobby</button>
        </div>

        {!isMobile ? (
          <div style={{ display: 'flex', gap: 16, justifyContent: 'center', alignItems: 'flex-start', minHeight: 0 }}>
            <div style={{ flex: '0 0 auto', minWidth: 260, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
              <div className="board-wrap" style={{ width: '100%', maxWidth: 380 }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, width: '100%' }}>
                  {Array.from({ length: 9 }).map((_, bi) => renderMiniBoard(bi))}
                </div>
                <div className="board-labels">{[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => <span key={n}>{n}</span>)}</div>
              </div>
              {error && <div style={{ color: 'var(--danger)', marginTop: 10, fontSize: 13 }}>{error}</div>}
            </div>

            <div style={{ flex: '0 0 auto', minWidth: 260, display: 'flex', flexDirection: 'column', gap: 14 }}>
              {mode === 'online' && gameId && (
                <div className="card panel-in">
                  <p>Game ID: <code style={{ background: 'var(--ground-alt)', padding: '2px 6px', borderRadius: 4 }}>{gameId}</code></p>
                  <p>You are: <strong>{myPlayer || 'spectator'}</strong></p>
                  {!finished && !isPlayback && <p>Turn: <strong>{turn}</strong> {canPlay ? '(your turn)' : ''}</p>}
                  {finished && <p style={{ fontSize: 18, fontWeight: 'bold', marginTop: 8, animation: 'celebrate 700ms ease-in-out' }}>{winner === 'draw' ? 'Draw 🤝' : `Winner: ${winner} 🎉`}</p>}
                </div>
              )}
              {mode === 'local' && (
                <div className="card panel-in">
                  <p style={{ fontSize: 13, color: 'var(--ink-muted)', marginBottom: 4 }}>Hotseat — share the device</p>
                  <div style={{ display: 'flex', gap: 14, justifyContent: 'center', marginBottom: 6 }}>
                    <span style={{ fontSize: 13, color: 'var(--ink-muted)' }}>X: {scores.X}</span>
                    <span style={{ fontSize: 13, color: 'var(--ink-muted)' }}>O: {scores.O}</span>
                  </div>
                  {!finished && <p style={{ fontSize: 13, color: 'var(--ink-faint)', marginTop: 10 }}>Play in the highlighted board. The cell you pick sends your opponent there.</p>}
                  <button className="button secondary" onClick={resetLocal} style={{ marginTop: 8, padding: '6px 12px', fontSize: 14 }}>Reset Game</button>
                  <button className="button secondary" onClick={resign} style={{ marginTop: 6, padding: '6px 12px', fontSize: 14 }}>Resign</button>
                </div>
              )}
              {histLen > 0 && <div className="notation-slider">{moveHistory.map((m, i) => notationChip(m, i))}</div>}
              {playbackIndex !== null && (
                <div className="playback-wrap panel-in">
                  <div className="playback-bar">
                    <button className="button" onClick={stepBack} disabled={playbackIndex === 0} style={{ padding: '6px 10px', fontSize: 13 }}>← Back</button>
                    <span className="playback-counter">Move {playbackIndex + 1} of {histLen}</span>
                    <button className="button" onClick={stepForward} disabled={playbackIndex === histLen - 1} style={{ padding: '6px 10px', fontSize: 13 }}>Forward →</button>
                  </div>
                  <button className="button primary" onClick={gotoLatest} style={{ marginTop: 8, width: '100%', fontSize: 13 }}>Latest</button>
                </div>
              )}
              {mode === 'online' && (
                <div className="card panel-in" style={{ flex: 1, minHeight: 200, display: 'flex', flexDirection: 'column' }}>
                  <h2 style={{ fontSize: 18, marginBottom: 8 }}>Chat</h2>
                  <div className="chat-messages">{messages.slice().reverse().map((m) => (
                    <div key={m.id} className="msg-row"><div className="msg-author">{m.author.slice(0, 8)}…</div><div>{m.content}</div></div>
                  ))}</div>
                  <form onSubmit={(e) => {
                    e.preventDefault()
                    if (!chatInput.trim()) return
                    supabase.from('messages').insert({ game_id: gameId, author: clientId, content: chatInput.trim() }).then(() => setChatInput(''))
                  }} style={{ display: 'flex', gap: 6 }}>
                    <input className="input" value={chatInput} onChange={(e) => setChatInput(e.target.value)} placeholder="Type a message…" />
                    <button type="submit" className="button primary" style={{ padding: '8px 14px', fontSize: 14 }}>Send</button>
                  </form>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div>
            {!finished && !isPlayback && <p style={{ fontSize: 13, color: 'var(--ink-muted)', textAlign: 'center', margin: 0 }}>Turn: <strong>{turn}</strong> {mode === 'online' && canPlay ? '(your turn)' : ''}</p>}
            {finished && <p style={{ fontSize: 18, fontWeight: 'bold', margin: '8px 0 4px 0', textAlign: 'center', animation: 'celebrate 700ms ease-in-out' }}>{winner === 'draw' ? 'Draw 🤝' : `Winner: ${winner} 🎉`}</p>}
            <div className="board-wrap" style={{ width: '100%', maxWidth: '100%', marginTop: 10 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6, width: '100%' }}>
                {Array.from({ length: 9 }).map((_, bi) => renderMiniBoard(bi))}
              </div>
            </div>
          </div>
        )}

        <div className="card panel-in" style={{ padding: 14, marginTop: 'auto' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <h2 style={{ margin: 0, fontSize: 16 }}>Moves</h2>
            {histLen > 0 && <button className="button secondary" onClick={gotoLatest} style={{ padding: '4px 10px', fontSize: 12 }}>Latest</button>}
          </div>
          {histLen === 0 ? <p style={{ margin: 0, color: 'var(--ink-muted)', fontSize: 13, textAlign: 'center' }}>No moves yet</p> : (
            <>
              <div className="notation-slider">{moveHistory.map((m, i) => notationChip(m, i))}</div>
              {playbackIndex !== null && (
                <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 8 }}>
                  <button className="button" onClick={stepBack} disabled={playbackIndex === 0} style={{ padding: '6px 12px', fontSize: 13 }}>← Back</button>
                  <span className="playback-counter">Move {playbackIndex + 1} of {histLen}</span>
                  <button className="button" onClick={stepForward} disabled={playbackIndex === histLen - 1} style={{ padding: '6px 12px', fontSize: 13 }}>Forward →</button>
                </div>
              )}
            </>
          )}
        </div>

        <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 10, paddingBottom: 20 }}>
          <button className="button secondary" onClick={stepBack} style={{ padding: '8px 14px', fontSize: 13, minWidth: 70 }}>← Back</button>
          <button className="button secondary" onClick={stepForward} style={{ padding: '8px 14px', fontSize: 13, minWidth: 70 }}>Forward →</button>
          {mode === 'local' && (
            <>
              <button className="button secondary" onClick={resign} style={{ padding: '8px 14px', fontSize: 13, minWidth: 70 }}>Resign</button>
              <button className="button" title="Flag" onClick={() => {}} style={{ padding: '8px', fontSize: 16, minWidth: 44 }}>🚩</button>
              <button className="button" onClick={openOptions} title="Options" style={{ padding: '8px', fontSize: 16, minWidth: 44 }}>⚙️</button>
            </>
          )}
          {mode === 'online' && (
            <>
              <button className="button" onClick={openOptions} title="Options" style={{ padding: '8px', fontSize: 16, minWidth: 44 }}>⚙️</button>
            </>
          )}
        </div>
      </div>

      {showReview && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 60 }}>
          <div className="card panel-in" style={{ maxWidth: 560, width: '90%', maxHeight: '85vh', display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h2 style={{ margin: 0, fontSize: 20 }}>Game Review</h2>
              <button className="button" onClick={closeReview} style={{ padding: '6px 12px', fontSize: 14 }}>Close</button>
            </div>

            {engineError && (
              <div style={{ color: 'var(--danger)', fontSize: 12, marginBottom: 10, padding: 8, background: 'var(--danger-light)', borderRadius: 4 }}>
                Engine unavailable: {engineError}<br />
                Drop engine.wasm + net.bin into public/ and rebuild.
              </div>
            )}
            {!engineReady && !engineError && (
              <div style={{ color: 'var(--ink-muted)', fontSize: 12, marginBottom: 10, textAlign: 'center' }}>
                Loading engine…
              </div>
            )}

            <div style={{ color: 'var(--ink-muted)', fontSize: 13, marginBottom: 14 }}>
              Move-by-move breakdown with engine eval. Eval bar shows side-to-move's advantage (-1 to +1).
            </div>

            {engineReady && !isAnalyzing && analysis === null && (
              <button className="button primary" onClick={handleAnalyze} style={{ width: '100%', marginBottom: 12 }}>
                Analyze Game
              </button>
            )}

            {isAnalyzing && (
              <div style={{ color: 'var(--ink-muted)', fontSize: 12, textAlign: 'center', marginBottom: 10 }}>
                Analyzing moves…
              </div>
            )}

            <div style={{ flex: 1, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 6, padding: 10, background: 'var(--ground-alt)' }}>
              {analysis === null ? (
                <div style={{ color: 'var(--ink-muted)', fontSize: 12, padding: 20, textAlign: 'center' }}>
                  No analysis yet. Click "Analyze Game" to run the engine.
                </div>
              ) : (
                <div>
                  {analysis.map((a, i) => <AnalysisRow key={i} a={a} />)}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {showOptions && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 60 }}>
          <div className="card panel-in" style={{ maxWidth: 420, width: '90%', padding: 24 }}>
            <h2 style={{ margin: '0 0 16 0', fontSize: 20 }}>Options</h2>
            <p style={{ fontSize: 13, color: 'var(--ink-muted)', marginBottom: 16 }}>Theme and appearance options coming soon.</p>
            <button className="button secondary" onClick={closeOptions} style={{ width: '100%' }}>Close</button>
          </div>
        </div>
      )}
    </>
  )
}
