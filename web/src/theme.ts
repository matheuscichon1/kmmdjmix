import { defineTheme } from '@astryxdesign/core/theme'
import type { DeckId } from './audio/protocol'

const deskTheme = (name: string, accent: string, onAccent: string) =>
  defineTheme({
    name,
    typography: {
      scale: { base: 14, ratio: 1.2 },
      body: { family: 'Archivo Variable', fallbacks: 'system-ui, sans-serif' },
      heading: { family: 'Archivo Variable', fallbacks: 'system-ui, sans-serif' },
    },
    radius: { base: 2, multiplier: 1 },
    tokens: {
      '--color-background-body': '#0b0b0c',
      '--color-background-surface': '#1a1a1c',
      '--color-background-card': '#1a1a1c',
      '--color-background-popover': '#2a2a2d',
      '--color-background-muted': '#242427',
      '--color-neutral': '#303034',
      '--color-border': '#303034',
      '--color-border-emphasized': '#4a4a50',
      '--color-border-control': '#77777f',
      '--color-track': '#5c5c64',
      '--color-text-primary': '#f2f2f3',
      '--color-text-secondary': '#b4b4ba',
      '--color-icon-primary': '#f2f2f3',
      '--color-icon-secondary': '#b4b4ba',
      '--color-accent': accent,
      '--color-on-accent': onAccent,
      '--color-text-accent': accent,
      '--color-icon-accent': accent,
    },
    components: {
      // Play is green on every DJ desk.
      button: { 'variant:primary': { backgroundColor: '#a8e635', color: '#142000' } },
    },
  })

/** Each side owns a colour, so a glance in a dark room says which deck it is. */
export const deckThemes: Record<DeckId, ReturnType<typeof deskTheme>> = {
  A: deskTheme('deck-a', '#ff7a33', '#1f0b00'),
  B: deskTheme('deck-b', '#4aa8ff', '#00172e'),
}

export const mainTheme = deskTheme('desk', '#f2f2f3', '#0b0b0c')
