export type Player = 'X' | 'O'
export type Square = Player | null

export interface Game {
  id: string
  created_at: string
  player_x: string | null
  player_o: string | null
  current_turn: Player
  winner: Player | 'draw' | null
  status: 'active' | 'finished'
  squares: Square[]
  board_winners: (Player | 'draw' | null)[]
  active_board: number | null
  move_history: MoveRecord[]
}

export interface MoveRecord {
  cell: number
  player: Player
  ts: string
}

export interface Message {
  id: string
  game_id: string
  author: string
  content: string
  created_at: string
}

export type MoveClassification = 'book' | 'brilliant' | 'best' | 'excellent' | 'good' | 'inaccuracy' | 'mistake' | 'blunder'

export interface MoveAnalysis {
  index: number
  san: string
  player: 'X' | 'O'
  cell: number
  valueBefore: number
  valueAfter: number
  drop: number
  classification: MoveClassification
}

export interface EngineAnalysis {
  analyses: MoveAnalysis[]
  ready: boolean
  error: string | null
}
