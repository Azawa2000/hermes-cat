/**
 * Hermes Cat（插件 id: hermes-cat）· Hermes Desktop 插件
 * 趴卧在输入框上沿的桌面小猫（chat.overlay 覆盖层，不挡输入框与消息），
 * 平时闭眼打盹，左键点击醒来并打开衣柜，右键直接摸摸，按住可拎起拖动并弹回上沿。
 * 数据只写 ctx.storage('pet')；纯 ESM 无构建，只 import @hermes/plugin-sdk 与 react。
 */
import { CHAT_OVERLAY_AREA, atom, cn, useChatOverlay, useValue } from '@hermes/plugin-sdk'
import { useEffect, useId, useRef, useState } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'

const ID = 'hermes-cat'
const STORE_KEY = 'pet'
const STYLE_ID = 'hermes-cat-styles'
const CLEARANCE = 56
const CAT = { w: 72, h: 62, edge: 50, left: -6 }
const NAME_MAX = 24
const PURR_LINES = ['呼噜~', '喵~', '舒服~', '蹭蹭~']

const DEFAULTS = { nickname: '', fur: '#1c1b21', eyes: '#64dbc4', pattern: 'bib', collar: 'none', pos: { x: 0, y: 0 } }
const FURS = [
  ['夜墨', '#1c1b21'],
  ['奶油', '#f9eee0'],
  ['橘棕', '#e69a50'],
  ['可可', '#6d5243'],
  ['雾紫', '#a496c9'],
  ['银灰', '#858fa4']
]
const EYES = [
  ['薄荷', '#64dbc4'],
  ['天蓝', '#77c6ff'],
  ['金色', '#ffcf63'],
  ['翡翠', '#5cd68d'],
  ['莓紫', '#bb9aff']
]
const PATTERNS = [
  ['纯色', 'solid'],
  ['虎斑', 'tabby'],
  ['围兜', 'bib'],
  ['三花', 'calico'],
  ['重点色', 'siamese']
]
const COLLARS = [
  ['无', 'none'],
  ['铃铛', 'bell'],
  ['蝴蝶结', 'bow'],
  ['围巾', 'scarf'],
  ['小花', 'flower']
]

const CREAM = '#faf4ea'

