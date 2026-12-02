import { useState } from 'react'
import { supabase } from '../lib/supabase'

export default function GameLobby({ onCreate }: { onCreate: (id: string) => void }) {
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
    <div style={{ padding: 24, maxWidth: 420, margin: '0 auto', textAlign: 'center' }}>
      <h1>Super Tic Tac Toe</h1>
      <p style={{ opacity: 0.8 }}>Play online with anyone. No signup, no referral code.</p>
      {error && <div style={{ color: '#ef4444', margin: '12px 0' }}>{error}</div>}
      <button
        onClick={handleCreate}
        disabled={createLoading}
        style={{ padding: '10px 20px', fontSize: '16px', marginBottom: '16px', cursor: 'pointer' }}
      >
        {createLoading ? 'Creating...' : 'Create New Game'}
      </button>
      <div style={{ display: 'flex', gap: 8, marginBottom: '16px' }}>
        <input
          value={joinId}
          onChange={(e) => setJoinId(e.target.value)}
          placeholder="Paste Game ID"
          style={{ flex: 1, padding: '8px 12px', fontSize: '16px' }}
        />
        <button
          onClick={handleJoin}
          disabled={joinLoading}
          style={{ padding: '8px 16px', fontSize: '16px', cursor: 'pointer' }}
        >
          {joinLoading ? 'Joining...' : 'Join'}
        </button>
      </div>
      <p style={{ fontSize: '14px', opacity: 0.6 }}>Share the Game ID with a friend to play.</p>
    </div>
  )
}
