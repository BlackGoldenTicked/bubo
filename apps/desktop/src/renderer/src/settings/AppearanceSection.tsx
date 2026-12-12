/**
 * @purpose Configure appearance: theme, typography, navigation background and app icon.
 * @role    Settings surface for renderer-wide look-and-feel preferences.
 * @deps    Font atom, the native app-icon gallery commands, and the settings row primitives.
 * @gotcha  The icon gallery and the applied icon live in the native process, so this section
 *          reads them back after every swap instead of trusting local state. Font choice is
 *          DOM-only (`data-font` on `<html>`) and never touches the native window.
 */

import { useEffect, useId, useState, type ReactNode } from "react"
import { useAtom } from "jotai"
import { AppIcon, Modal, ModalBody, ModalHeader, ModalHeading } from "@bubo/ui"
import { Row, SegTabs, SettingsGroup } from "./components"
import { NavigationBackgroundRow } from "./NavigationBackgroundRow"
import {
  fontFamilyAtom,
  saveAnimationAtom,
  themePreferenceAtom,
  themeStyleAtom,
} from "@/lib/state/uiAtoms"
import type { FontFamily, SaveAnimation, ThemePreference, ThemeStyle } from "@/lib/state/uiAtoms"
import { reportActionError } from "@/lib/reportError"

type Gallery = Awaited<ReturnType<Window["bubo"]["appIcons"]>>

const STYLE_LABELS: Record<ThemeStyle, string> = {
  bubo: "bubo",
  lumno: "Lumno",
}

/** Reverse map for SegTabs, whose option keys are the display labels. */
const STYLE_VALUES: Record<string, ThemeStyle> = {
  bubo: "bubo",
  Lumno: "lumno",
}

const THEME_LABELS: Record<ThemePreference, string> = {
  light: "浅色",
  dark: "深色",
  system: "跟随系统",
}

/** Reverse map for SegTabs, whose option keys are the display labels. */
const THEME_VALUES: Record<string, ThemePreference> = {
  浅色: "light",
  深色: "dark",
  跟随系统: "system",
}

const FONT_LABELS: Record<FontFamily, string> = {
  default: "默认",
  plex: "IBM Plex",
  mono: "等宽",
}

/** Reverse map for SegTabs, whose option keys are the display labels. */
const FONT_VALUES: Record<string, FontFamily> = {
  默认: "default",
  "IBM Plex": "plex",
  等宽: "mono",
}

const SAVE_ANIMATION_LABELS: Record<SaveAnimation, string> = {
  owl: "ASCII 雪鸮",
  "pixel-sand": "像素流沙",
  none: "关闭",
}

const SAVE_ANIMATION_VALUES: Record<string, SaveAnimation> = {
  "ASCII 雪鸮": "owl",
  像素流沙: "pixel-sand",
  关闭: "none",
}

/** Tiles shown per modal row; six keeps a 520px dialog on a three-row grid. */
const GRID_COLUMNS = 6

