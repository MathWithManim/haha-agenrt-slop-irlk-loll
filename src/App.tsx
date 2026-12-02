import { useState } from 'react'
import GameLobby from './components/GameLobby'
import GameBoard from './components/GameBoard'

export default function App() {
  const [view, setView] = useState<'lobby' | 'game'>('lobby')
  const [gameId, setGameId] = useState('')

  if (view === 'game') {
    return (
      <GameBoard gameId={gameId} onBack={() => {
        setView('lobby')
        setGameId('')
      }} />
    )
  }
  return <GameLobby onCreate={(id) => { setGameId(id); setView('game') }} />
}
