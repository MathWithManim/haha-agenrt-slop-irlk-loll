import { useEffect, useState } from 'react'
import GameLobby from './components/GameLobby'
import GameBoard from './components/GameBoard'
import GameReview from './components/GameReview'
import { MoveRecord } from './types'
import { initEngine } from './lib/engine'

export default function App() {
  // Preload engine in background while user is in lobby/playing
  useEffect(() => {
    initEngine().catch(() => {})
  }, [])
  const [view, setView] = useState<'lobby' | 'game' | 'review'>('lobby')
  const [gameId, setGameId] = useState<string | undefined>()
  const [mode, setMode] = useState<'online' | 'local'>('online')
  const [reviewMoves, setReviewMoves] = useState<MoveRecord[]>([])
  const [reviewResult, setReviewResult] = useState('')

  if (view === 'review') {
    return (
      <GameReview
        moves={reviewMoves}
        result={reviewResult}
        onBack={() => setView('game')}
      />
    )
  }

  if (view === 'game') {
    return (
      <GameBoard
        gameId={gameId}
        mode={mode}
        onBack={() => {
          setView('lobby')
          setGameId(undefined)
          setMode('online')
        }}
        onReview={(moves, result) => {
          setReviewMoves([...moves])
          setReviewResult(result)
          setView('review')
        }}
      />
    )
  }
  return (
    <div style={{ width: '100%', minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <GameLobby
        onCreate={(id) => {
          setGameId(id)
          setMode('online')
          setView('game')
        }}
        onLocal={() => {
          setGameId(undefined)
          setMode('local')
          setView('game')
        }}
      />
    </div>
  )
}
