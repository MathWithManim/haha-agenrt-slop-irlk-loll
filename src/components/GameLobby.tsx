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
    <div className="lobby-wrap">
      <div className="lobby-el">
        <h1 className="lobby-title">Super Tic Tac Toe</h1>
      </div>
      <div className="lobby-el">
        <p className="lobby-sub">Play online with anyone. No signup, no referral code.</p>
      </div>
      {error && (
        <div className="lobby-el lobby-error">{error}</div>
      )}
      <div className="lobby-el lobby-btns">
        <button className="button primary lobby-el" onClick={handleCreate} disabled={createLoading}>
          {createLoading ? 'Creating…' : 'Create New Game'}
        </button>
        <button className="button secondary lobby-el" onClick={onLocal}>
          Play Local (Offline)
        </button>
      </div>
      <div className="lobby-el lobby-join">
        <input
          className="input lobby-el"
          value={joinId}
          onChange={(e) => setJoinId(e.target.value)}
          placeholder="Paste Game ID"
        />
        <button className="button secondary lobby-el" onClick={handleJoin} disabled={joinLoading}>
          {joinLoading ? 'Joining…' : 'Join'}
        </button>
      </div>
      <div className="lobby-el lobby-hint">
        Share the Game ID with a friend to play.
      </div>
    </div>
  )
}
