# Surface Brief: Super Tic Tac Toe (lobby + game board)

## Scope
Both surfaces: lobby (create/join) and game board (play + live chat). Redesign from the incumbent dark theme to a lighter aesthetic.

## Visitor mode
Operate — the visitor completes a task: start or join a Super Tic Tac Toe match, play moves, and chat in real time.

## Audience, job, action
Two friends playing casually, sharing a Game ID link. Job: start a match instantly with no account. Action: create game or paste Game ID, then play and chat.

## Constraints
- No auth / no signup / no referral code
- Game logic, Supabase real-time moves, chat, and Game ID flow unchanged
- Snappy motion only — no slow or heavy transitions
- Lighter aesthetic than the incumbent dark slate theme

## Direction contract

THESIS: Instant, anonymous play — a shared link is the only onboarding. The surface proves you can start a Super Tic Tac Toe match in one tap with no account.

OWN-WORLD: Light ground (off-white / near-white), dark slate text, one soft accent color, rounded but not playful components, system sans-serif type, snappy micro-interactions. Density is comfortable — generous padding, clear cell boundaries on the board, breathable spacing throughout.

STORY: The visitor understands they can create or join a game immediately. They believe the game will load fast and feel live. They do: create a game or enter a Game ID, then play moves and chat with their opponent.

FIRST VIEWPORT: Lobby — centered card on a light ground. Primary action ("Create New Game") prominent at top. Game ID input field below with "Join" button. One-line description of the product. Game board — 9×9 super tic-tac-toe grid centered, turn indicator above, active board highlighted with a soft border, chat sidebar on the right with message list and input at bottom.

FORM: Code-led build, Operate mode, seed:fd34ede158fceab4, buildPath: code.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.
