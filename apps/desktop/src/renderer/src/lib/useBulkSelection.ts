/**
 * @purpose Track multi-select state for one list's bulk operations.
 * @role    Renderer hook shared by list surfaces that support bulk delete.
 * @deps    React state only.
 * @gotcha  Ids are strings because every list domain stringifies its ids; exiting clears
 *          the set so ids from a previous bulk session never leak into the next one.
 */

import { useCallback, useState } from "react"

export interface BulkSelection {
  /** Whether the list is currently in bulk-manage mode. */
  active: boolean
  selected: ReadonlySet<string>
  count: number
  isSelected: (id: string) => boolean
  toggle: (id: string) => void
  /** Replace the whole selection; `next` false clears it. */
  selectAll: (ids: string[], next: boolean) => void
  enter: () => void
  exit: () => void
}

export function useBulkSelection(): BulkSelection {
  const [active, setActive] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(() => new Set())

  const enter = useCallback(() => {
    setSelected(new Set())
    setActive(true)
  }, [])

  const exit = useCallback(() => {
    setSelected(new Set())
    setActive(false)
  }, [])

  const toggle = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const selectAll = useCallback((ids: string[], next: boolean) => {
    setSelected(next ? new Set(ids) : new Set())
  }, [])

  const isSelected = useCallback((id: string) => selected.has(id), [selected])

  return {
    active,
    selected,
    count: selected.size,
    isSelected,
    toggle,
    selectAll,
    enter,
    exit,
  }
}
