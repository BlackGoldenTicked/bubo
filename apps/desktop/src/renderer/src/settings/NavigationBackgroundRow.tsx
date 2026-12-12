/**
 * @purpose Choose, frame, animate and remove a custom background in Settings → Appearance.
 * @role    Inline editor with a live preview in the actual window header.
 * @deps    Jotai navigation background atoms and shared settings controls.
 * @gotcha  Leaving settings discards the draft, including any in-flight image decode.
 */

import { useEffect, useRef, useState, type CSSProperties } from "react"
import { useAtom } from "jotai"
import { AppIcon, Button } from "@bubo/ui"
import {
  BACKGROUND_TYPES,
  PAN_SPEED,
  backgroundDraftAtom,
  navigationBackgroundAtom,
  prepareBackground,
  type NavigationBackground,
} from "../lib/navigationBackground"
import { reportActionError } from "../lib/reportError"
import { Row, Toggle } from "./components"

export function NavigationBackgroundRow() {
  const [saved, save] = useAtom(navigationBackgroundAtom)
  const [draft, preview] = useAtom(backgroundDraftAtom)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => () => preview(null), [preview])

  async function choose(file: File) {
    setBusy(true)
    try {
      const next = await prepareBackground(file)
      if (input.current) preview(next)
    } catch (error) {
      if (input.current) reportActionError(error, "无法使用这张图片")
    } finally {
      setBusy(false)
    }
  }

  function apply(next: NavigationBackground | null) {
    try {
      save(next)
    } catch (error) {
      reportActionError(error)
    }
  }

  return (
    <>
      <Row
        label="顶部背景"
        sub={
          draft
            ? "在窗口顶部实时预览，应用后仅保存在本机"
            : saved
              ? saved.scrolling
                ? `往返滚动中 · 每秒 ${saved.speed} 像素`
                : "已应用于标题栏和导航栏，仅保存在本机"
              : "建议使用横向图片，支持 JPG、PNG 和 WebP"
        }
      >
        <input
          hidden
          type="file"
          ref={input}
          accept={BACKGROUND_TYPES.join(",")}
          aria-label="选择顶部背景图片"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0]
            event.currentTarget.value = ""
            if (file) void choose(file)
          }}
        />
        <div className="flex items-center gap-2">
          {saved && !draft && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => preview(saved)}>
              <img
                src={saved.src}
                alt=""
                className="h-5 w-10 rounded-[var(--radius-sm)] object-cover"
                style={{ objectPosition: `${saved.position}% ${saved.position}%` }}
              />
              调整
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            <AppIcon name="import" size={14} />
            {busy ? "处理中…" : draft || saved ? "更换图片" : "选择图片"}
          </Button>
        </div>
      </Row>
      {draft && (
        <div className="pb-4">
          <div className="mb-3 grid grid-cols-2 gap-x-5 rounded-[var(--radius-md)] bg-[var(--surface-2)] px-3 py-3">
            <div className="col-span-2 mb-3 flex items-center justify-between border-b border-[var(--hair)] pb-3">
              <div className="flex items-baseline gap-2">
                <span className="text-[12.5px] font-medium text-[var(--ink)]">往返滚动</span>
                <span className="text-[11.5px] text-[var(--ink-3)]">
                  从图顶匀速滚到图底，再原路返回
                </span>
              </div>
              <Toggle
                ariaLabel="往返滚动"
                on={draft.scrolling}
                onChange={(scrolling) => preview({ ...draft, scrolling })}
              />
            </div>
            {draft.scrolling ? (
              <Adjustment
                label="滚动速度"
                min={PAN_SPEED.min}
                max={PAN_SPEED.max}
                unit=" 像素/秒"
                value={draft.speed}
                onChange={(speed) => preview({ ...draft, speed })}
              />
            ) : (
              <Adjustment
                label="画面位置"
                value={draft.position}
                onChange={(position) => preview({ ...draft, position })}
              />
            )}
            <Adjustment
              label="背景浓度"
              min={10}
              value={draft.strength}
              onChange={(strength) => preview({ ...draft, strength })}
            />
          </div>
          <div className="flex items-center gap-2">
            {saved && (
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => apply(null)}>
                恢复默认
              </Button>
            )}
            <Button
              className="ml-auto"
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => preview(null)}
            >
              取消
            </Button>
            <Button size="sm" variant="accent" disabled={busy} onClick={() => apply(draft)}>
              应用
            </Button>
          </div>
        </div>
      )}
    </>
  )
}

function Adjustment({
  label,
  min = 0,
  max = 100,
  unit = "%",
  value,
  onChange,
}: {
  label: string
  min?: number
  max?: number
  unit?: string
  value: number
  onChange: (value: number) => void
}) {
  return (
    <label className="flex flex-col gap-1.5 text-[12px] text-[var(--ink-2)]">
      <span className="flex justify-between">
        {label}
        <span aria-hidden="true" className="font-mono tabular-nums text-[var(--ink-3)]">
          {value}
          {unit}
        </span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        aria-valuetext={`${value}${unit}`}
        className="background-adjustment h-4 w-full cursor-pointer accent-[var(--accent)]"
        style={{ "--progress": `${((value - min) / (max - min)) * 100}%` } as CSSProperties}
        onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
      />
    </label>
  )
}
