import { useEffect, useState, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { Game, Player, Square, Message } from '../types'

export default function GameBoard({ gameId, onBack }: { gameId: string; onBack: () => void }) {
  const [game, setGame] = useState<Game | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [loading, setLoading] = useState(true)
  const [myPlayer, setMyPlayer] = useState<Player | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [chatInput, setChatInput] = useState('')

  const clientId = localStorage.getItem('ttt_client') || crypto.randomUUID()
  localStorage.setItem('ttt_client', clientId)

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

    // Assign the viewer to a slot if one is open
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

  // Realtime: game state (moves, turns, winner)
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

  // Realtime: chat messages
  useEffect(() => {
    const loadMessages = async () => {
      const { data } = await supabase
        .from('messages')
        .select('*')
        .eq('game_id', gameId)
        .order('created_at', { ascending: true })
      if (data) setMessages(data as Message[])
    }
    loadMessages()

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

  const winnerLines = [
    [0, 1, 2],
    [3, 4, 5],
    [6, 7, 8],
    [0, 3, 6],
    [1, 4, 7],
    [2, 5, 8],
    [0, 4, 8],
    [2, 4, 6],
  ]

  const computeWinner = (squares: Square[]): Player | 'draw' | null => {
    for (const [a, b, c] of winnerLines) {
      if (squares[a] && squares[a] === squares[b] && squares[a] === squares[c]) return squares[a]
    }
    if (squares.every(Boolean)) return 'draw'
    return null
  }

  const handleClick = async (index: number) => {
    if (!game || game.status !== 'active' || game.winner) return
    if (game.current_turn !== myPlayer) return
    if (game.squares[index]) return

    const nextSquares = [...game.squares]
    nextSquares[index] = myPlayer
    const winner = computeWinner(nextSquares)

    const update: any = {
      squares: nextSquares,
      current_turn: myPlayer === 'X' ? 'O' : 'X',
    }
    if (winner) {
      update.winner = winner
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

  if (loading) return <div>Loading game...</div>
  if (error) return <div>{error}</div>
  if (!game) return <div>No game</div>

  const myTurn = game.current_turn === myPlayer && game.status === 'active' && !game.winner

  return (
    <div style={{ padding: 20, maxWidth: 900, margin: '0 auto', display: 'flex', gap: 20, flexWrap: 'wrap' }}>
      <div style={{ flex: 1, minWidth: 280 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <h1>Tic Tac Toe</h1>
          <button onClick={onBack} style={{ padding: '6px 12px', fontSize: '14px', cursor: 'pointer' }}>
            Back to Lobby
          </button>
        </div>
        <p>
          Game ID: <code style={{ background: '#1e293b', padding: '2px 6px', borderRadius: '4px' }}>{game.id}</code>
        </p>
        <p>You are: <strong>{myPlayer || 'spectator'}</strong></p>
        {game.status === 'finished' ? (
          <p style={{ fontSize: '18px', fontWeight: 'bold' }}>
            Game over: {game.winner === 'draw' ? 'Draw 🤝' : `Winner: ${game.winner} 🎉`}
          </p>
        ) : (
          <p>Turn: <strong>{game.current_turn}</strong> {myTurn ? '(your turn)' : ''}</p>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 90px)', gap: 8, margin: '16px 0' }}>
          {game.squares.map((sq, i) => (
            <button
              key={i}
              onClick={() => handleClick(i)}
              disabled={!!sq || !myTurn}
              style={{
                height: '90px',
                fontSize: '36px',
                background: myTurn && !sq ? '#3b82f6' : '#1e293b',
                color: sq === 'X' ? '#ef4444' : sq === 'O' ? '#10b981' : '#cbd5e1',
                border: '2px solid #334155',
                borderRadius: '8px',
                cursor: myTurn && !sq ? 'pointer' : 'default',
              }}
            >
              {sq}
            </button>
          ))}
        </div>
        {error && <div style={{ color: '#ef4444', marginBottom: 12 }}>{error}</div>}
      </div>

      <div style={{ width: 300, minWidth: 260, borderLeft: '1px solid #334155', paddingLeft: 16 }}>
        <h2 style={{ fontSize: '18px', marginBottom: 8 }}>Chat</h2>
        <div
          style={{
            height: 300,
            overflowY: 'auto',
            border: '1px solid #334155',
            borderRadius: 8,
            padding: 10,
            marginBottom: 10,
            display: 'flex',
            flexDirection: 'column-reverse',
          }}
        >
          {messages.slice().reverse().map((m) => (
            <div key={m.id} style={{ marginBottom: 8, paddingBottom: 6, borderBottom: '1px solid #1e293b' }}>
              <div style={{ fontSize: '12px', opacity: 0.6, marginBottom: 2 }}>
                {m.author.slice(0, 8)}...
              </div>
              <div>{m.content}</div>
            </div>
          ))}
        </div>
        <form onSubmit={sendMessage} style={{ display: 'flex', gap: 6 }}>
          <input
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
            placeholder="Type a message..."
            style={{
              flex: 1,
              padding: '8px 10px',
              fontSize: '14px',
              background: '#0f172a',
              border: '1px solid #334155',
              borderRadius: 6,
              color: '#fff',
            }}
          />
          <button
            type="submit"
            style={{ padding: '8px 14px', fontSize: '14px', background: '#3b82f6', border: 'none', borderRadius: 6, cursor: 'pointer' }}
          >
            Send
          </button>
        </form>
      </div>
    </div>
  )
}
