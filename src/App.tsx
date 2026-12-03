import { useState } from 'react'
import GameLobby from './components/GameLobby'
import GameBoard from './components/GameBoard'

export default function App() {
  const [view, setView] = useState<'lobby' | 'game'>('lobby')
  const [gameId, setGameId] = useState<string | undefined>()
  const [mode, setMode] = useState<'online' | 'local'>('online')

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
