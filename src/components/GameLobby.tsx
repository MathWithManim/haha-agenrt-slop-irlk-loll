import { useState } from 'react'
import { supabase } from '../lib/supabase'

export default function GameLobby({ onCreate, onLocal }: { onCreate: (id: string) => void; onLocal: () => void }) {
  const [createLoading, setCreateLoading] = useState(false)
  const [joinId, setJoinId] = useState('')
  const [joinLoading, setJoinLoading] = useState(false)
  const [error, setError] = useState('')

  const clientId = localStorage.getItem('ttt_client') || crypto.randomUUID()
  localStorage.setItem('ttt_client', clientId)

  const handleCreate = async () => {
    setCreateLoading(true)
    setError('')
    const { data, error: err } = await supabase
      .from('games')
      .insert({
        player_x: clientId,
        squares: Array(81).fill(null),
        board_winners: Array(9).fill(null),
        active_board: null,
        move_history: [],
      })
      .select('id')
      .single()
    if (err || !data) {
      setError(err?.message || 'Failed to create game')
      setCreateLoading(false)
      return
    }
    onCreate(data.id)
  }

  const handleJoin = async () => {
    setJoinLoading(true)
    setError('')
    const { data, error: err } = await supabase
      .from('games')
      .select('*')
      .eq('id', joinId)
      .single()
    if (err || !data) {
      setError('Game not found')
      setJoinLoading(false)
      return
    }
    const g = data as any
    if (g.status !== 'active' || g.winner) {
      setError('Game is already finished')
      setJoinLoading(false)
      return
    }
    if (!g.player_o) {
      await supabase.from('games').update({ player_o: clientId }).eq('id', joinId)
    } else if (g.player_x !== clientId && g.player_o !== clientId) {
      setError('Game already has two players')
      setJoinLoading(false)
      return
    }
    onCreate(joinId)
  }

  return (
    <div className="stack" style={{ maxWidth: 420, width: '100%', textAlign: 'center' }}>
      <h1>Super Tic Tac Toe</h1>
      <p style={{ fontSize: 16, color: 'var(--ink-muted)' }}>
        Play online with anyone. No signup, no referral code.
      </p>
      {error && (
        <div
          style={{
            color: 'var(--danger)',
            margin: '12px 0',
            fontSize: 14,
            background: 'var(--danger-light)',
            padding: '10px 14px',
            borderRadius: 8,
            border: '1px solid #f5dcd9',
          }}
        >
          {error}
        </div>
      )}
      <button className="button primary" onClick={handleCreate} disabled={createLoading}>
        {createLoading ? 'Creating…' : 'Create New Game'}
      </button>
      <button className="button secondary" onClick={onLocal}>
        Play Local (Offline)
      </button>
      <div className="row" style={{ marginTop: 16 }}>
        <input
          className="input"
          value={joinId}
          onChange={(e) => setJoinId(e.target.value)}
          placeholder="Paste Game ID"
        />
        <button className="button secondary" onClick={handleJoin} disabled={joinLoading}>
          {joinLoading ? 'Joining…' : 'Join'}
        </button>
      </div>
      <p style={{ fontSize: 14, color: 'var(--ink-faint)' }}>
        Share the Game ID with a friend to play.
      </p>
    </div>
  )
}
