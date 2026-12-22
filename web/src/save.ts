import { zip } from './zip'

type Downloads = { save(request: { filename: string; data: Blob }): Promise<unknown> }
type Host = { use(name: 'downloads'): Promise<Downloads | null> }

/** Set by pages that show the app inside them and save files on its behalf. */
const host = () => (window as { claude?: Host }).claude

const PROBLEMS: Record<string, string> = {
  declined: 'O arquivo não foi salvo.',
  rate_limited: 'Muitos pedidos seguidos. Espere um pouco e tente de novo.',
  too_large: 'O arquivo é grande demais para baixar por esta página.',
}
const BLOCKED = 'Esta página não deixa baixar arquivos.'

/** Returns what went wrong, or an empty text. */
export async function saveFile(content: Blob, name: string): Promise<string> {
  const page = host()
  if (!page) {
    const url = URL.createObjectURL(content)
    const link = document.createElement('a')
    link.href = url
    link.download = name
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
    return ''
  }
  try {
    const downloads = await page.use('downloads')
    if (!downloads) return BLOCKED
    // Such pages do not save these files by themselves.
    const isRefused = /\.(wav|xml)$/.test(name)
    await downloads.save({
      filename: isRefused ? name.replace(/\w+$/, 'zip') : name,
      data: isRefused ? await zip(content, name) : content,
    })
    return ''
  } catch (error) {
    return PROBLEMS[(error as { code?: string }).code ?? ''] ?? BLOCKED
  }
}
