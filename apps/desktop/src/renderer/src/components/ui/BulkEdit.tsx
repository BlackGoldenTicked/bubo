/**
 * @purpose Render the shared bulk-manage toolbar and row action primitives.
 * @role    Local desktop UI atom shared across list pages that support row delete.
 * @deps    React, the HeroUI Button, @bubo/ui Checkbox and AppIcon, and CSS tokens.
 * @gotcha  Row content must sit inside a `group` ancestor: the row delete action stays
 *          invisible until hover or keyboard focus, so it never competes with the row's
 *          own click target. Row actions stop propagation so the row handler does not
 *          also fire.
 */

import type { CSSProperties } from "react"
import { Button } from "@heroui/react"
import { AppIcon, Checkbox } from "@bubo/ui"

/** Compact entry point placed beside a list's primary action. */
export function BulkManageButton({
  onPress,
  className = "",
}: {
  onPress: () => void
  className?: string
}) {
  return (
    <Button size="sm" variant="outline" className={className} onPress={onPress}>
      批量管理
    </Button>
  )
}

interface BulkActionBarProps {
  count: number
  total: number
  allSelected: boolean
  onSelectAll: (next: boolean) => void
  onDelete: () => void
  onExit: () => void
  /** Destructive verb for this domain: 删除 / 取消订阅 / 归档. */
  deleteLabel?: string
  noun?: string
  style?: CSSProperties
}

/** Selection summary plus the destructive action, shown while bulk mode is active. */
export function BulkActionBar({
  count,
  total,
  allSelected,
  onSelectAll,
  onDelete,
  onExit,
  deleteLabel = "删除",
  noun = "项",
  style,
}: BulkActionBarProps) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        flexWrap: "wrap",
        padding: "6px 0",
        ...style,
      }}
    >
      <Checkbox isSelected={allSelected} onChange={onSelectAll} className="text-[11.5px]">
        全选
      </Checkbox>
      <span style={{ fontSize: 11.5, color: "var(--ink-3)" }}>
        已选 {count} / {total} {noun}
      </span>
      <div style={{ flex: 1 }} />
      <Button
        size="sm"
        variant="danger-soft"
        isDisabled={count === 0}
        onPress={onDelete}
        className="h-[28px] px-2.5 text-[11px]"
      >
        {count > 0 ? `${deleteLabel} ${count} 项` : deleteLabel}
      </Button>
      <Button size="sm" variant="outline" onPress={onExit} className="h-[28px] px-2.5 text-[11px]">
        完成
      </Button>
    </div>
  )
}

/** Checkbox for a selectable list row; keeps the row's own click from firing. */
export function RowSelectCheckbox({
  checked,
  onChange,
  label,
  style,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
  style?: CSSProperties
}) {
  return (
    <span
      onClick={(event) => event.stopPropagation()}
      style={{ display: "inline-flex", alignItems: "center", flexShrink: 0, ...style }}
    >
      <Checkbox isSelected={checked} onChange={onChange} aria-label={label} />
    </span>
  )
}

/** Destructive row action: invisible until the row is hovered or focused. */
export function RowDeleteButton({
  label,
  onPress,
  className = "",
  style,
}: {
  label: string
  onPress: () => void
  className?: string
  style?: CSSProperties
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={(event) => {
        event.stopPropagation()
        onPress()
      }}
      className={`inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-[5px] border-0 bg-transparent p-0 text-[var(--ink-4)] opacity-0 transition-opacity hover:bg-[var(--surface-2)] hover:text-[var(--red)] focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 ${className}`}
      style={style}
    >
      <AppIcon name="remove" size={13} />
    </button>
  )
}
