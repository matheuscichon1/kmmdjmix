import { useLayoutEffect, useRef, useState } from 'react'
import type { DragEvent, ReactNode } from 'react'
import { dragTracks, hasTracks } from './drag'

export type Column<Row> = {
  key: string
  header: ReactNode
  /** A CSS width. Columns without one share the rest. */
  width?: string
  sortable?: boolean
  render: (row: Row) => ReactNode
}
export type Sort = { key: string; descending: boolean }

/** Matches the height in the style sheet. */
const ROW_HEIGHT = 36
/** Rows drawn beyond each edge, so fast scrolling shows no gaps. */
const SPARE = 6

type Props<Row> = {
  rows: Row[]
  columns: Column<Row>[]
  sort: Sort | undefined
  onSort: (sort: Sort | undefined) => void
  empty: ReactNode
  /** The row a controller is on. */
  marked?: string
  /** What goes along when a row is dragged. */
  onDrag: (row: Row) => string[]
  /** Given while the order can change. Gets the row to put things before, or null for the end. */
  onDrop?: (event: DragEvent, before: string | null) => void
}

/** Draws only the rows in view, because a DJ's library has thousands. */
export function TrackTable<Row extends { id: string }>({ rows, columns, sort, onSort, empty, marked, onDrag, onDrop }: Props<Row>) {
  const box = useRef<HTMLDivElement>(null)
  const [scrolled, setScrolled] = useState(0)
  const [height, setHeight] = useState(400)
  /** Where dragged rows would go: above this place in the list. */
  const [target, setTarget] = useState<number>()

  useLayoutEffect(() => {
    const element = box.current!
    const observer = new ResizeObserver(() => setHeight(element.clientHeight))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const markedAt = marked === undefined ? -1 : rows.findIndex(({ id }) => id === marked)
  useLayoutEffect(() => {
    if (markedAt < 0) return
    const element = box.current!
    // The header, as tall as a row, covers the first one.
    const top = markedAt * ROW_HEIGHT
    const lowest = top + 2 * ROW_HEIGHT - element.clientHeight
    if (element.scrollTop > top) element.scrollTop = top
    else if (element.scrollTop < lowest) element.scrollTop = lowest
  }, [markedAt])

  const first = Math.max(0, Math.min(Math.floor(scrolled / ROW_HEIGHT), rows.length) - SPARE)
  const last = Math.min(rows.length, first + Math.ceil(height / ROW_HEIGHT) + 2 * SPARE)
  const gap = (count: number) =>
    count > 0 && (
      <tr aria-hidden="true" style={{ height: count * ROW_HEIGHT }}>
        <td colSpan={columns.length} />
      </tr>
    )

  function clickHeader(key: string) {
    if (sort?.key !== key) onSort({ key, descending: false })
    else onSort(sort.descending ? undefined : { key, descending: true })
  }

  return (
    <div
      ref={box}
      className="rows"
      onDragLeave={() => setTarget(undefined)}
      onDrop={(event) => {
        setTarget(undefined)
        if (target === undefined || !onDrop || !hasTracks(event)) return
        event.preventDefault()
        onDrop(event, rows[target]?.id ?? null)
      }}
      onScroll={(event) => {
        // One update per row crossed is enough.
        const top = event.currentTarget.scrollTop
        setScrolled(top - (top % ROW_HEIGHT))
      }}
    >
      <table aria-rowcount={rows.length + 1}>
        <thead>
          <tr>
            {columns.map(({ key, header, width, sortable }) => {
              const sorted = sort?.key === key ? sort : undefined
              return (
                <th
                  key={key}
                  scope="col"
                  style={{ width }}
                  aria-sort={sorted ? (sorted.descending ? 'descending' : 'ascending') : undefined}
                >
                  {sortable ? (
                    <button type="button" onClick={() => clickHeader(key)}>
                      {header}
                      <span aria-hidden="true">{sorted && (sorted.descending ? ' ▼' : ' ▲')}</span>
                    </button>
                  ) : (
                    header
                  )}
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {gap(first)}
          {rows.slice(first, last).map((row, i) => (
            <tr
              key={row.id}
              aria-rowindex={first + i + 2}
              aria-current={row.id === marked || undefined}
              className={
                target === first + i ? 'drop-above' : target === rows.length && first + i === rows.length - 1 ? 'drop-below' : undefined
              }
              draggable
              onDragStart={(event) => dragTracks(event, onDrag(row))}
              onDragOver={(event) => {
                if (!onDrop || !hasTracks(event)) return
                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
                const { top, height } = event.currentTarget.getBoundingClientRect()
                setTarget(first + i + (event.clientY > top + height / 2 ? 1 : 0))
              }}
            >
              {columns.map(({ key, render }) => (
                <td key={key}>{render(row)}</td>
              ))}
            </tr>
          ))}
          {gap(rows.length - last)}
        </tbody>
      </table>
      {rows.length === 0 && empty}
    </div>
  )
}
