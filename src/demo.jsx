// The quests alone, for a one-file demo page (node scripts/demo.mjs → demo/index.html): no sheets, no server.
import React from 'react'
import { createRoot } from 'react-dom/client'
import { QuestView } from './ui/quest.jsx'
import { throwDefault } from './ui/dice.jsx'

createRoot(document.getElementById('root')).render(<QuestView chars={[]} throwOn={throwDefault()} onBack={null} />)
