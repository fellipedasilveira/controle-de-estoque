import '@fontsource-variable/figtree'
import './estilo.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { Avisos } from './ui'

createRoot(document.getElementById('root')!).render(<StrictMode><Avisos><App /></Avisos></StrictMode>)
if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js')
