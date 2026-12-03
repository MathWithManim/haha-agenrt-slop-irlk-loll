import { useEffect, useState, useCallback, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { Game, Player, Square, Message } from '../types'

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

  // Local-only state (hotseat 2-player, no Supabase)
  const [localSquares, setLocalSquares] = useState<Square[]>(Array(81).fill(null))
  const [localBW, setLocalBW] = useState<(Player | 'draw' | null)[]>(Array(9).fill(null))
  const [localTurn, setLocalTurn] = useState<Player>('X')
  const localActive = useRef<number | null>(null)
  const [localScores, setLocalScores] = useState({ X: 0, O: 0 })
  const [localWinner, setLocalWinner] = useState<Player | 'draw' | null>(null)

  const clientId = localStorage.getItem('ttt_client') || crypto.randomUUID()
  localStorage.setItem('ttt_client', clientId)

  const boardOf = (cell: number) => Math.floor(cell / 9)
  const cellInBoard = (cell: number) => cell % 9

  // Online fetch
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

    if (g.player_x === clientId) {
      setMyPlayer('X')
    } else if (g.player_o === clientId) {
      setMyPlayer('O')
    } else if (!g.player_o) {
      await supabase.from('games').update({ player_o: clientId }).eq('id', gameId)
      setMyPlayer('O')
      const { data: g2 } = await supabase.from('games').select('*').eq('id', gameId).single()
      setGame(g2 as Game)
    } else {
      setMyPlayer(null)
    }
    setLoading(false)
  }, [gameId, clientId])

  useEffect(() => {
    if (mode === 'online') {
      fetchGame()
    } else {
      setLoading(false)
    }
  }, [mode, fetchGame])

  // Online realtime: game state
  useEffect(() => {
    if (mode !== 'online' || !gameId) return
    const channel = supabase.channel(`game:${gameId}`)
    channel
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'games',
          filter: `id=eq.${gameId}`,
        },
        (payload) => {
          setGame(payload.new as Game)
        },
      )
      .subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [mode, gameId])

  // Online realtime: chat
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
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `game_id=eq.${gameId}`,
        },
        (payload) => {
          setMessages((prev) => [...prev, payload.new as Message])
        },
      )
      .subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [mode, gameId])

  // Online/offline detection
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

  // ---- Local (offline/hotseat) mechanics ----
  const localPlayable = useCallback(
    (cell: number) => {
      if (localWinner) return false
      if (localSquares[cell]) return false
      const b = boardOf(cell)
      if (localActive.current === null) return true
      if (b !== localActive.current) {
        const done = localBW[localActive.current] != null
        const full = localSquares.slice(localActive.current * 9, (localActive.current + 1) * 9).every(Boolean)
        if (!done && !full) return false
      }
      return true
    },
    [localSquares, localBW, localWinner],
  )

  const localHandleClick = (cell: number) => {
    if (!localPlayable(cell)) return
    const b = boardOf(cell)
    const next = [...localSquares]
    next[cell] = localTurn

    const nextBW = [...localBW]
    const sw = smallWinner(next.slice(b * 9, (b + 1) * 9))
    if (sw) nextBW[b] = sw

    let nextActive: number | null = cellInBoard(cell)
    const targetDone = nextBW[nextActive] != null
    const targetFull = next.slice(nextActive * 9, (nextActive + 1) * 9).every(Boolean)
    if (targetDone || targetFull) nextActive = null

    const mw = macroWinner(nextBW)
    setLocalSquares(next)
    setLocalBW(nextBW)
    localActive.current = nextActive
    setLocalTurn(localTurn === 'X' ? 'O' : 'X')
    if (mw) {
      setLocalWinner(mw)
      setLocalScores((s) => ({ ...s, [mw]: (s[mw] || 0) + 1 }))
    } else if (next.every(Boolean)) {
      setLocalWinner('draw')
    }
  }

  const resetLocal = () => {
    setLocalSquares(Array(81).fill(null))
    setLocalBW(Array(9).fill(null))
    localActive.current = null
    setLocalTurn('X')
    setLocalWinner(null)
  }

  // ---- Online move ----
  const onlinePlayable = useCallback(
    (cell: number) => {
      if (!game || game.status !== 'active' || game.winner) return false
      if (game.current_turn !== myPlayer) return false
      if (game.squares[cell]) return false
      const b = boardOf(cell)
      if (game.active_board === null) return true
      if (b !== game.active_board) {
        const done = (game.board_winners as (Player | 'draw' | null)[])[game.active_board] != null
        const full = game.squares.slice(game.active_board * 9, (game.active_board + 1) * 9).every(Boolean)
        if (!done && !full) return false
      }
      return true
    },
    [game, myPlayer],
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

    const mw = macroWinner(nextBW)
    const update: any = {
      squares: nextSquares,
      board_winners: nextBW,
      active_board: nextActive,
      current_turn: myPlayer === 'X' ? 'O' : 'X',
    }
    if (mw) {
      update.winner = mw
      update.status = 'finished'
    } else if (nextSquares.every(Boolean)) {
      update.winner = 'draw'
      update.status = 'finished'
    }

    const { error: err } = await supabase.from('games').update(update).eq('id', gameId)
    if (err) setError(err.message)
  }

  const handleClick = (cell: number) => {
    if (mode === 'local') {
      localHandleClick(cell)
    } else {
      onlineHandleClick(cell)
    }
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

  const turn = mode === 'local' ? localTurn : (game?.current_turn ?? 'X')
  const myTurn =
    mode === 'local'
      ? true
      : game && turn === myPlayer && game.status === 'active' && !game.winner
  const finished =
    mode === 'local' ? !!localWinner : game ? game.status === 'finished' : false
  const winner =
    mode === 'local' ? localWinner : game ? game.winner : null
  const squares = mode === 'local' ? localSquares : game ? game.squares : []
  const bw = mode === 'local' ? localBW : game ? (game.board_winners as (Player | 'draw' | null)[]) : []
  const activeBoard =
    mode === 'local' ? localActive.current : game ? game.active_board : null

  const isMobile = window.innerWidth < 640

  return (
    <div
      style={{
        display: 'flex',
        gap: 20,
        flexDirection: isMobile ? 'column' : 'row',
        flexWrap: 'wrap',
        width: '100%',
        maxWidth: 1000,
        justifyContent: 'center',
      }}
    >
      <div style={{ flex: 1, minWidth: 280, maxWidth: 460 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <h1 style={{ fontSize: 24 }}>Super Tic Tac Toe</h1>
          <button className="button" onClick={onBack} style={{ padding: '6px 12px', fontSize: 14 }}>
            Back to Lobby
          </button>
        </div>

        {/* Connection / mode banner */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            marginBottom: 12,
            padding: '8px 12px',
            borderRadius: 6,
            background: mode === 'local' ? 'var(--success-light)' : isOnline ? 'var(--success-light)' : 'var(--danger-light)',
            color: mode === 'local' ? 'var(--success)' : isOnline ? 'var(--success)' : 'var(--danger)',
            fontSize: 13,
            fontWeight: 500,
          }}
        >
          {mode === 'local' ? '📱 Local (offline)' : isOnline ? '🌐 Online' : '📴 Offline'}
        </div>

        {mode === 'online' && gameId && (
          <>
            <p>
              Game ID:{' '}
              <code style={{ background: 'var(--ground-alt)', padding: '2px 6px', borderRadius: 4 }}>
                {gameId}
              </code>
            </p>
            <p>You are: <strong>{myPlayer || 'spectator'}</strong></p>
            {finished ? (
              <p style={{ fontSize: 18, fontWeight: 'bold', marginTop: 8 }}>
                {winner === 'draw' ? 'Draw 🤝' : `Winner: ${winner} 🎉`}
              </p>
            ) : (
              <p>Turn: <strong>{turn}</strong> {myTurn ? '(your turn)' : ''}</p>
            )}
            <p style={{ fontSize: 13, color: 'var(--ink-faint)', marginTop: 12 }}>
              Play in the highlighted board. The cell you pick sends your opponent to that board.
            </p>
          </>
        )}

        {mode === 'local' && (
          <>
            <p>You are: <strong>{turn}</strong> (hotseat — share the device)</p>
            {finished ? (
              <p style={{ fontSize: 18, fontWeight: 'bold', marginTop: 8 }}>
                {winner === 'draw' ? 'Draw 🤝' : `Winner: ${winner} 🎉`}
              </p>
            ) : (
              <p>Turn: <strong>{turn}</strong></p>
            )}
            <div style={{ display: 'flex', gap: 10, marginTop: 8, justifyContent: 'center' }}>
              <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>X: {localScores.X}</span>
              <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>O: {localScores.O}</span>
            </div>
            <button className="button secondary" onClick={resetLocal} style={{ marginTop: 8, padding: '6px 12px', fontSize: 14 }}>
              Reset Game
            </button>
            <p style={{ fontSize: 13, color: 'var(--ink-faint)', marginTop: 12 }}>
              Play in the highlighted board. The cell you pick sends your opponent to that board.
            </p>
          </>
        )}

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: 8,
            margin: '16px 0',
            width: '100%',
            maxWidth: 360,
            marginLeft: 'auto',
            marginRight: 'auto',
          }}
        >
          {Array.from({ length: 9 }).map((_, bi) => {
            const won = bw[bi] != null
            const active = activeBoard === null || activeBoard === bi
            return (
              <div
                key={bi}
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, 1fr)',
                  gap: 4,
                  border: active && !won ? '3px solid var(--accent)' : '1px solid var(--border)',
                  borderRadius: 8,
                  background: won ? 'var(--ground-alt)' : 'var(--ground)',
                  padding: 6,
                  minHeight: 120,
                  boxShadow: won ? 'none' : 'var(--shadow)',
                }}
              >
                {Array.from({ length: 9 }).map((_, ci) => {
                  const cell = bi * 9 + ci
                  const sq = squares[cell]
                  const isPlayable =
                    mode === 'local' ? localPlayable(cell) : onlinePlayable(cell)
                  return (
                    <button
                      key={ci}
                      onClick={() => handleClick(cell)}
                      disabled={won || !!sq || !isPlayable}
                      style={{
                        height: '44px',
                        fontSize: 20,
                        fontWeight: 'bold',
                        background: sq ? 'var(--ground-alt)' : 'transparent',
                        color: sq === 'X' ? 'var(--danger)' : sq === 'O' ? 'var(--success)' : 'var(--ink-faint)',
                        border: '1px solid var(--border)',
                        borderRadius: 6,
                        cursor: isPlayable ? 'pointer' : 'default',
                        transition: 'all 120ms ease',
                        WebkitTapHighlightColor: 'transparent',
                      }}
                    >
                      {sq}
                    </button>
                  )
                })}
              </div>
            )
          })}
        </div>
        {error && (
          <div
            style={{
              color: 'var(--danger)',
              marginBottom: 12,
              fontSize: 14,
            }}
          >
            {error}
          </div>
        )}
      </div>

      {isMobile ? (
        <div style={{ width: '100%', maxWidth: 420, borderTop: '1px solid var(--border)', marginTop: 16, paddingTop: 12 }}>
          <div style={{ borderLeft: 'none', paddingLeft: 0, width: '100%' }}>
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
              {messages.slice().reverse().map((m) => (
                <div
                  key={m.id}
                  style={{
                    marginBottom: 8,
                    paddingBottom: 6,
                    borderBottom: '1px solid var(--border)',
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
                <button
                  type="submit"
                  className="button primary"
                  style={{ padding: '8px 14px', fontSize: 14 }}
                >
                  Send
                </button>
              </form>
            )}
          </div>
        </div>
      ) : (
        <div style={{ width: 300, minWidth: 260, borderLeft: '1px solid var(--border)', paddingLeft: 16 }}>
          <h2 style={{ fontSize: 18, marginBottom: 8 }}>Chat</h2>
          <div
            style={{
              height: 260,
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
            {messages.slice().reverse().map((m) => (
              <div
                key={m.id}
                style={{
                  marginBottom: 8,
                  paddingBottom: 6,
                  borderBottom: '1px solid var(--border)',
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
              <button
                type="submit"
                className="button primary"
                style={{ padding: '8px 14px', fontSize: 14 }}
              >
                Send
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  )
}
