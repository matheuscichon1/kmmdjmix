import { InternationalizationProvider } from '@astryxdesign/core/i18n'
import ptBR from '@astryxdesign/core/locales/pt-BR.generated.js'
import { Theme } from '@astryxdesign/core/theme'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { mainTheme } from './theme'
import '@astryxdesign/core/reset.css'
import '@astryxdesign/core/astryx.css'
import '@fontsource-variable/archivo/wdth.css'
import './styles.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <InternationalizationProvider locale="pt-BR" messages={{ 'pt-BR': ptBR }}>
      <Theme theme={mainTheme} mode="dark">
        <App />
      </Theme>
    </InternationalizationProvider>
  </StrictMode>,
)
