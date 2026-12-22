# Sherry Browser — DESIGN.md

**Monochrome Dark & White Liquid Glass Design System**  
Base tokens adapted from [`TheTechclip/UIKit`](https://github.com/TheTechclip/UIKit) (`@musecat/uikit` v0.3.3, MIT) and aligned to the floating-pill browser reference layout.

---

## 1. Design Principles

1. **Simple Dark & White (Monochrome First)**
   - No loud neon gradients or competing accent hues in the default chrome.
   - Hierarchy comes from translucency, elevation, hairline borders, and typography contrast.
2. **Floating Pill Chrome (Liquid Glass)**
   - Controls live in grouped rounded capsules (`border-radius: 9999px`) floating over a calm canvas with `backdrop-filter: blur(26px) saturate(140%)`.
3. **Calm, Breathable Surfaces**
   - Generous whitespace, minimal labels, tabular numbers, subtle hover/active feedback, and strict `prefers-reduced-motion` support.
4. **Dual Tab Layout Parity**
   - Both **Horizontal Top Pill Tabs** and **Vertical Sidebar Tabs** share identical visual language, spacing rhythm, and active indicators.
5. **Focus Modality Discipline**
   - Pointer clicks suppress focus outlines (`[data-focus-modality="pointer"]`); keyboard navigation (`Tab` / arrows) displays crisp high-contrast outlines.

---

## 2. Color Tokens

### Dark Mode (Default)
| Token | Value | Usage |
| :--- | :--- | :--- |
| `--mono-bg` | `#0b0b0c` | Outer window backdrop |
| `--mono-canvas` | `#0f0f11` | Primary browser canvas |
| `--mono-glass` | `rgba(255, 255, 255, 0.075)` | Floating pill clusters, tab strip, glass cards |
| `--mono-glass-strong` | `rgba(255, 255, 255, 0.14)` | Active tab pill, focused URL bar, popovers |
| `--mono-glass-hover` | `rgba(255, 255, 255, 0.11)` | Hover surface |
| `--mono-glass-active` | `rgba(255, 255, 255, 0.17)` | Pressed surface |
| `--mono-border` | `rgba(255, 255, 255, 0.12)` | Default hairline border (`1px`) |
| `--mono-border-strong` | `rgba(255, 255, 255, 0.22)` | Focused / elevated border |
| `--mono-text` | `#f5f5f7` | Primary text & active icons |
| `--mono-text-secondary` | `rgba(245, 245, 247, 0.62)` | Secondary labels & inactive controls |
| `--mono-text-muted` | `rgba(245, 245, 247, 0.42)` | Placeholders, section labels, hints |
| `--mono-accent` | `#f5f5f7` | Active segmented control / toggle fill |
| `--mono-accent-fg` | `#0b0b0c` | Text/thumb on active fill |

### Light Mode (White)
| Token | Value | Usage |
| :--- | :--- | :--- |
| `--mono-bg` | `#f4f4f6` | Outer window backdrop |
| `--mono-canvas` | `#ffffff` | Primary browser canvas |
| `--mono-glass` | `rgba(255, 255, 255, 0.72)` | Floating pill clusters, tab strip, glass cards |
| `--mono-glass-strong` | `rgba(255, 255, 255, 0.90)` | Active tab pill, focused URL bar, popovers |
| `--mono-glass-hover` | `rgba(0, 0, 0, 0.05)` | Hover surface |
| `--mono-glass-active` | `rgba(0, 0, 0, 0.09)` | Pressed surface |
| `--mono-border` | `rgba(0, 0, 0, 0.09)` | Default hairline border (`1px`) |
| `--mono-border-strong` | `rgba(0, 0, 0, 0.16)` | Focused / elevated border |
| `--mono-text` | `#111113` | Primary text & active icons |
| `--mono-text-secondary` | `rgba(17, 17, 19, 0.60)` | Secondary labels & inactive controls |
| `--mono-text-muted` | `rgba(17, 17, 19, 0.42)` | Placeholders, section labels, hints |
| `--mono-accent` | `#111113` | Active segmented control / toggle fill |
| `--mono-accent-fg` | `#ffffff` | Text/thumb on active fill |

### Glass Controls
| Pref | Range (default) | Drives |
| :--- | :--- | :--- |
| `sherry.blur.enabled` | `true` | `data-sherry-blur`; `false` means no `backdrop-filter` at all |
| `sherry.blur.intensity` | `0..48` (`26`) | `--sherry-blur-radius` in px; `0` also turns the filter off |
| `sherry.blur.opacity` | `10..100` (`72`) | `--sherry-glass-alpha`, which scales `--mono-glass` and `--mono-glass-strong` |

The glass values in the tables above are the ones at the default opacity, `72`. Settings and sidebar panels keep those fixed values.

---

## 3. Typography

- **Primary Sans**: `"Pretendard Variable", -apple-system, BlinkMacSystemFont, system-ui, "Apple SD Gothic Neo", "Segoe UI", "Roboto", "Helvetica Neue", "Noto Sans KR", sans-serif`
- **Monospace**: `"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`
- **Scale**
  - Start Page Title ("Sherry Browser"): `64px / 600 / -0.04em`, line-height `1.05`, `12px` above the subtitle
  - Card Value / Headline: `18px / 600 / -0.02em`
  - Section Title: `17px / 600 / -0.01em`
  - Body / Subtitle: `18px / 400 / -0.01em`
  - URL Bar Input: `14px / 400 / -0.01em`
  - Tab Label / Controls: `13px / 500`
  - Caption / Tile Label: `12px / 400`
- Use `word-break: keep-all` for Korean legibility and `font-variant-numeric: tabular-nums` for clocks/metrics.

---

## 4. Layout & Geometry

- **Outer Window Radius**: `26px`
- **Pill Controls Height**: `40px` (`border-radius: 9999px`)
- **Top Bar Clusters**:
  - Left: `[sidebar toggle]` + grouped `[back | forward | reload | home]`
  - Center: expanded pill `[search | input | mic]` (`max-width: 580px`)
  - Right: grouped `[share | new tab | overview/customize]`
- **Tab Bar (Horizontal mode)**: Full-width pill capsule (`40px`), active tab rendered as nested strong glass pill with close button (`×`).
- **Sidebar (Vertical mode)**: Floating rounded panel (`244px` wide, `22px` radius, `12px` padding).
- **Favorite Icon Tiles**: `68px × 68px`, `border-radius: 18px`, 6-column grid (`3` columns on narrow screens).
- **Summary Glass Cards**: `20px` radius, `18px 20px` padding, 2-column grid (`Privacy Report`, `Reading List`).
- **Floating Customize Pill**: Bottom-right anchored (`right: 22px; bottom: 20px`), `36px` height, opens `288px` popover (`20px` radius).

---

## 5. Motion & Interaction Rules

- **Hover**: `180ms ease` background/border/color shift; cards/tiles may lift `translateY(-1px ~ -2px)`.
- **Active Press**: `scale(0.94 ~ 0.96)` tactile compression (`140ms ease`).
- **Toggle Thumb**: `180ms cubic-bezier(0.22, 1, 0.36, 1)`.
- **Reduced Motion**: Respect `@media (prefers-reduced-motion: reduce)` by zeroing transition durations.
- **No Unnecessary Blur Layering**: Only apply `backdrop-filter` when `data-sherry-blur="true"` is set.

---

## 6. Cross-Platform Chrome Mapping (Gecko / Firefox Release)

Chrome selectors verified against Firefox 162.0.2.

| Surface | Web Preview (`pages/`) | Firefox Chrome (`chrome/`) |
| :--- | :--- | :--- |
| Floating pills | `.pill-cluster`, `.urlbar` | `#nav-bar`, `#urlbar > .urlbar-background`, `.toolbarbutton-1` |
| Tab strip (top) | `.tab-strip` | `#TabsToolbar`, `#tabbrowser-tabs`, `.tabbrowser-tab > .tab-stack > .tab-background` |
| Sidebar (vertical) | `.sidebar` | `#sidebar-container` (wraps the `<sidebar-main>` element), `#vertical-tabs` |
| Popovers / Menus | `.customize-popover` | `menupopup`, `panel[type="arrow"]` |
| Internal Pages | `/?embedded=1` | `about:newtab`, `about:home` (`chrome://browser/content/sherry/newtab/`) |

---

## 7. Implementation Checklist for Engineering (Claude Code)

1. Keep `chrome/tokens/uikit-tokens.css` and `chrome/styles/*.css` in exact sync with this `DESIGN.md` monochrome dark/white token set.
2. Preserve dual tab layout switching (`horizontal` ↔ `vertical`), `data-sherry-theme` (`dark` | `light`), and `data-sherry-blur` (`true` | `false`).
3. Ensure every new component uses hairline borders, glass tokens, zero hard-coded bright colors, and pointer/keyboard focus modality rules.
4. Validate every change with `bun run build` in `pages/` and syntax/CSS checks before reporting back.
