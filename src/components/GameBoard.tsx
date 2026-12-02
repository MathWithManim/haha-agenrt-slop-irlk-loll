import { useEffect, useState, useCallback } from 'react'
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

export default function GameBoard({ gameId, onBack }: { gameId: string; onBack: () => void }) {
  const [game, setGame] = useState<Game | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [loading, setLoading] = useState(true)
  const [myPlayer, setMyPlayer] = useState<Player | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [chatInput, setChatInput] = useState('')

  const clientId = localStorage.getItem('ttt_client') || crypto.randomUUID()
  localStorage.setItem('ttt_client', clientId)

  const boardOf = (cell: number) => Math.floor(cell / 9)
  const cellInBoard = (cell: number) => cell % 9

  const fetchGame = useCallback(async () => {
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

    if (!g.player_o) {
      await supabase.from('games').update({ player_o: clientId }).eq('id', gameId)
      setMyPlayer('O')
      const { data: g2 } = await supabase.from('games').select('*').eq('id', gameId).single()
      setGame(g2 as Game)
    } else if (g.player_x === clientId) {
      setMyPlayer('X')
    } else if (g.player_o === clientId) {
      setMyPlayer('O')
    } else {
      setMyPlayer(null)
    }
    setLoading(false)
  }, [gameId, clientId])

  useEffect(() => {
    fetchGame()
  }, [fetchGame])

  useEffect(() => {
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
  }, [gameId])

  useEffect(() => {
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
  }, [gameId])

  const playable = useCallback(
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

  const handleClick = async (cell: number) => {
    if (!playable(cell)) return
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

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!chatInput.trim()) return
    const { error: err } = await supabase
      .from('messages')
      .insert({ game_id: gameId, author: clientId, content: chatInput.trim() })
    if (err) setError(err.message)
    setChatInput('')
  }

  if (loading) return <div className="card">Loading game…</div>
  if (error) return (
    <div className="card" style={{ color: 'var(--danger)' }}>{error}</div>
  )
  if (!game) return <div className="card">No game</div>

  const myTurn = game.current_turn === myPlayer && game.status === 'active' && !game.winner
  const bw = game.board_winners as (Player | 'draw' | null)[]

  return (
    <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', width: '100%', maxWidth: 1000, justifyContent: 'center' }}>
      <div style={{ flex: 1, minWidth: 300, maxWidth: 420 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <h1 style={{ fontSize: 24 }}>Super Tic Tac Toe</h1>
          <button className="button" onClick={onBack} style={{ padding: '6px 12px', fontSize: 14 }}>
            Back to Lobby
          </button>
        </div>
        <p>
          Game ID:{' '}
          <code style={{ background: 'var(--ground-alt)', padding: '2px 6px', borderRadius: 4 }}>
            {game.id}
          </code>
        </p>
        <p>You are: <strong>{myPlayer || 'spectator'}</strong></p>
        {game.status === 'finished' ? (
          <p style={{ fontSize: 18, fontWeight: 'bold', marginTop: 8 }}>
            {game.winner === 'draw' ? 'Draw 🤝' : `Winner: ${game.winner} 🎉`}
          </p>
        ) : (
          <p>Turn: <strong>{game.current_turn}</strong> {myTurn ? '(your turn)' : ''}</p>
        )}
        <p style={{ fontSize: 13, color: 'var(--ink-faint)', marginTop: 12 }}>
          Play in the highlighted board. The cell you pick sends your opponent to that board.
        </p>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: 8,
            margin: '16px 0',
            width: '100%',
          }}
        >
          {Array.from({ length: 9 }).map((_, bi) => {
            const won = bw[bi] != null
            const active = game.active_board === null || game.active_board === bi
            return (
              <div
                key={bi}
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, 1fr)',
                  gap: 4,
                  border: active && !won ? '2px solid var(--accent)' : '1px solid var(--border)',
                  borderRadius: 8,
                  background: won ? 'var(--ground-alt)' : 'var(--ground)',
                  padding: 6,
                  minHeight: 110,
                  boxShadow: won ? 'none' : 'var(--shadow)',
                }}
              >
                {Array.from({ length: 9 }).map((_, ci) => {
                  const cell = bi * 9 + ci
                  const sq = game.squares[cell]
                  const isPlayable = playable(cell)
                  return (
                    <button
                      key={ci}
                      onClick={() => handleClick(cell)}
                      disabled={won || !!sq || !isPlayable}
                      style={{
                        height: '34px',
                        fontSize: 18,
                        fontWeight: 'bold',
                        background: sq ? 'var(--ground-alt)' : 'transparent',
                        color: sq === 'X' ? 'var(--danger)' : sq === 'O' ? 'var(--success)' : 'var(--ink-faint)',
                        border: '1px solid var(--border)',
                        borderRadius: 4,
                        cursor: isPlayable ? 'pointer' : 'default',
                        transition: 'all 150ms ease',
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
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: 4,
            marginTop: 10,
          }}
        >
          {bw.map((w, i) => (
            <div
              key={i}
              style={{
                height: 28,
                borderRadius: 6,
                background: w === 'X' ? 'var(--danger-light)' : w === 'O' ? 'var(--success-light)' : w === 'draw' ? 'var(--ground-alt)' : 'transparent',
                color: w === 'X' ? 'var(--danger)' : w === 'O' ? 'var(--success)' : w === 'draw' ? 'var(--ink-muted)' : 'var(--ink-faint)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 'bold',
                fontSize: 14,
                border: '1px solid var(--border)',
              }}
            >
              {w || ''}
            </div>
          ))}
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

      <div style={{ width: 300, minWidth: 260, borderLeft: '1px solid var(--border)', paddingLeft: 16 }}>
        <h2 style={{ fontSize: 18, marginBottom: 8 }}>Chat</h2>
        <div
          style={{
            height: 300,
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
      </div>
    </div>
  )
}