export function AppearanceSection() {
  const [font, setFont] = useAtom(fontFamilyAtom)
  const [theme, setTheme] = useAtom(themePreferenceAtom)
  const [style, setStyle] = useAtom(themeStyleAtom)
  const [saveAnimation, setSaveAnimation] = useAtom(saveAnimationAtom)
  const [gallery, setGallery] = useState<Gallery | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const titleId = useId()
  const isMac = window.bubo.platform.isMac

  useEffect(() => {
    if (!isMac) return
    let active = true
    void window.bubo
      .appIcons()
      .then((next) => {
        if (active) setGallery(next)
      })
      .catch(reportActionError)
    return () => {
      active = false
    }
  }, [isMac])

  const currentThumb = gallery?.icons.find((icon) => icon.id === gallery.current)?.thumb
  const currentLabel = gallery?.current ?? "默认"

  async function choose(id: string | null) {
    if (busy) return
    setBusy(true)
    try {
      await window.bubo.setAppIcon(id)
      setGallery((previous) => (previous ? { ...previous, current: id } : previous))
      setPickerOpen(false)
    } catch (error) {
      reportActionError(error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingsGroup title="外观" icon="edit">
      <Row first label="界面风格" sub="两套独立的配色与组件形态">
        <SegTabs
          opts={["bubo", "Lumno"]}
          val={STYLE_LABELS[style]}
          onChange={(value) => setStyle(STYLE_VALUES[value] ?? "bubo")}
        />
      </Row>
      <Row label="主题" sub="界面明暗配色">
        <SegTabs
          opts={["浅色", "深色", "跟随系统"]}
          val={THEME_LABELS[theme]}
          onChange={(value) => setTheme(THEME_VALUES[value] ?? "system")}
        />
      </Row>
      <NavigationBackgroundRow />
      <Row label="字体" sub="数字与金额始终使用等宽字形">
        <SegTabs
          opts={["默认", "IBM Plex", "等宽"]}
          val={FONT_LABELS[font]}
          onChange={(value) => setFont(FONT_VALUES[value] ?? "default")}
        />
      </Row>
      <Row label="保存动效" sub="保存表单或批量流水时的关闭动画，配色同步图表主题">
        <SegTabs
          opts={["ASCII 雪鸮", "像素流沙", "关闭"]}
          val={SAVE_ANIMATION_LABELS[saveAnimation]}
          onChange={(value) => setSaveAnimation(SAVE_ANIMATION_VALUES[value] ?? "owl")}
        />
      </Row>
      <Row
        label="应用图标"
        sub={isMac ? "切换 Dock 图标，重启后保持" : "仅 macOS 支持切换 Dock 图标"}
      >
        <button
          type="button"
          disabled={!isMac || gallery == null}
          onClick={() => setPickerOpen(true)}
          className="flex items-center gap-2.5 rounded-[8px] border border-[var(--hair)] px-2.5 py-1.5 text-[12.5px] text-[var(--ink-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:cursor-default disabled:opacity-60"
        >
          {currentThumb ? (
            <img src={currentThumb} alt="" className="size-6 rounded-[5px]" />
          ) : (
            <span className="grid size-6 place-items-center rounded-[5px] bg-[var(--surface-3)] text-[10px] text-[var(--ink-4)]">
              bubo
            </span>
          )}
          <span className="max-w-[110px] truncate">{currentLabel}</span>
          <AppIcon name="chevronRight" size={13} />
        </button>
      </Row>

      <Modal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        dismissable={!busy}
        labelledBy={titleId}
        className="max-w-[520px]"
      >
        <ModalHeader>
          <ModalHeading id={titleId}>应用图标</ModalHeading>
        </ModalHeader>
        <ModalBody>
          <div className="mb-3 text-[12px] leading-[1.6] text-[var(--ink-3)]">
            选中后立即更换 Dock 图标，重启应用后保持。共 {gallery?.icons.length ?? 0} 个可选。
          </div>
          <div
            className="grid gap-2"
            style={{ gridTemplateColumns: `repeat(${GRID_COLUMNS}, minmax(0, 1fr))` }}
          >
            <IconTile
              selected={gallery?.current == null}
              disabled={busy}
              label="默认"
              onClick={() => void choose(null)}
            >
              <span className="grid size-full place-items-center rounded-[10px] bg-[var(--surface-3)] font-display text-[10px] text-[var(--ink-4)]">
                bubo
              </span>
            </IconTile>
            {gallery?.icons.map((icon) => (
              <IconTile
                key={icon.id}
                selected={gallery.current === icon.id}
                disabled={busy}
                label={icon.id}
                onClick={() => void choose(icon.id)}
              >
                <img
                  src={icon.thumb}
                  alt=""
                  className="size-full rounded-[10px] object-cover"
                  draggable={false}
                />
              </IconTile>
            ))}
          </div>
        </ModalBody>
      </Modal>
    </SettingsGroup>
  )
}

function IconTile({
  selected,
  disabled,
  label,
  onClick,
  children,
}: {
  selected: boolean
  disabled: boolean
  label: string
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      className={`aspect-square rounded-[12px] p-[3px] transition-colors ${
        selected
          ? "bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]"
          : "hover:bg-[var(--row-hover)]"
      } disabled:cursor-default`}
    >
      {children}
    </button>
  )
}
