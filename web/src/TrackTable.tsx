import { useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

export type Column<Row> = {
  key: string
  header: string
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
}

/** Draws only the rows in view, because a DJ's library has thousands. */
export function TrackTable<Row extends { id: string }>({ rows, columns, sort, onSort, empty }: Props<Row>) {
  const box = useRef<HTMLDivElement>(null)
  const [scrolled, setScrolled] = useState(0)
  const [height, setHeight] = useState(400)

  useLayoutEffect(() => {
    const element = box.current!
    const observer = new ResizeObserver(() => setHeight(element.clientHeight))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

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
            <tr key={row.id} aria-rowindex={first + i + 2}>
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