// ------------------------------------------------------------------ 偏好

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''))
  if (!m) return null
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function luminance(hex) {
  const rgb = hexToRgb(hex)
  if (!rgb) return 0
  const [r, g, b] = rgb.map((c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function isLight(hex) {
  return luminance(hex) > 0.52
}

function mix(a, b, t) {
  const ca = hexToRgb(a)
  const cb = hexToRgb(b)
  if (!ca || !cb) return a
  const h = (i) => Math.round(ca[i] + (cb[i] - ca[i]) * t).toString(16).padStart(2, '0')
  return `#${h(0)}${h(1)}${h(2)}`
}

function cleanName(v) {
  return typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, NAME_MAX) : ''
}

function sanitizePrefs(raw) {
  const out = { ...DEFAULTS, pos: { ...DEFAULTS.pos } }
  if (!raw || typeof raw !== 'object') return out
  out.nickname = cleanName(raw.nickname)
  if (FURS.some(([, v]) => v === raw.fur)) out.fur = raw.fur
  if (EYES.some(([, v]) => v === raw.eyes)) out.eyes = raw.eyes
  if (PATTERNS.some(([, v]) => v === raw.pattern)) out.pattern = raw.pattern
  if (COLLARS.some(([, v]) => v === raw.collar)) out.collar = raw.collar
  const px = Number(raw.pos && raw.pos.x)
  const py = Number(raw.pos && raw.pos.y)
  if (Number.isFinite(px) && Number.isFinite(py)) {
    out.pos = { x: Math.max(-4000, Math.min(4000, Math.round(px))), y: Math.max(-4000, Math.min(4000, Math.round(py))) }
  }
  return out
}

function pickDifferent(list, current) {
  const pool = list.filter(([, v]) => v !== current)
  const src = pool.length ? pool : list
  return src[Math.floor(Math.random() * src.length)][1]
}

function rollPrefs(prefs) {
  return {
    ...prefs,
    fur: pickDifferent(FURS, prefs.fur),
    eyes: pickDifferent(EYES, prefs.eyes),
    pattern: pickDifferent(PATTERNS, prefs.pattern),
    collar: pickDifferent(COLLARS, prefs.collar)
  }
}

// 0.5.x 及以前插件 id 是 cindy-pet：新 key 没有值时，一次性迁移旧命名空间里的偏好
const LEGACY_STORE_KEY = 'hermes.plugin.cindy-pet.pet'

function readLegacyPrefs() {
  try {
    const raw = window.localStorage?.getItem?.(LEGACY_STORE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

function readPrefs(ctx) {
  try {
    const cur = ctx?.storage?.get?.(STORE_KEY, null)
    if (cur !== null && cur !== undefined) return sanitizePrefs(cur)
    const legacy = readLegacyPrefs()
    if (legacy) {
      const migrated = sanitizePrefs(legacy)
      savePrefs(ctx, migrated)
      return migrated
    }
    return sanitizePrefs(null)
  } catch {
    return { ...DEFAULTS, pos: { ...DEFAULTS.pos } }
  }
}

function savePrefs(ctx, prefs) {
  try {
    ctx?.storage?.set?.(STORE_KEY, prefs)
    return true
  } catch {
    return false
  }
}

let styleOwner = null
function ensureStyle() {
  let el = document.getElementById(STYLE_ID)
  if (!el) {
    el = document.createElement('style')
    el.id = STYLE_ID
    document.head.appendChild(el)
  }
  el.textContent = PET_CSS
  const token = Symbol(STYLE_ID)
  el.__cpOwner = token
  const owner = { el, token }
  styleOwner = owner
  return owner
}

const $prefs = atom({ ...DEFAULTS, pos: { ...DEFAULTS.pos } })

// ------------------------------------------------------------------ 样式

const PET_CSS = `
.cp-root{position:absolute;inset:0;pointer-events:none;font-family:inherit}
.cp-cat{position:absolute;width:${CAT.w}px;height:${CAT.h}px;padding:0;border:0;background:transparent;cursor:grab;pointer-events:auto;border-radius:14px;outline:none;display:block;touch-action:none;user-select:none;-webkit-user-select:none;will-change:left,top;transition:clip-path .2s ease}
/* 翻看历史时只露出耳朵，裁剪同时缩小鼠标命中范围。 */
.cp-cat.is-tucked{clip-path:inset(-12px -10px -10px)}
.cp-cat.is-tucked:not(:hover,:focus-visible){clip-path:inset(34px 0 12px 10px)}
.cp-cat.is-tucked:not(:hover,:focus-visible) .cp-svg{translate:10px 31px}
.cp-cat.is-tucked:not(:hover,:focus-visible) .cp-cat-head{transform:translateY(4px)}
.cp-cat.is-tucked:not(:hover,:focus-visible) ~ .cp-name{opacity:0}
.cp-cat.is-settling{transition:left .26s cubic-bezier(.22,1,.36,1),top .28s cubic-bezier(.22,1.18,.36,1)}
.cp-cat.is-held{cursor:grabbing;transition:none}
.cp-cat:focus-visible{box-shadow:0 0 0 2px color-mix(in srgb,var(--ui-accent) 55%,transparent)}
.cp-svg{width:100%;height:100%;overflow:visible;display:block;filter:drop-shadow(0 1px 1.1px rgb(28 13 32/.16));transform-origin:50% 81%;transition:translate .2s ease}
.cp-back{transform-box:view-box;transform-origin:72px 84px;animation:cp-breathe 4.6s ease-in-out infinite}
.cp-cat.is-held .cp-back{animation:none}
.cp-cat.is-hop .cp-svg{animation:cp-hop .78s cubic-bezier(.3,1.3,.4,1)}
.cp-cat.is-land .cp-svg{animation:cp-land .32s cubic-bezier(.22,1,.36,1)}
.cp-cat.is-held .cp-svg{animation:cp-hold .52s ease-in-out infinite alternate;transform-origin:50% 18%;filter:drop-shadow(0 8px 10px rgb(0 0 0/.22))}
.cp-cat-head{transform-box:view-box;transform-origin:41px 68px;transition:transform .55s ease}
.cp-cat:is([data-pet-state="idle"],[data-pet-state="sleeping"]) .cp-cat-head{transform:translateY(5px) rotate(-4deg)}
.cp-cat.is-held .cp-cat-head{transform:rotate(calc(-7deg + var(--cp-tilt,0deg) * .35))}
.cp-ear-r{transform-box:view-box;transform-origin:62px 29px}
.cp-ear-l{transform-box:view-box;transform-origin:20px 24px}
.cp-cat.is-twitch .cp-ear-r{animation:cp-ear-twitch .36s ease-in-out}
.cp-paws{transition:transform .24s ease}
/* 每条腿绕自己的肩或髋轻摆，拖动时保留惯性。 */
.cp-leg{transform-box:view-box;transform:translate(var(--paw-x),var(--paw-y)) rotate(var(--paw-angle));transition:transform .7s ease}
.cp-cat.is-held .cp-leg{transform-origin:0 -22px;animation:cp-swing .55s ease-in-out infinite alternate;transition:none}
.cp-cat.is-held .cp-right{animation-delay:-.24s}
.cp-cat.is-held .cp-rear{animation-delay:-.38s}
.cp-cat.is-held .cp-far{animation-delay:-.49s;opacity:.88}
.cp-cat[data-pet-state="awake"]:not(.is-hop) .cp-cat-head{transform:rotate(var(--cp-look,0deg))}
.cp-pupil{transform-box:fill-box;transform-origin:center;transform:scaleX(var(--cp-iris,1));transition:transform .28s ease}
.cp-neck{transform-origin:41px 70px;transition:transform .6s ease}
.cp-curl{transform-origin:101px 62px;transform:rotate(-34deg);opacity:0;transition:transform .75s ease,opacity .25s ease;pointer-events:none}
.cp-tail{transition:opacity .38s ease}
.cp-cat[data-pose="side"] .cp-cat-head{transform:translate(4px,7px) rotate(-18deg) scaleY(.97)}
.cp-cat[data-pose="side"] .cp-neck{transform:translate(4px,4px) rotate(-9deg)}
.cp-cat[data-pose="side"] .cp-left{transform:translate(20px,78px) rotate(-27deg)}
.cp-cat[data-pose="side"] .cp-right{transform:translate(49px,85px) rotate(18deg)}
.cp-cat[data-pose="curl"] .cp-cat-head{transform:translate(12px,4px) rotate(13deg) scale(.94)}
.cp-cat[data-pose="curl"] .cp-neck{transform:translate(9px,4px) rotate(10deg)}
.cp-cat[data-pose="curl"] .cp-left{transform:translate(34px,79px) rotate(-12deg)}
.cp-cat[data-pose="curl"] .cp-right{transform:translate(52px,78px)}
.cp-cat[data-pose="curl"] .cp-tail{opacity:0}
.cp-cat[data-pose="curl"] .cp-curl{transform:rotate(0deg);opacity:1}
.cp-forelegs{opacity:0;transition:opacity .25s ease}
.cp-cat[data-pose="stretch"] .cp-forelegs{opacity:1}
.cp-cat[data-pose="stretch"] .cp-back{animation:cp-arch 2.4s ease-in-out}
.cp-cat[data-pose="stretch"] .cp-cat-head{transform:translate(-3px,8px) rotate(-3deg) scaleY(.94)}
.cp-cat[data-pose="stretch"] .cp-neck{transform:translate(-2px,5px)}
.cp-cat[data-pose="stretch"] .cp-left{transform:translate(18px,83px) rotate(-22deg)}
.cp-cat[data-pose="stretch"] .cp-right{transform:translate(44px,86px) rotate(12deg)}
.cp-cat[data-pose="stretch"] .cp-tail{animation:cp-lift 2.4s ease-in-out}
.cp-cat.is-nuzzle .cp-svg,.cp-cat.is-shy .cp-svg{animation:none}
.cp-cat.is-nuzzle .cp-cat-head{animation:cp-nuzzle .78s ease-in-out}
.cp-cat.is-shy .cp-cat-head{transform:translateY(6px) rotate(7deg)}
.cp-cat.is-shy .cp-paws{transform:translateY(-12px)}
.cp-cat.is-shy .cp-ear-r{transform:rotate(13deg)}
.cp-cat.is-shy .cp-ear-l{transform:rotate(-13deg)}
.cp-tail{transform-box:view-box;transform-origin:96px 58px;animation:cp-tail 5.4s ease-in-out infinite}
.cp-cat.is-held .cp-tail{animation:cp-tail-held .46s ease-in-out infinite alternate}
.cp-eyes{transform-box:fill-box;transform-origin:center;animation:cp-blink 4.2s infinite}
.cp-pupils{transform:translate(var(--cp-lx,0px),var(--cp-ly,0px));transition:transform .12s ease-out}
.cp-zzz path{opacity:0;animation:cp-zzz 2.6s ease-out infinite}
.cp-zzz g:nth-child(2) path{animation-delay:.55s}
.cp-zzz g:nth-child(3) path{animation-delay:1.1s}
.cp-heart{position:absolute;left:58px;top:-2px;font-size:12px;line-height:12px;color:#f26d7d;pointer-events:none;animation:cp-rise .78s ease-out forwards}
.cp-heart.is-alt{left:46px;top:-6px;font-size:10px;animation-delay:.12s;opacity:0}
.cp-purr{position:absolute;left:50%;top:-18px;transform:translateX(-50%);padding:1px 6px;border-radius:999px;background:var(--dt-popover);border:1px solid var(--ui-stroke-secondary);color:var(--ui-text-secondary);font-size:10px;line-height:15px;white-space:nowrap;pointer-events:none;box-shadow:0 3px 10px rgb(0 0 0/.1);animation:cp-purr 1.25s ease-out forwards}
.cp-name{position:absolute;pointer-events:none;color:var(--ui-text-tertiary);font-size:11px;line-height:16px;max-width:132px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transition:opacity .15s ease}
.cp-name.is-left{transform:translateX(-100%);text-align:right}
.cp-panel{position:absolute;box-sizing:border-box;container-type:inline-size;pointer-events:auto;display:flex;flex-direction:column;border-radius:17px;border:1px solid var(--ui-stroke-secondary);background:var(--dt-popover);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);color:var(--ui-text-primary);box-shadow:0 12px 32px rgb(0 0 0/.13),0 2px 6px rgb(0 0 0/.06);overflow:hidden;font-size:12px;animation:cp-panel-in .16s cubic-bezier(.22,1,.36,1)}
.cp-panel-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:11px 10px 2px 15px;flex-shrink:0}
.cp-title{font-size:13px;font-weight:600;line-height:18px;white-space:nowrap}
.cp-actions{display:flex;align-items:center;gap:2px;flex-shrink:0}
.cp-iconbtn{border:0;background:transparent;color:var(--ui-text-secondary);cursor:pointer;border-radius:6px;padding:3px 6px;font-size:12px;line-height:16px;font-family:inherit;transition:background .12s ease,color .12s ease}
.cp-iconbtn:hover{background:var(--ui-control-hover-background);color:var(--ui-text-primary)}
.cp-close{font-size:15px;line-height:16px;padding:1px 5px}
.cp-body{overflow-y:auto;padding:0 14px 14px;display:flex;flex-direction:column;gap:3px;min-height:0}
.cp-input{width:100%;box-sizing:border-box;border:1px solid var(--ui-stroke-secondary);border-radius:8px;background:color-mix(in srgb,var(--ui-text-primary) 3%,transparent);color:var(--ui-text-primary);padding:6px 9px;font-size:12px;line-height:16px;outline:none;margin:0;min-width:0;font-family:inherit;transition:border-color .12s ease,background .12s ease}
.cp-input:focus{border-color:var(--ui-accent);background:transparent}
.cp-input::placeholder{color:var(--ui-text-quaternary)}
.cp-row{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:32px;flex-shrink:0}
.cp-label{color:var(--ui-text-secondary);white-space:nowrap;font-size:12px}
.cp-opts{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:6px}
.cp-chip{border:1px solid transparent;background:color-mix(in srgb,var(--ui-text-primary) 6%,transparent);color:var(--ui-text-secondary);border-radius:8px;padding:4px 6px;font-size:12px;line-height:15px;cursor:pointer;font-family:inherit;transition:background .12s ease,border-color .12s ease,color .12s ease}
.cp-chip:hover{color:var(--ui-text-primary);background:var(--ui-control-hover-background)}
.cp-chip.is-on{border-color:var(--ui-accent);background:color-mix(in srgb,var(--ui-accent) 14%,transparent);color:var(--ui-text-primary)}
.cp-swatch{position:relative;width:22px;height:22px;padding:0;border-radius:50%;border:1px solid var(--ui-stroke-secondary);box-shadow:inset 0 0 0 1px rgb(0 0 0/.12);cursor:pointer;box-sizing:border-box;transition:transform .12s ease,outline-color .12s ease}
.cp-swatch:hover{transform:scale(1.1)}
.cp-swatch.is-on{outline:2px solid var(--ui-accent);outline-offset:1px;border-color:transparent}
.cp-swatch.is-eye:after{content:'';position:absolute;left:50%;top:50%;width:8px;height:12px;border-radius:50%;background:radial-gradient(circle at 32% 29%,white 1px,transparent 1.6px),#1b1a20;transform:translate(-50%,-50%)}
.cp-portrait{display:flex;align-items:center;flex-shrink:0;gap:12px;padding-bottom:7px;margin-bottom:6px;border-bottom:1px solid var(--ui-stroke-secondary)}
.cp-portrait .cp-svg{width:38%;height:auto;flex-shrink:0}
.cp-panel-head,.cp-actions{flex-wrap:wrap;max-width:100%;box-sizing:border-box}
@container (max-width:274px){.cp-portrait .cp-svg{display:none}.cp-portrait{padding-top:8px}.cp-row{align-items:flex-start;flex-direction:column;gap:4px}.cp-opts{justify-content:flex-start}.cp-body{gap:10px}.cp-panel-head{padding:6px 10px;gap:4px}.cp-title{display:none}.cp-actions{margin-left:auto}}
@keyframes cp-breathe{0%,78%,100%{transform:scaleY(1)}35%{transform:scaleY(1.055)}}
@keyframes cp-hop{0%{transform:translateY(0) rotate(0) scale(1,1)}15%{transform:translateY(1px) scale(1.06,.92)}38%{transform:translateY(-13px) rotate(-5deg) scale(.94,1.07)}60%{transform:translateY(-4px) rotate(4deg) scale(.98,1.02)}80%{transform:translateY(1px) rotate(-2deg) scale(1.03,.95)}100%{transform:translateY(0) rotate(0) scale(1,1)}}
@keyframes cp-land{0%{transform:translateY(-2px) scale(.96,1.05)}45%{transform:translateY(1.5px) scale(1.07,.91)}100%{transform:translateY(0) scale(1,1)}}
@keyframes cp-hold{0%{transform:translateY(-4px) rotate(calc(-4.5deg + var(--cp-tilt,0deg)))}100%{transform:translateY(-7px) rotate(calc(4.5deg + var(--cp-tilt,0deg)))}}
@keyframes cp-swing{from{transform:translate(var(--paw-x),var(--paw-y)) rotate(calc(var(--paw-angle) - 8deg))}to{transform:translate(var(--paw-x),var(--paw-y)) rotate(calc(var(--paw-angle) + 8deg))}}
@keyframes cp-nuzzle{0%,100%{transform:rotate(0deg)}36%{transform:translate(-3px,-3px) rotate(-10deg)}73%{transform:translate(3px,2px) rotate(9deg)}}
@keyframes cp-arch{0%,100%{transform:scale(1)}45%,62%{transform:scale(1.06,1.23)}}
@keyframes cp-lift{0%,100%{transform:rotate(0deg)}48%,62%{transform:rotate(-36deg)}}
@keyframes cp-tail-held{0%{transform:rotate(-15deg)}100%{transform:rotate(13deg)}}
@keyframes cp-tail{0%,38%,100%{transform:rotate(0)}53%{transform:rotate(6deg)}68%{transform:rotate(-2deg)}}
@keyframes cp-ear-twitch{0%,100%{transform:rotate(0)}30%{transform:rotate(12deg)}65%{transform:rotate(-4deg)}}
@keyframes cp-blink{0%,71%,82%,100%{transform:scaleY(1)}76%,78%{transform:scaleY(.07)}}
@keyframes cp-zzz{0%{opacity:0;transform:translate(0,0) scale(.84)}22%{opacity:.85}72%{opacity:.5}100%{opacity:0;transform:translate(8px,-16px) scale(1.12)}}
@keyframes cp-rise{0%{opacity:0;transform:translateY(4px) scale(.6)}25%{opacity:1;transform:translateY(-2px) scale(1.06)}100%{opacity:0;transform:translateY(-15px) scale(.98)}}
@keyframes cp-purr{0%{opacity:0;transform:translate(-50%,4px) scale(.92)}18%{opacity:1;transform:translate(-50%,0) scale(1)}75%{opacity:1;transform:translate(-50%,-3px) scale(1)}100%{opacity:0;transform:translate(-50%,-8px) scale(.96)}}
@keyframes cp-panel-in{0%{opacity:0;transform:translateY(6px) scale(.97)}100%{opacity:1;transform:translateY(0) scale(1)}}
@media (prefers-reduced-motion: reduce){
  .cp-root,.cp-root *{transition:none !important;animation:none !important}
  .cp-heart{display:none}
  .cp-cat .cp-cat-head{--cp-look:0deg}
  .cp-pupil{transform:none}
}
`

// ------------------------------------------------------------------ 猫

// 同一套矢量图用于输入框和衣柜。坐标系 120 × 104，输入框上沿位于 y=84。
const HEAD = 'M12 37Q14 20 30 18Q40 16 51 18Q67 20 69 38L69 49C69 65 57 74 41 74C23 74 12 66 12 49Z'
const BODY = 'M35 54C49 30 68 24 85 30C102 35 110 51 108 67Q106 84 87 84H36Z'

function path(d, fill, props) {
  return jsx('path', { d, fill, ...props })
}

function line(d, stroke, strokeWidth, opacity = 1) {
  return path(d, 'none', { stroke, strokeWidth, opacity, strokeLinecap: 'round', strokeLinejoin: 'round' })
}

function gradient(id, colors, radial = false) {
  const attrs = radial ? { cx: '36%', cy: '19%', r: '83%', ...(radial === true ? {} : radial) } : { x2: '0%', y2: '100%' }
  return jsx(radial ? 'radialGradient' : 'linearGradient', {
    id, ...attrs,
    children: colors.map((stopColor, i) => jsx('stop', { offset: i / (colors.length - 1), stopColor }, i))
  }, id)
}

function Collar({ style }) {
  if (style === 'none') return null
  const band = { bell: '#e95252', scarf: '#429cdf', bow: '#9975df', flower: '#419f86' }[style]
  return jsxs('g', { 'data-part': 'collar-' + style, children: [
    line('M20 65Q43 83 68 65', band, style === 'scarf' ? 9 : 5),
    line('M27 68Q44 78 65 66', '#fff', 1.4, .32),
    jsxs('g', { transform: 'translate(62 72)', children: [
      style === 'bell' && jsxs('g', { children: [
        jsx('circle', { cy: 1, r: 6.4, fill: '#bd632e' }),
        jsx('circle', { r: 5.9, fill: '#ffcb57' }),
        line('M-3 -2Q-2 -4 0 -4', '#fff4a6', 1.8),
        line('M-5 0H5M0 3V6', '#ae5d28', 1.2),
        jsx('circle', { cy: 2.5, r: 1.4, fill: '#80472d' })
      ] }),
      style === 'bow' && jsxs('g', { transform: 'rotate(-14)', children: [
        path('M0 0Q-12 -12 -10 0Q-11 10 0 3Q11 10 10 0Q12 -12 0 0', '#c8aaff', { stroke: '#7751bc', strokeWidth: 1.2 }),
        line('M-6 0L0 2L6 0', '#8857d7', 1.4),
        jsx('circle', { cy: 1, r: 3.2, fill: '#fff1ff' })
      ] }),
      style === 'scarf' && jsxs('g', { children: [
        path('M-4 -3Q4 1 6 13L-3 15L-8 0Z', '#357cbe'),
        path('M0 -5Q6 -5 16 6L10 12L-3 0Z', '#65c7ff'),
        line('M8 9L13 4', '#d0f5ff', 2)
      ] }),
      style === 'flower' && jsxs('g', { children: [
        jsx('g', { children: [0,72,144,216,288].map(a => jsx('ellipse', { transform: 'rotate(' + a + ')', cy: -4, rx: 3.5, ry: 4.3, fill: '#ffacc5' }, a)) }),
        jsx('circle', { r: 3.3, fill: '#ffda63', stroke: '#e58066' })
      ] })
    ] })
  ] })
}

function Cat({ prefs, awake, busy, hop, held, shy = false }) {
  const id = 'cp-' + useId().replace(/:/g, '') + '-'
  const paint = key => 'url(#' + id + key + ')'
  const { fur, pattern, eyes, collar } = prefs
  const black = fur === DEFAULTS.fur
  const dark = luminance(fur) < .14
  const bib = pattern === 'bib'
  const points = pattern === 'siamese'
  const patches = pattern === 'calico'
  const tabby = pattern === 'tabby'
  // 所有毛色共用夜墨的轮廓和动作，只调整表面色调与描边对比度。
  const shade = black ? '#19181b' : mix(fur, '#493037', .10)
  const sun = black ? '#232225' : mix(fur, '#fff7e8', .085)
  const edge = black ? '#67616a' : dark ? mix(fur, '#e6d2c2', .33) : mix(fur, '#493039', .52)
  const rim = black ? ['#68819b', '#52525a', '#9c6d66']
    : [mix(edge, '#635977', .22), edge, mix(edge, '#aa6347', .24)]
  const border = { stroke: paint('rim'), strokeOpacity: .9, strokeWidth: 1.15, strokeLinejoin: 'round' }
  const stripe = black ? '#39383c' : dark ? mix(fur, '#cad1fe', .28) : mix(fur, '#3a2436', .46)
  const point = black ? '#101012' : mix(fur, '#261b2b', dark ? .83 : .72)
  const ink = black ? '#fcf9f2' : dark || points ? '#fff3d7' : '#392233'
  const patch = fur === '#e69a50' ? '#fff1d6' : '#ffae61'
  const sleeping = !awake && !held && !hop
  const tail = held ? 'M95 61C118 76 114 100 99 95' : 'M99 65Q114 84 87 84H76C58 84 57 99 70 99H82'
  const cream = '#fbf8f0'
  const toe = bib || patches ? cream : points ? point : paint('tips')
  const toeLine = bib || patches ? (black ? '#767177' : '#b49b8a') : black ? '#514f56' : edge
  const cheekLine = dark || points ? '#f7f1e8' : edge
  const nose = dark || points || bib ? '#dc9694' : '#924e54'

  // 耳朵在脸后方，转动时耳根仍被额头遮住。
  function ear(right) {
    const color = points ? point : patches && !right ? patch : paint('coat')
    return jsx('g', {
      className: right ? 'cp-ear-r' : 'cp-ear-l',
      children: jsx('g', {
        transform: right ? 'translate(82 0) scale(-1 1)' : undefined,
        children: path('M12 41C11 31 12 10 15 4Q16 2 18 3Q23 6 34 20L31 36Z', color, border)
      })
    })
  }

  function expression() {
    if (held) return jsx('g', { 'data-part': 'eyes-held', children: line('M22 41L30 45L22 49M60 41L52 45L60 49', ink, 3) })
    if (shy) return jsx('g', { 'data-part': 'eyes-shy', children: line('M20 45Q26 52 32 46M50 46Q56 52 62 45', ink, 3.1) })
    if (hop) return jsx('g', { 'data-part': 'eyes-happy', children: line('M20 47Q26 37 32 47M50 47Q56 37 62 47', ink, 3.3) })
    if (!awake) return jsx('g', { 'data-part': 'eyes-closed', children: line('M21 45Q27 51 34 45M47 45Q54 51 60 45', ink, 2.45) })
    return jsx('g', { className: 'cp-eyes', children: [27, 55].map(x =>
      jsxs('g', { transform: 'translate(' + x + ' 44)', children: [
        jsx('ellipse', { rx: 8.1, ry: 9, fill: paint('iris'), stroke: '#191321', strokeWidth: 1.7 }),
        jsx('g', { clipPath: paint('eye'), children:
          jsx('g', { className: 'cp-pupils', children:
            jsx('ellipse', { className: 'cp-pupil', cy: -.9, rx: 5.5, ry: 6.9, fill: '#17101f' })
          })
        }),
        jsx('ellipse', { cy: -3, rx: 6.9, ry: 5, fill: paint('glass'), opacity: .45 }),
        jsx('circle', { cx: -3.1, cy: -3.7, r: 2.25, fill: '#fff' }),
        jsx('circle', { cx: 3, cy: 1.4, r: 1, fill: '#fff', opacity: .9 }),
        line('M-4 5.5Q0 8.4 4 5.5', '#fffcd4', 1.2, .72)
      ] }, x)
    ) })
  }

  function paw(x, y, angle, leg) {
    return jsxs('g', { className: 'cp-leg cp-' + leg, style: {
      '--paw-x': x + 'px', '--paw-y': y + 'px', '--paw-angle': angle + 'deg'
    }, children: [
      held && path('M-10 0Q-10 -28 0 -29Q10 -29 10 0Z', paint('coat'), border),
      path(!held ? 'M-14 0Q-14 -6 -5 -6H6Q14 -6 14 0Q14 5 5 5H-5Q-14 5 -14 0Z' : 'M-11 0C-11 -13 11 -13 11 0Q11 7 4 6Q0 8 -4 6Q-11 7 -11 0', toe, { stroke: toeLine, strokeWidth: .95 })
    ] })
  }

  // 尾巴根部藏在身体后方，蜷睡时尾尖要盖过前爪。
  const tailArt = jsxs('g', { className: 'cp-tail', children: [
    line(tail, paint('rim'), 12.2, .9),
    line(tail, black ? '#1e1d20' : fur, 10),
    tabby && !held && line('M72 94V102M79 94V102', stripe, 4)
  ] })

  return jsxs('svg', {
    className: 'cp-svg', 'data-coat': black ? 'ink' : undefined, viewBox: '0 0 120 104', role: 'img', 'aria-hidden': 'true',
    children: [
      jsxs('defs', { children: [
        jsx('clipPath', { id: id + 'body', children: path(BODY, fur) }),
        jsx('clipPath', { id: id + 'head', children: path(HEAD, fur) }),
        gradient(id + 'rim', rim),
        gradient(id + 'coat', black ? [sun, '#201f21', '#1d1c1f', shade] : [sun, fur, shade]),
        gradient(id + 'tips', [sun, black ? '#201f21' : fur, shade], { cx: '.35', cy: '.08', r: '.96' }),
        gradient(id + 'blush', ['#ff8994', '#ff8890aa', '#ff808000'], { cx: '.5', cy: '.5', r: '.5' }),
        gradient(id + 'shadow', ['#21092970', '#21092940', '#21092900'], { cx: '.5', cy: '.5', r: '.5' }),
        gradient(id + 'glass', ['#f6ffff69', '#faffff25', '#ffffff00']),
        jsx('clipPath', { id: id + 'eye', children: jsx('ellipse', { rx: 8, ry: 8.9 }) }),
        gradient(id + 'iris', [mix(eyes, '#152133', .7), eyes, mix(eyes, '#fff7c1', .48)]),
        gradient(id + 'tail', [sun, black ? '#201f21' : fur, shade], {cx: '.42', cy: '.25', r: '.8'})
      ] }),
      !held && jsx('ellipse', { className: 'cp-shadow', cx: 60, cy: 84, rx: 55, ry: 5, fill: paint('shadow') }),
      tailArt,
      jsxs('g', { className: 'cp-back', children: [
        path(BODY, paint('coat'), border),
        jsxs('g', { clipPath: paint('body'), children: [
          tabby && path('M66 24Q75 56 77 24M79 24Q90 61 90 27M94 29Q98 54 104 39', stripe),
          patches && path('M60 25Q67 58 88 46T109 28Z', patch),
          patches && path('M83 85Q84 56 110 56V85Z', dark ? CREAM : '#493949'),
          bib && path('M24 64H56Q51 76 40 80H23Z', cream),
          jsx('ellipse', { cx: 54, cy: 57, rx: 39, ry: 48, fill: paint('shadow'), opacity: black ? 1 : .40 })
        ] })
      ] }),
      !held && path('M14 84Q11 65 31 60H52L55 85Q44 90 34 75L25 85Z', paint('coat'), { className: 'cp-forelegs' }),
      held && jsxs('g', { className: 'cp-paws', children: [
        paw(90, 86, -12, 'far'), paw(74, 94, 6, 'rear'),
        paw(22, 91, 13, 'left'), paw(46, 94, -8, 'right')
      ] }),
      jsxs('g', { className: 'cp-cat-head', children: [
        ear(false), ear(true),
        path(HEAD, paint('coat')),
        jsxs('g', { clipPath: paint('head'), children: [
          points && path('M6 49Q11 25 41 33Q71 25 76 49L53 77H30Z', point, { opacity: .89 }),
          patches && path('M4 16L44 10Q41 34 8 44Z', patch),
          patches && path('M48 9Q42 37 78 37V14Z', dark ? CREAM : '#493949'),
          tabby && path('M22 17Q34 43 31 15M36 14Q41 47 46 14M51 15Q48 43 60 17M5 48L17 52L6 54M77 48L65 52L76 54', stripe),
          bib && path('M11 62Q32 65 38 53Q41 49 44 53Q50 64 71 62L64 77H14Z', cream)
        ] }),
        line('M31 18Q40 16 51 18M12 37V49Q12 74 41 74', paint('rim'), 1.1),
        line('M69 31V49Q69 60 62 65', cheekLine, 1.9, .8),
        shy && jsx('ellipse', { cx: 19, cy: 55, rx: 9, ry: 5.5, fill: paint('blush'), opacity: .8 }),
        shy && jsx('ellipse', { cx: 63, cy: 55, rx: 9, ry: 5.5, fill: paint('blush'), opacity: .8 }),
        shy && line('M14 56l2 -3M19 56l2 -3M61 56l2 -3M66 56l2 -3', '#ff6079', 1.6),
        expression(),
        held ? jsx('ellipse', { cx: 41, cy: 61, rx: 3, ry: 3.7, fill: '#eb788a', stroke: '#602e3c' })
          : awake && line('M41 55V58Q38 63 34.5 59M41 58Q44 63 47.5 59', bib ? '#56353b' : ink, 1.95),
        path('M38 53Q41 51.5 44 53Q41 58 38 53', nose)
      ] }),
      jsx('g', { className: 'cp-neck', children: jsx(Collar, { style: collar }) }),
      !held && jsxs('g', { className: 'cp-paws', children: [
        paw(34, 81, 7, 'left'),
        paw(54, 80, -9, 'right')
      ] }),
      !held && jsxs('g', { className: 'cp-curl', children: [
        line('M103 60Q111 85 80 82Q57 79 44 82', edge, 18, .82),
        line('M103 60Q111 85 80 82Q57 79 44 82', paint('tail'), 16),
        tabby && line('M69 76L68 86M82 77L81 87', stripe, 5)
      ] }),
      busy && sleeping && jsx('g', { className: 'cp-zzz', children: [0,1,2].map(i =>
        jsx('g', { transform: 'translate(' + (79 + 8*i) + ' ' + (16 - 7*i) + ')', children: line('M0 0h5l-5 5.5h5', 'var(--ui-text-tertiary)', 1.8) }, i)
      ) })
    ]
  })
}

function ChoiceRow({ label, choices, value, onChange, swatch, eye }) {
  return jsxs('div', { className: 'cp-row', children: [
    jsx('span', { className: 'cp-label', children: label }),
    jsx('div', { className: 'cp-opts', children: choices.map(([name, key]) => jsx('button', {
      type: 'button',
      title: name,
      'aria-label': `${label}：${name}`,
      'aria-pressed': value === key,
      className: cn(swatch ? 'cp-swatch' : 'cp-chip', swatch && eye && 'is-eye', value === key && 'is-on'),
      style: swatch ? { background: key } : undefined,
      onClick: () => onChange(key),
      children: swatch ? undefined : name
    }, key)) })
  ] })
}

// ------------------------------------------------------------------ 组件

// 只在安静时推进睡姿。交互、滚动和卸载都会取消当前计时。
const NAPS = [
  ['loaf', 18000], ['side', 24000], ['curl', 32000], ['stretch', 2400]
]

function useNap(ctx, resting) {
  const [step, setStep] = useState(0)
  useEffect(() => {
    if (!resting) {
      setStep(0)
      return
    }
    const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    let cancel
    const schedule = () => {
      cancel?.()
      cancel = undefined
      if (motion?.matches) {
        setStep(0)
        return
      }
      cancel = ctx.setTimeout(() => setStep((step + 1) % NAPS.length), NAPS[step][1])
    }
    schedule()
    motion?.addEventListener('change', schedule)
    return () => {
      motion?.removeEventListener('change', schedule)
      cancel?.()
    }
  }, [ctx, resting, step])
  return resting ? NAPS[step][0] : undefined
}

function PetOverlay({ ctx }) {
  const chat = useChatOverlay(CLEARANCE)
  const prefs = useValue($prefs) || DEFAULTS
  const [open, setOpen] = useState(false)
  const [hop, setHop] = useState(0)
  const [awake, setAwake] = useState(false)
  const [drag, setDrag] = useState(null)
  const [settling, setSettling] = useState(false)
  const [landing, setLanding] = useState(false)
  const [twitch, setTwitch] = useState(false)
  const [purr, setPurr] = useState(null)
  const catRef = useRef(null)
  const panelRef = useRef(null)
  const dragRef = useRef(null)
  const swallowClick = useRef(false)
  const lastTwitchAt = useRef(0)
  const lastPetAt = useRef(-Infinity)
  const [shy, setShy] = useState(false)

  const composer = chat.composer
  const busy = Boolean(chat.busy)
  const baseLeft = composer.left + CAT.left
  const baseTop = composer.top - CAT.edge
  const edgeMinX = baseLeft
  const edgeMaxX = Math.max(edgeMinX, composer.left + composer.width - CAT.w - CAT.left)
  const storedX = prefs.pos && Number.isFinite(Number(prefs.pos.x)) ? Number(prefs.pos.x) : 0
  const clampCoord = (v, max) => Math.min(Math.max(v, 4), Math.max(4, max - 4))
  // 平时停在对话框上沿（x 限制在对话框宽度内）；拖动中被拎着走可自由移动，松手平滑落回上沿
  const catLeft = drag
    ? clampCoord(baseLeft + drag.x, chat.width - CAT.w)
    : Math.min(Math.max(baseLeft + storedX, edgeMinX), edgeMaxX)
  const catTop = drag ? clampCoord(baseTop + drag.y, chat.height - CAT.h) : baseTop
  const showName = Boolean(prefs.nickname) && !drag && chat.width >= 340 && composer.width >= 280
  const nameRoomRight = composer.left + composer.width - (catLeft + CAT.w)
  const nameOnLeft = nameRoomRight < 76 && catLeft - composer.left > 76
  const nameX = nameOnLeft ? Math.max(8, catLeft - 6) : Math.min(chat.width - 12, catLeft + CAT.w + 2)
  const panelW = Math.min(308, Math.max(140, Math.min(Math.min(composer.width, chat.width) - 16, chat.width - 16)))
  const panelLeft = Math.min(Math.max(8, catLeft), Math.max(8, chat.width - panelW - 8))
  const panelBottom = Math.max(8, chat.height - (catTop - 8))
  const panelMaxH = Math.max(60, Math.min(360, catTop - 16))
  const isAwake = awake || open
  const hasMoved = storedX !== 0
  const reading = chat.scrolledUp || baseTop < 0
  const pose = useNap(ctx, chat.width > 0 && chat.height > 0 && !isAwake && !drag && !reading && !landing && !settling)

  const update = (patch) => {
    const cur = $prefs.get() || DEFAULTS
    const next = sanitizePrefs({ ...cur, ...patch })
    $prefs.set(next)
    savePrefs(ctx, next)
  }

  const triggerPet = (withPurr = false) => {
    const now = Date.now()
    setShy(now - lastPetAt.current < 1100)
    lastPetAt.current = now
    setAwake(true)
    setHop((v) => v + 1)
    if (withPurr) {
      const text = PURR_LINES[Math.floor(Math.random() * PURR_LINES.length)]
      setPurr({ id: Date.now() + Math.random(), text })
    }
  }

  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(false)
      }
    }
    const onDown = (e) => {
      if (panelRef.current?.contains(e.target) || catRef.current?.contains(e.target)) return
      setOpen(false)
    }
    const offKey = ctx.addEventListener(window, 'keydown', onKey, true)
    const offDown = ctx.addEventListener(document, 'pointerdown', onDown, true)
    return () => {
      offKey?.()
      offDown?.()
    }
  }, [open, ctx])

  useEffect(() => {
    if (!hop) return undefined
    return ctx.setTimeout(() => setHop(0), 780)
  }, [hop, ctx])

  useEffect(() => {
    if (!purr) return undefined
    return ctx.setTimeout(() => setPurr(null), 1250)
  }, [purr, ctx])

  useEffect(() => {
    if (!settling) return undefined
    return ctx.setTimeout(() => setSettling(false), 300)
  }, [settling, ctx])

  useEffect(() => {
    if (!landing) return undefined
    return ctx.setTimeout(() => setLanding(false), 340)
  }, [landing, ctx])

  useEffect(() => {
    if (!twitch) return undefined
    return ctx.setTimeout(() => setTwitch(false), 380)
  }, [twitch, ctx])

  useEffect(() => {
    if (open || !awake || hop) return undefined
    return ctx.setTimeout(() => setAwake(false), 4500)
  }, [open, awake, hop, ctx])

  // 接入 chat.onActivity：清醒时眼神跟随鼠标（零重渲染），打字时轻微抖耳（不吵醒睡觉）
  const catCenterRef = useRef({ x: 0, y: 0 })
  catCenterRef.current = { x: catLeft + CAT.w * 0.34, y: catTop + CAT.h * 0.44 }
  const awakeRef = useRef(false)
  awakeRef.current = isAwake && !drag

  useEffect(() => {
    const el = catRef.current
    if (!isAwake && el) {
      el.style.setProperty('--cp-lx', '0px')
      el.style.setProperty('--cp-ly', '0px')
      el.style.removeProperty('--cp-look')
      el.style.removeProperty('--cp-iris')
    }
  }, [isAwake])

  useEffect(() => {
    if (typeof chat.onActivity !== 'function') return undefined
    return chat.onActivity((ev) => {
      const el = catRef.current
      if (!ev || !el) return
      if (ev.type === 'pointer') {
        if (!awakeRef.current) return
        const dx = ev.x - catCenterRef.current.x
        const dy = ev.y - catCenterRef.current.y
        const dist = Math.hypot(dx, dy) || 1
        const mag = Math.min(1, dist / 240)
        const lx = ((dx / dist) * 1.9 * mag).toFixed(2)
        const ly = ((dy / dist) * 1.4 * mag).toFixed(2)
        el.style.setProperty('--cp-lx', `${lx}px`)
        el.style.setProperty('--cp-ly', `${ly}px`)
        el.style.setProperty('--cp-look', ((dx / dist) * mag * 6).toFixed(1) + 'deg')
        el.style.setProperty('--cp-iris', (1.18 - .36 * mag).toFixed(2))
      } else if (ev.type === 'leave') {
        el.style.setProperty('--cp-lx', '0px')
        el.style.setProperty('--cp-ly', '0px')
        el.style.removeProperty('--cp-look')
        el.style.removeProperty('--cp-iris')
      } else if (ev.type === 'input') {
        if (dragRef.current) return
        const now = Date.now()
        if (now - lastTwitchAt.current < 2600) return
        lastTwitchAt.current = now
        setTwitch(true)
      }
    })
  }, [chat.onActivity])

  if (!(chat.width > 0) || !(chat.height > 0)) return null

  const label = prefs.nickname ? `Hermes Cat：${prefs.nickname}` : 'Hermes Cat'
  return jsxs('div', { className: 'cp-root', children: [
    jsxs('button', {
      ref: catRef,
      type: 'button',
      className: cn(
        'cp-cat',
        reading && !drag && !open && !hop && !purr && !settling && !landing && 'is-tucked',
        hop > 0 && !drag && 'is-hop',
        hop > 0 && !drag && purr && 'is-nuzzle',
        hop > 0 && !drag && shy && 'is-shy',
        drag && 'is-held',
        settling && 'is-settling',
        landing && 'is-land',
        twitch && 'is-twitch'
      ),
      style: {
        left: `${catLeft}px`,
        top: `${catTop}px`,
        '--cp-tilt': drag ? `${drag.tilt}deg` : '0deg'
      },
      title: open ? '关闭衣柜' : '左键打开衣柜，右键摸摸，按住可拖动',
      'aria-label': open ? '关闭 Hermes Cat 衣柜' : '打开 Hermes Cat 衣柜',
      'aria-haspopup': 'dialog',
      'aria-expanded': open,
      'data-pose': pose,
      'data-pet-state': drag ? 'held' : awake ? 'awake' : busy ? 'sleeping' : 'idle',
      onFocus: () => setAwake(true),
      onContextMenu: (e) => {
        e.preventDefault()
        if (dragRef.current?.moved) return
        triggerPet(true)
      },
      onPointerDown: (e) => {
        if (e.button !== 0) return
        swallowClick.current = false
        setSettling(false)
        setLanding(false)
        dragRef.current = {
          id: e.pointerId,
          px: e.clientX,
          py: e.clientY,
          lastX: e.clientX,
          ox: catLeft - baseLeft,
          oy: 0,
          baseLeft,
          baseTop,
          edgeMinX,
          edgeMaxX,
          maxLeft: Math.max(4, chat.width - CAT.w - 4),
          maxTop: Math.max(4, chat.height - CAT.h - 4),
          moved: false
        }
        try { e.currentTarget.setPointerCapture?.(e.pointerId) } catch {}
      },
      onPointerMove: (e) => {
        const d = dragRef.current
        if (!d || d.id !== e.pointerId) return
        const dx = e.clientX - d.px
        const dy = e.clientY - d.py
        if (!d.moved && Math.abs(dx) + Math.abs(dy) > 5) {
          d.moved = true
          setOpen(false)
        }
        if (!d.moved) return
        const vx = e.clientX - d.lastX
        d.lastX = e.clientX
        const tilt = Math.max(-14, Math.min(14, Math.round(vx * 1.25)))
        const nx = Math.min(Math.max(d.baseLeft + d.ox + dx, 4), d.maxLeft) - d.baseLeft
        const ny = Math.min(Math.max(d.baseTop + d.oy + dy, 4), d.maxTop) - d.baseTop
        setDrag({ x: nx, y: ny, tilt })
      },
      onPointerUp: (e) => {
        const d = dragRef.current
        if (!d || d.id !== e.pointerId) return
        dragRef.current = null
        try { e.currentTarget.releasePointerCapture?.(e.pointerId) } catch {}
        if (!d.moved) return
        swallowClick.current = true
        const dx = e.clientX - d.px
        const dy = e.clientY - d.py
        // 松手后只能落在对话框上沿：x 在对话框宽度内，y 回到 0
        const nx = Math.min(Math.max(d.baseLeft + d.ox + dx, d.edgeMinX), d.edgeMaxX) - d.baseLeft
        setDrag(null)
        setSettling(true)
        if (Math.abs(dy) > 10) setLanding(true)
        update({ pos: { x: Math.round(nx), y: 0 } })
      },
      onPointerCancel: () => {
        dragRef.current = null
        setDrag(null)
        setSettling(true)
      },
      onClick: () => {
        if (swallowClick.current) {
          swallowClick.current = false
          return
        }
        setOpen((v) => !v)
        triggerPet(false)
      },
      children: [
        jsx(Cat, { prefs, awake: isAwake, busy: busy && !reading, hop, shy: shy && hop > 0, held: Boolean(drag) }),
        hop > 0 ? jsx('span', { className: 'cp-heart', 'aria-hidden': 'true', children: '♥' }, `h1-${hop}`) : null,
        hop > 0 && purr ? jsx('span', { className: 'cp-heart is-alt', 'aria-hidden': 'true', children: '♥' }, `h2-${hop}`) : null,
        purr ? jsx('span', { className: 'cp-purr', 'aria-hidden': 'true', children: purr.text }, purr.id) : null
      ]
    }),
    showName
      ? jsx('span', {
          className: cn('cp-name', nameOnLeft && 'is-left'),
          style: { left: `${nameX}px`, top: `${catTop + CAT.edge - 16}px` },
          children: prefs.nickname
        })
      : null,
    open
      ? jsxs('div', {
          ref: panelRef,
          role: 'dialog',
          'aria-label': label,
          className: 'cp-panel',
          style: {
            left: `${panelLeft}px`,
            bottom: `${panelBottom}px`,
            width: `${panelW}px`,
            maxHeight: `${panelMaxH}px`
          },
          children: [
            jsxs('div', { className: 'cp-panel-head', children: [
              jsx('strong', { className: 'cp-title', children: 'Hermes Cat' }),
              jsxs('div', { className: 'cp-actions', children: [
                jsx('button', {
                  type: 'button',
                  className: 'cp-iconbtn',
                  title: '摸摸小猫',
                  'aria-label': '摸摸小猫',
                  onClick: () => triggerPet(true),
                  children: '摸摸'
                }),
                hasMoved
                  ? jsx('button', {
                      type: 'button',
                      className: 'cp-iconbtn',
                      title: '回到左上角默认位置',
                      'aria-label': '复位位置',
                      onClick: () => {
                        setSettling(true)
                        update({ pos: { x: 0, y: 0 } })
                      },
                      children: '复位'
                    })
                  : null,
                jsx('button', {
                  type: 'button',
                  className: 'cp-iconbtn',
                  title: '随机搭配',
                  'aria-label': '随机搭配',
                  onClick: () => {
                    setShy(false)
                    update(rollPrefs($prefs.get() || prefs))
                    setHop((v) => v + 1)
                  },
                  children: '随机'
                }),
                jsx('button', {
                  type: 'button',
                  className: 'cp-iconbtn cp-close',
                  title: '关闭',
                  'aria-label': '关闭',
                  onClick: () => setOpen(false),
                  children: '×'
                })
              ] })
            ] }),
            jsxs('div', { className: 'cp-body', children: [
              jsxs('div', { className: 'cp-portrait', children: [
                jsx(Cat, { prefs, awake: true }),
                jsx('input', {
                  className: 'cp-input',
                  value: prefs.nickname,
                  maxLength: NAME_MAX,
                  placeholder: '给小猫起个名字',
                  'aria-label': '昵称',
                  onChange: (e) => update({ nickname: e.target.value })
                })
              ] }),
              jsx(ChoiceRow, { label: '毛色', choices: FURS, value: prefs.fur, swatch: true, onChange: (fur) => update({ fur }) }),
              jsx(ChoiceRow, { label: '眼睛', choices: EYES, value: prefs.eyes, swatch: true, eye: true, onChange: (eyes) => update({ eyes }) }),
              jsx(ChoiceRow, { label: '花纹', choices: PATTERNS, value: prefs.pattern, onChange: (pattern) => update({ pattern }) }),
              jsx(ChoiceRow, { label: '项圈', choices: COLLARS, value: prefs.collar, onChange: (collar) => update({ collar }) })
            ] })
          ]
        })
      : null
  ] })
}

export default {
  id: ID,
  name: 'Hermes Cat',
  description: 'Hermes Cat：趴在输入框上沿的桌面黑猫，平时打盹，左键开衣柜、右键摸摸、醒着时眼神追鼠标，可拎起沿边拖动。',
  register(ctx) {
    $prefs.set(readPrefs(ctx))
    const owner = ensureStyle()
    ctx.onDispose?.(() => {
      if (styleOwner === owner) styleOwner = null
      if (owner.el?.__cpOwner === owner.token && owner.el.isConnected) owner.el.remove()
    })
    ctx.register({
      id: 'pet',
      area: CHAT_OVERLAY_AREA,
      render: () => jsx(PetOverlay, { ctx })
    })
  }
}
