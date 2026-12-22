/** Part of the original, in its seconds. A version is several of them in a row. */
export type Piece = { from: number; to: number }

const SHORTEST = 1e-4

export const lengthOf = (pieces: Piece[]) => pieces.reduce((sum, { from, to }) => sum + to - from, 0)

/** What sounds between two moments of the version. */
function between(pieces: Piece[], from: number, to: number): Piece[] {
  let start = 0
  return pieces.flatMap((piece) => {
    const at = start
    start += piece.to - piece.from
    const inside = {
      from: piece.from + Math.max(0, from - at),
      to: Math.min(piece.to, piece.from + to - at),
    }
    return inside.to - inside.from > SHORTEST ? [inside] : []
  })
}

/** Joins pieces that follow each other in the original too. */
function join(pieces: Piece[]) {
  const joined: Piece[] = []
  for (const piece of pieces) {
    const last = joined.at(-1)
    if (last && Math.abs(last.to - piece.from) < SHORTEST) joined[joined.length - 1] = { from: last.from, to: piece.to }
    else joined.push(piece)
  }
  return joined
}

export const keep = (pieces: Piece[], from: number, to: number) => join(between(pieces, from, to))
export const cut = (pieces: Piece[], from: number, to: number) =>
  join([...between(pieces, 0, from), ...between(pieces, to, Infinity)])
export const repeat = (pieces: Piece[], from: number, to: number) =>
  join([...between(pieces, 0, to), ...between(pieces, from, Infinity)])

/** Moments of the version where the original jumps. */
export function jumps(pieces: Piece[]) {
  let at = 0
  return pieces.slice(0, -1).map(({ from, to }) => (at += to - from))
}

/** Where a moment of the original first sounds in the version, or null when it was cut. */
export function placeOf(pieces: Piece[], seconds: number) {
  let at = 0
  for (const { from, to } of pieces) {
    if (seconds >= from - SHORTEST && seconds < to) return at + Math.max(0, seconds - from)
    at += to - from
  }
  return null
}
