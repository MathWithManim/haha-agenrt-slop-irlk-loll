import { useEffect, useState, useCallback, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { Game, Player, Square, Message, MoveRecord } from '../types'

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

type Mode = 'online' | 'local'

export default function GameBoard({ gameId, onBack, mode }: { gameId?: string; onBack: () => void; mode: Mode }) {
  const [game, setGame] = useState<Game | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [loading, setLoading] = useState(true)
  const [myPlayer, setMyPlayer] = useState<Player | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [chatInput, setChatInput] = useState('')
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' && navigator.onLine)

  // Local hotseat state
  const [localSquares, setLocalSquares] = useState<Square[]>(Array(81).fill(null))
  const [localBW, setLocalBW] = useState<(Player | 'draw' | null)[]>(Array(9).fill(null))
  const localActive = useRef<number | null>(null)
  const [localScores, setLocalScores] = useState({ X: 0, O: 0 })

  // Playback state
  const [moveHistory, setMoveHistory] = useState<MoveRecord[]>([])
  const [playbackIndex, setPlaybackIndex] = useState<number | null>(null)
  const [animatedCell, setAnimatedCell] = useState<number | null>(null)

  const clientId = localStorage.getItem('ttt_client') || crypto.randomUUID()
  localStorage.setItem('ttt_client', clientId)

  const boardOf = (c: number) => Math.floor(c / 9)
  const cellInBoard = (c: number) => c % 9

  const notation = (cell: number) => `${boardOf(cell) + 1}-${cellInBoard(cell) + 1}`

  const squaresFromHistory = useCallback((hist: MoveRecord[]): Square[] => {
    const s: Square[] = Array(81).fill(null)
    for (const m of hist) s[m.cell] = m.player
    return s
  }, [])

  const computeBW = useCallback((squares: Square[]): (Player | 'draw' | null)[] => {
    return Array.from({ length: 9 }, (_, i) => smallWinner(squares.slice(i * 9, (i + 1) * 9)))
  }, [])

  // ---------- Online fetch ----------
  const fetchGame = useCallback(async () => {
    if (!gameId) return
    const { data, error: err } = await supabase
      .from('games')
      .select('*')
      .eq('id', gameId)
      .single()
    if (err || !data) {
      setError('Game not found')
      setLoading(false)
      return
    }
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
    } else {
      setMyPlayer(null)
    }
    setLoading(false)
  }, [gameId, clientId])

  useEffect(() => {
    if (mode === 'online') { fetchGame() } else { setLoading(false) }
  }, [mode, fetchGame])

  // ---------- Online realtime: game ----------
  useEffect(() => {
    if (mode !== 'online' || !gameId) return
    const channel = supabase.channel(`game:${gameId}`)
    channel
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'games', filter: `id=eq.${gameId}` },
        (payload) => {
          const g = payload.new as Game
          setGame(g)
          setMoveHistory((g.move_history as MoveRecord[]) || [])
          setPlaybackIndex(null)
        },
      )
      .subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [mode, gameId])

  // ---------- Online realtime: chat ----------
  useEffect(() => {
    if (mode !== 'online' || !gameId) return
    const load = async () => {
      const { data } = await supabase
        .from('messages')
        .select('*')
        .eq('game_id', gameId)
        .order('created_at', { ascending: true })
      if (data) setMessages(data as Message[])
    }
    load()
    const channel = supabase.channel(`chat:${gameId}`)
    channel
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `game_id=eq.${gameId}` },
        (payload) => {
          setMessages((prev) => [...prev, payload.new as Message])
        },
      )
      .subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [mode, gameId])

  // ---------- Online/offline ----------
  useEffect(() => {
    setIsOnline(navigator.onLine)
    const onOnline = () => setIsOnline(true)
    const onOffline = () => setIsOnline(false)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [])

  // ---------- Effective display state ----------
  const isPlayback = playbackIndex !== null
  const effectiveHist = isPlayback ? moveHistory.slice(0, playbackIndex + 1) : moveHistory
  const effectiveSquares = squaresFromHistory(effectiveHist)
  const effectiveBW = computeBW(effectiveSquares)

  const lastMove = effectiveHist.length > 0 ? effectiveHist[effectiveHist.length - 1] : null
  const lastCell = lastMove?.cell ?? null

  const activeBoard = (() => {
    if (mode === 'local') {
      const lastMove = moveHistory.length > 0 ? moveHistory[moveHistory.length - 1] : null
      const lastCell = lastMove?.cell ?? null
      if (lastCell === null) return null
      const b = cellInBoard(lastCell)
      const done = localBW[b] != null
      const full = localSquares.slice(b * 9, (b + 1) * 9).every(Boolean)
      return (done || full) ? null : b
    }
    if (lastCell === null) return null
    const b = cellInBoard(lastCell)
    const done = effectiveBW[b] != null
    const full = effectiveSquares.slice(b * 9, (b + 1) * 9).every(Boolean)
    return (done || full) ? null : b
  })()

  const turn = mode === 'local'
    ? (moveHistory.length % 2 === 0 ? 'X' : 'O')
    : (effectiveHist.length % 2 === 0 ? 'X' : 'O')

  const localMw = macroWinner(localBW)
  const localFinished = localMw != null || localSquares.every(Boolean)
  const localWinnerState = localFinished ? (localMw ?? (localSquares.every(Boolean) ? 'draw' : null)) : null

  const mw = mode === 'local' ? localMw : macroWinner(effectiveBW)
  const finished = mode === 'local' ? localFinished : (mw != null || effectiveSquares.every(Boolean))
  const winner = mode === 'local' ? localWinnerState : (finished ? (mw ?? (effectiveSquares.every(Boolean) ? 'draw' : null)) : null)

  const myTurn = mode === 'online' ? turn === myPlayer && !finished && !isPlayback : true
  const canPlay = mode === 'online' ? myTurn && !isPlayback : !finished && !isPlayback

  // ---------- Local move ----------
  const localPlayable = useCallback(
    (cell: number) => {
      if (macroWinner(localBW) != null || localSquares.every(Boolean)) return false
      if (localSquares[cell]) return false
      const b = boardOf(cell)
      if (localActive.current === null) return true
      const done = localBW[localActive.current] != null
      const full = localSquares.slice(localActive.current * 9, (localActive.current + 1) * 9).every(Boolean)
      return !(b !== localActive.current && !done && !full)
    },
    [localSquares, localBW],
  )

  const localHandleClick = (cell: number) => {
    if (!localPlayable(cell) || isPlayback) return
    const b = boardOf(cell)
    const next = [...localSquares]
    next[cell] = turn

    const nextBW = [...localBW]
    const sw = smallWinner(next.slice(b * 9, (b + 1) * 9))
    if (sw) nextBW[b] = sw

    let nextActive: number | null = cellInBoard(cell)
    const targetDone = nextBW[nextActive] != null
    const targetFull = next.slice(nextActive * 9, (nextActive + 1) * 9).every(Boolean)
    if (targetDone || targetFull) nextActive = null

    const mw2 = macroWinner(nextBW)
    setLocalSquares(next)
    setLocalBW(nextBW)
    localActive.current = nextActive
    setMoveHistory([...moveHistory, { cell, player: turn, ts: new Date().toISOString() }])
    setAnimatedCell(cell)
    setTimeout(() => setAnimatedCell(null), 250)
    if (mw2) {
      setLocalScores((s) => ({ ...s, [mw2]: (s[mw2] || 0) + 1 }))
    }
  }

  // ---------- Online move ----------
  const onlinePlayable = useCallback(
    (cell: number) => {
      if (!game || game.status !== 'active' || game.winner || isPlayback) return false
      if (game.current_turn !== myPlayer) return false
      if (game.squares[cell]) return false
      const b = boardOf(cell)
      if (game.active_board === null) return true
      if (b !== game.active_board) {
        const done = (game.board_winners as (Player | 'draw' | null)[])[game.active_board] != null
        const full = game.squares.slice(game.active_board * 9, (game.active_board + 1) * 9).every(Boolean)
        return !(b !== game.active_board && !done && !full)
      }
      return true
    },
    [game, myPlayer, isPlayback],
  )

  const onlineHandleClick = async (cell: number) => {
    if (!onlinePlayable(cell)) return
    const b = boardOf(cell)
    const nextSquares = [...(game!.squares as Square[])]
    nextSquares[cell] = myPlayer!

    const nextBW = [...(game!.board_winners as (Player | 'draw' | null)[])]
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
    if (mw2) {
      update.winner = mw2
      update.status = 'finished'
    } else if (nextSquares.every(Boolean)) {
      update.winner = 'draw'
      update.status = 'finished'
    }

    const { error: err } = await supabase.from('games').update(update).eq('id', gameId)
    if (err) setError(err.message)
    setAnimatedCell(cell)
    setTimeout(() => setAnimatedCell(null), 250)
  }

  const handleClick = (cell: number) => {
    if (mode === 'local') localHandleClick(cell)
    else onlineHandleClick(cell)
  }

  // ---------- Playback controls ----------
  const gotoIndex = (idx: number) => {
    setPlaybackIndex(idx)
    setAnimatedCell(null)
  }

  const gotoLatest = () => {
    setPlaybackIndex(null)
    setAnimatedCell(null)
  }

  const togglePlayback = () => {
    if (playbackIndex !== null) { setPlaybackIndex(null); setAnimatedCell(null) }
    else { setPlaybackIndex(moveHistory.length - 1) }
  }

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!chatInput.trim()) return
    if (mode === 'online' && gameId) {
      const { error: err } = await supabase
        .from('messages')
        .insert({ game_id: gameId, author: clientId, content: chatInput.trim() })
      if (err) setError(err.message)
    }
    setChatInput('')
  }

  if (loading) return <div className="card">Loading game…</div>

  const isMobile = window.innerWidth < 640
  const histLen = moveHistory.length

  const renderCell = (cell: number) => {
    const sq = mode === 'local' ? localSquares[cell] : effectiveSquares[cell]
    const boardIdx = boardOf(cell)
    const isPlayable =
      mode === 'local' ? localPlayable(cell) : onlinePlayable(cell)
    const boardWon = mode === 'local' ? localBW[boardIdx] : effectiveBW[boardIdx]
    const isWonCell = boardWon != null || !!sq
    const isLast = cell === animatedCell
    return (
      <button
        key={cell}
        onClick={() => handleClick(cell)}
        disabled={isWonCell || !isPlayable}
        className={`cell ${sq ? 'filled' : ''} ${sq === 'X' ? 'x' : 'o'} ${isLast ? 'cell-new' : ''} ${isWonCell ? 'won-cell' : ''}`}
      >
        {sq}
      </button>
    )
  }

  const renderMiniBoard = (bi: number) => {
    const boardWon = mode === 'local' ? localBW[bi] : effectiveBW[bi]
    const won = boardWon != null
    const active = activeBoard === bi && !won && canPlay
    return (
      <div
        key={bi}
        className={`mini-board ${won ? 'won' : ''} ${active ? 'active' : ''}`}
      >
        {won && (
          <div className="won-mark win-celebrate" style={{ color: boardWon === 'X' ? 'var(--danger)' : 'var(--success)' }}>
            {boardWon}
          </div>
        )}
        {Array.from({ length: 9 }).map((_, ci) => renderCell(bi * 9 + ci))}
      </div>
    )
  }

  const notationChip = (m: MoveRecord, i: number) => {
    const isCurrent = i === playbackIndex
    return (
      <span
        key={i}
        style={{
          display: 'inline-block',
          padding: '4px 8px',
          margin: '2px 4px',
          borderRadius: 6,
          background: isCurrent ? 'var(--accent-light)' : 'var(--ground-alt)',
          color: isCurrent ? 'var(--accent)' : 'var(--ink)',
          border: `1px solid ${isCurrent ? 'var(--accent)' : 'var(--border)'}`,
          fontSize: 12,
          fontWeight: 600,
          whiteSpace: 'nowrap',
        }}
      >
        {i + 1}. {m.player} {notation(m.cell)}
      </span>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: '100%', maxWidth: 1200, margin: '0 auto', gap: 16 }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <h1 style={{ fontSize: 24 }}>Super Tic Tac Toe</h1>
        <button className="button" onClick={onBack} style={{ padding: '6px 12px', fontSize: 14 }}>
          Back to Lobby
        </button>
      </div>

      {/* Connection / mode banner */}
      {mode === 'online' && (
        <div className={`connection-banner ${isOnline ? 'online-mode' : 'offline-mode'}`}>
          {isOnline ? '🌐 Online' : '📴 Offline'}
        </div>
      )}
      {mode === 'local' && (
        <div className="connection-banner local-mode">📱 Local (offline)</div>
      )}

      {!isMobile ? (
        /* ---------- PC: left panel bigger, board right ---------- */
        <div style={{ display: 'flex', gap: 20, flex: 1, minHeight: 0 }}>
          {/* LEFT: bigger panel */}
          <div style={{ flex: 1.6, minWidth: 300, display: 'flex', flexDirection: 'column', gap: 14 }}>
            {/* Game info (online) */}
            {mode === 'online' && gameId && (
              <div className="card panel-in">
                <p>
                  Game ID:{' '}
                  <code style={{ background: 'var(--ground-alt)', padding: '2px 6px', borderRadius: 4 }}>
                    {gameId}
                  </code>
                </p>
                <p>You are: <strong>{myPlayer || 'spectator'}</strong></p>
                {!finished && !isPlayback && (
                  <p>Turn: <strong>{turn}</strong> {myTurn ? '(your turn)' : ''}</p>
                )}
                {finished && (
                  <p style={{ fontSize: 18, fontWeight: 'bold', marginTop: 8, animation: 'celebrate 700ms ease-in-out' }}>
                    {winner === 'draw' ? 'Draw 🤝' : `Winner: ${winner} 🎉`}
                  </p>
                )}
                <p style={{ fontSize: 13, color: 'var(--ink-faint)', marginTop: 12 }}>
                  Play in the highlighted board. The cell you pick sends your opponent there.
                </p>
              </div>
            )}

            {/* Local mode info */}
            {mode === 'local' && (
              <div className="card panel-in">
                <p style={{ fontSize: 14, color: 'var(--ink-muted)', marginBottom: 4 }}>
                  Hotseat — share the device
                </p>
                <div style={{ display: 'flex', gap: 14, justifyContent: 'center', marginBottom: 6 }}>
                  <span style={{ fontSize: 13, color: 'var(--ink-muted)' }}>X: {localScores.X}</span>
                  <span style={{ fontSize: 13, color: 'var(--ink-muted)' }}>O: {localScores.O}</span>
                </div>
                {finished && (
                  <p style={{ fontSize: 18, fontWeight: 'bold', marginTop: 6, animation: 'celebrate 700ms ease-in-out' }}>
                    {winner === 'draw' ? 'Draw 🤝' : `Winner: ${winner} 🎉`}
                  </p>
                )}
                {!finished && (
                  <p style={{ fontSize: 13, color: 'var(--ink-faint)', marginTop: 10 }}>
                    Play in the highlighted board. The cell you pick sends your opponent there.
                  </p>
                )}
                <button className="button secondary" onClick={() => {
                  setLocalSquares(Array(81).fill(null))
                  setLocalBW(Array(9).fill(null))
                  localActive.current = null
                  setLocalScores({ X: 0, O: 0 })
                  setMoveHistory([])
                  setPlaybackIndex(null)
                  setAnimatedCell(null)
                }} style={{ marginTop: 8, padding: '6px 12px', fontSize: 14 }}>
                  Reset Game
                </button>
              </div>
            )}

            {/* Playback toggle */}
            {histLen > 0 && (
              <button
                className="button secondary"
                onClick={togglePlayback}
                style={{ padding: '8px 14px', fontSize: 14, alignSelf: 'flex-start' }}
              >
                {playbackIndex !== null ? 'Exit Playback' : '📜 Moves (' + histLen + ')'}
              </button>
            )}

            {/* Playback panel */}
            {playbackIndex !== null && (
              <div className="card panel-in">
                <div style={{ display: 'flex', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
                  <button
                    className="button"
                    onClick={() => gotoIndex(Math.max(0, playbackIndex - 1))}
                    disabled={playbackIndex === 0}
                    style={{ padding: '6px 10px', fontSize: 13 }}
                  >
                    Prev
                  </button>
                  <span style={{ fontSize: 13, color: 'var(--ink-muted)', fontWeight: 600 }}>
                    Move {playbackIndex + 1} of {histLen}
                  </span>
                  <button
                    className="button"
                    onClick={() => gotoIndex(Math.min(histLen - 1, playbackIndex + 1))}
                    disabled={playbackIndex === histLen - 1}
                    style={{ padding: '6px 10px', fontSize: 13 }}
                  >
                    Next
                  </button>
                  <button
                    className="button primary"
                    onClick={gotoLatest}
                    style={{ padding: '6px 10px', fontSize: 13 }}
                  >
                    Latest
                  </button>
                </div>
                <div className="moves-list">
                  {effectiveHist.map((m, i) => (
                    <div
                      key={i}
                      className={`move-row ${i === playbackIndex ? 'current' : ''}`}
                    >
                      <span>Move {i + 1}</span>
                      <span style={{ fontWeight: 700, color: m.player === 'X' ? 'var(--danger)' : 'var(--success)' }}>
                        {m.player} {notation(m.cell)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Chat */}
            <div className="card panel-in" style={{ flex: 1, minHeight: 200, display: 'flex', flexDirection: 'column' }}>
              <h2 style={{ fontSize: 18, marginBottom: 8 }}>Chat</h2>
              <div
                style={{
                  flex: 1,
                  overflowY: 'auto',
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                  padding: 10,
                  marginBottom: 10,
                  background: 'var(--ground-alt)',
                  display: 'flex',
                  flexDirection: 'column-reverse',
                }}
              >
                {messages.slice().reverse().map((m, i) => (
                  <div
                    key={m.id}
                    style={{
                      marginBottom: 8,
                      paddingBottom: 6,
                      borderBottom: '1px solid var(--border)',
                      animation: i === 0 ? 'slideIn 250ms ease-out' : undefined,
                    }}
                  >
                    <div style={{ fontSize: 12, opacity: 0.6, marginBottom: 2 }}>
                      {m.author.slice(0, 8)}…
                    </div>
                    <div>{m.content}</div>
                  </div>
                ))}
              </div>
              {mode === 'online' && (
                <form onSubmit={sendMessage} style={{ display: 'flex', gap: 6 }}>
                  <input
                    className="input"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Type a message…"
                  />
                  <button type="submit" className="button primary" style={{ padding: '8px 14px', fontSize: 14 }}>
                    Send
                  </button>
                </form>
              )}
            </div>
          </div>

          {/* RIGHT: board */}
          <div style={{ flex: 1, minWidth: 260, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
            <div className="board-wrap" style={{ width: '100%', maxWidth: 460 }}>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, 1fr)',
                  gap: 10,
                  width: '100%',
                }}
              >
                {Array.from({ length: 9 }).map((_, bi) => renderMiniBoard(bi))}
              </div>
            </div>
            {error && (
              <div style={{ color: 'var(--danger)', marginTop: 10, fontSize: 13 }}>
                {error}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* ---------- Mobile: notation slider top, board below, chat below ---------- */
        <>
          {/* Notation slider at top */}
          {histLen > 0 && (
            <div className="card panel-in" style={{ padding: 12, overflowX: 'auto', display: 'flex', gap: 6, whiteSpace: 'nowrap' }}>
              <div style={{ fontSize: 12, color: 'var(--ink-muted)', fontWeight: 600, marginRight: 8, alignSelf: 'center' }}>
                Moves:
              </div>
              {moveHistory.map((m, i) => notationChip(m, i))}
              {playbackIndex !== null && (
                <button
                  className="button secondary"
                  onClick={gotoLatest}
                  style={{ padding: '4px 10px', fontSize: 12, marginLeft: 6 }}
                >
                  Latest
                </button>
              )}
            </div>
          )}

          {/* Board */}
          <div className="board-wrap" style={{ width: '100%', maxWidth: '100%', marginTop: 10 }}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: 6,
                width: '100%',
              }}
            >
              {Array.from({ length: 9 }).map((_, bi) => renderMiniBoard(bi))}
            </div>
          </div>

          {/* Turn / status */}
          {!finished && !isPlayback && (
            <p style={{ fontSize: 13, color: 'var(--ink-muted)', margin: '8px 0 4px 0', textAlign: 'center' }}>
              Turn: <strong>{turn}</strong> {mode === 'online' && myTurn ? '(your turn)' : ''}
            </p>
          )}
          {finished && (
            <p style={{ fontSize: 18, fontWeight: 'bold', margin: '8px 0 4px 0', textAlign: 'center', animation: 'celebrate 700ms ease-in-out' }}>
              {winner === 'draw' ? 'Draw 🤝' : `Winner: ${winner} 🎉`}
            </p>
          )}

          {/* Mobile chat below board */}
          <div style={{ borderTop: '1px solid var(--border)', marginTop: 12, paddingTop: 10 }}>
            <h2 style={{ fontSize: 18, marginBottom: 8 }}>Chat</h2>
            <div
              style={{
                height: 200,
                overflowY: 'auto',
                border: '1px solid var(--border)',
                borderRadius: 8,
                padding: 10,
                marginBottom: 10,
                background: 'var(--ground-alt)',
                display: 'flex',
                flexDirection: 'column-reverse',
              }}
            >
              {messages.slice().reverse().map((m, i) => (
                <div
                  key={m.id}
                  style={{
                    marginBottom: 8,
                    paddingBottom: 6,
                    borderBottom: '1px solid var(--border)',
                    animation: i === 0 ? 'slideIn 250ms ease-out' : undefined,
                  }}
                >
                  <div style={{ fontSize: 12, opacity: 0.6, marginBottom: 2 }}>
                    {m.author.slice(0, 8)}…
                  </div>
                  <div>{m.content}</div>
                </div>
              ))}
            </div>
            {mode === 'online' && (
              <form onSubmit={sendMessage} style={{ display: 'flex', gap: 6 }}>
                <input className="input" value={chatInput} onChange={(e) => setChatInput(e.target.value)} placeholder="Type a message…" />
                <button type="submit" className="button primary" style={{ padding: '8px 14px', fontSize: 14 }}>
                  Send
                </button>
              </form>
            )}
          </div>
        </>
      )}
    </div>
  )
}
