const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { createRequire } = require('node:module')

const desktopDir = process.env.HERMES_DESKTOP || path.join(os.homedir(), '.hermes/hermes-agent/apps/desktop')
const desktop = createRequire(path.join(desktopDir, 'package.json'))
const { JSDOM } = desktop('jsdom')
const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'http://localhost/' })
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
  CustomEvent: dom.window.CustomEvent,
  KeyboardEvent: dom.window.KeyboardEvent,
  requestAnimationFrame: (cb) => setTimeout(() => cb(Date.now()), 0),
  cancelAnimationFrame: (id) => clearTimeout(id)
})
const react = desktop('react')
const { render, fireEvent, cleanup, act } = desktop('@testing-library/react')
const runtime = desktop('react/jsx-runtime')

function makeAtom(initial) {
  let value = initial
  const listeners = new Set()
  return {
    get: () => value,
    set: (next) => {
      value = next
      for (const fn of listeners) fn(value)
    },
    subscribe: (fn) => {
      listeners.add(fn)
      fn(value)
      return () => listeners.delete(fn)
    }
  }
}

const store = new Map()
const activityListeners = new Set()
let overlay = {
  width: 900,
  height: 700,
  composer: { left: 200, top: 620, width: 480 },
  busy: false,
  focused: true,
  landing: false,
  scrolledUp: false,
  sessionId: 's1',
  focusComposer() {},
  onActivity(fn) {
    activityListeners.add(fn)
    return () => activityListeners.delete(fn)
  },
  playTextEffect() {
    return () => {}
  }
}
const emitActivity = (ev) => {
  for (const fn of [...activityListeners]) fn(ev)
}

const sdk = {
  CHAT_OVERLAY_AREA: 'chat.overlay',
  cn: (...parts) => parts.filter(Boolean).join(' '),
  atom: makeAtom,
  useValue: (atom) => {
    const [v, setV] = react.useState(() => atom.get())
    react.useEffect(() => atom.subscribe(setV), [atom])
    return v
  },
  useChatOverlay: () => overlay
}

const pluginPath = process.env.PET_PLUGIN || [path.join(__dirname, '..', 'desktop', 'plugin.js'), path.join(__dirname, '..', 'plugin.js')].find((p) => fs.existsSync(p))
let src = fs.readFileSync(pluginPath, 'utf8')
src = src.replace(/import\s*\{([\s\S]*?)\}\s*from\s*'@hermes\/plugin-sdk'/, (_, names) => `const {${names}} = sdk`)
src = src.replace(/import\s*\{([\s\S]*?)\}\s*from\s*'react'/, (_, names) => `const {${names}} = react`)
src = src.replace(/import\s*\{([\s\S]*?)\}\s*from\s*'react\/jsx-runtime'/, (_, names) => `const {${names}} = runtime`)
src = src.replace(/export default\s*\{/, 'return {')
const plugin = new Function('sdk', 'react', 'runtime', src)(sdk, react, runtime)

const regs = []
const disposers = []
const ctx = {
  storage: {
    get: (k, f) => (store.has(k) ? store.get(k) : f),
    set: (k, v) => store.set(k, v)
  },
  register: (c) => {
    regs.push(c)
    return () => {}
  },
  registerMany: () => {},
  onDispose: (fn) => disposers.push(fn),
  addEventListener: (target, type, fn, opts) => {
    target.addEventListener(type, fn, opts)
    return () => target.removeEventListener(type, fn, opts)
  },
  setTimeout: (fn, ms) => {
    const id = setTimeout(fn, ms)
    return () => clearTimeout(id)
  }
}

plugin.register(ctx)
const reg = regs.find((r) => r.area === 'chat.overlay')
assert.ok(reg, 'registers a chat.overlay contribution')
const Overlay = reg.render

const q = (sel) => dom.window.document.querySelector(sel)
const all = (sel) => Array.from(dom.window.document.querySelectorAll(sel))

test('geometry: cat sits on composer top edge, not inside the input', () => {
  const view = render(runtime.jsx(Overlay, {}))
  const btn = q('.cp-cat')
  assert.ok(btn, 'cat button rendered')
  assert.equal(btn.getAttribute('aria-label'), '打开 Hermes Cat 衣柜')
  assert.equal(btn.style.left, '194px')
  assert.equal(btn.style.top, '570px')
  assert.equal(btn.querySelector('svg.cp-svg') !== null, true)
  // 身体底边正好压在输入框上沿（50px 处），尾巴再垂下去一点
  assert.equal(570 + 50, 620)
  assert.match(q('#hermes-cat-styles').textContent, /width:72px;height:62px/)
  view.unmount()
  cleanup()
})

test('wardrobe: open, prefs persist, random, Esc / outside close', async () => {
  store.clear()
  const view = render(runtime.jsx(Overlay, {}))
  const btn = q('.cp-cat')
  assert.equal(btn.getAttribute('aria-expanded'), 'false')

  fireEvent.click(btn)
  const panel = q('.cp-panel')
  assert.ok(panel, 'wardrobe opens')
  assert.equal(panel.getAttribute('role'), 'dialog')
  assert.equal(btn.getAttribute('aria-expanded'), 'true')

  fireEvent.click(q('[aria-label="毛色：奶油"]'))
  assert.equal(store.get('pet').fur, '#f9eee0')
  assert.equal(q('[aria-label="毛色：奶油"]').getAttribute('aria-pressed'), 'true')
  assert.equal(q('[aria-label="毛色：奶油"]').textContent, '', 'swatches are colour dots without overflow text')
  assert.equal(q('[aria-label="花纹：围兜"]').textContent, '围兜', 'text chips render their label')
  assert.equal(q('[aria-label="项圈：铃铛"]').textContent, '铃铛')

  fireEvent.click(q('[aria-label="眼睛：天蓝"]'))
  assert.equal(store.get('pet').eyes, '#77c6ff')

  const input = q('.cp-input')
  fireEvent.change(input, { target: { value: 'Morning cat' } })
  assert.equal(store.get('pet').nickname, 'Morning cat', 'r/n/t letters survive nickname cleanup')

  const before = store.get('pet')
  fireEvent.click(q('[aria-label="随机搭配"]'))
  const after = store.get('pet')
  assert.notEqual(after.fur, before.fur)
  assert.notEqual(after.eyes, before.eyes)
  assert.notEqual(after.pattern, before.pattern)
  assert.notEqual(after.collar, before.collar)

  fireEvent.keyDown(window, { key: 'Escape' })
  assert.equal(q('.cp-panel'), null, 'Esc closes the wardrobe')

  fireEvent.click(q('.cp-cat'))
  assert.ok(q('.cp-panel'))
  fireEvent.pointerDown(dom.window.document.body)
  assert.equal(q('.cp-panel'), null, 'outside pointerdown closes the wardrobe')

  fireEvent.click(q('.cp-cat'))
  fireEvent.pointerDown(q('.cp-input'))
  assert.ok(q('.cp-panel'), 'pointerdown inside the wardrobe keeps it open')

  view.unmount()
  cleanup()
})

test('wardrobe portrait shares the outfit but has independent SVG paint and pose', () => {
  const view = render(runtime.jsx(Overlay, {}))
  fireEvent.click(q('.cp-cat'))
  assert.ok(q('.cp-cat [data-part="eyes-happy"]'))
  assert.ok(q('.cp-portrait .cp-eyes'), 'eye colour remains visible during the hop')
  const swatches = all('.cp-swatch, .cp-chip')
  assert.equal(swatches.length, 21)
  for (const choice of swatches) {
    fireEvent.click(choice)
    assert.equal(choice.getAttribute('aria-pressed'), 'true')
    const cats = all('.cp-svg')
    assert.equal(cats.length, 2)
    const ids = all('.cp-svg [id]').map(el => el.id)
    assert.equal(new Set(ids).size, ids.length)
    for (const cat of cats) {
      for (const [, id] of cat.outerHTML.matchAll(/url\(#([^)]+)\)/g)) {
        assert.ok(cat.contains(document.getElementById(id)), 'paint stays local to this cat')
      }
      const collar = store.get('pet').collar
      if (collar !== 'none') assert.ok(cat.querySelector('[data-part="collar-' + collar + '"]'))
    }
    const colors = cat => Array.from(cat.querySelectorAll('stop'), el => el.getAttribute('stop-color'))
    assert.deepEqual(colors(cats[0]), colors(cats[1]))
  }
  fireEvent.keyDown(window, { key: 'Escape' })
  assert.equal(all('.cp-svg').length, 1)
  view.unmount()
  cleanup()
})

test('ink coat uses matte shading with no gloss or pink cheek patches', () => {
  store.clear()
  plugin.register(ctx)
  const view = render(runtime.jsx(Overlay, {}))
  const ink = q('.cp-cat [data-coat="ink"]')
  assert.ok(ink)
  assert.equal(ink.querySelector('[id$="-shine"]'), null)
  assert.equal(ink.querySelector('[fill*="-blush"]'), null)
  assert.equal(ink.querySelectorAll('.cp-tail path').length, 2)
  assert.equal(ink.querySelectorAll('.cp-curl path').length, 2)
  for (const stop of ink.querySelectorAll('[id$="-coat"] stop')) {
    const channels = stop.getAttribute('stop-color').slice(1).match(/../g)
    assert.ok(channels.every(c => parseInt(c,16) < 40))
  }
  fireEvent.click(q('.cp-cat'))
  fireEvent.click(q('[aria-label="毛色：橘棕"]'))
  assert.equal(q('.cp-cat [id$="-shine"]'), null)
  assert.equal(store.get('pet').fur, '#e69a50')
  fireEvent.click(q('[aria-label="毛色：夜墨"]'))
  assert.equal(q('[id$="-shine"]'), null)
  assert.equal(store.get('pet').fur, '#1c1b21')
  view.unmount()
  cleanup()
})

test('all six coats keep the ink silhouette across patterns, expressions and dragging', () => {
  // Compare the actual outlines and placements independently of paint and React IDs.
  const shape = (selector) => Array.from(q(selector).querySelectorAll('path, g, ellipse, circle'), el =>
    [el.tagName, ...['d', 'transform', 'style', 'stroke-width', 'cx', 'cy', 'rx', 'ry', 'r'].map(a => el.getAttribute(a))])
  const furs = ['#1c1b21', '#f9eee0', '#e69a50', '#6d5243', '#a496c9', '#858fa4']
  for (const pattern of ['solid', 'tabby', 'bib', 'calico', 'siamese']) {
    let expected
    for (const fur of furs) {
      store.set('pet', { fur, pattern })
      plugin.register(ctx)
      const view = render(runtime.jsx(Overlay, {}))
      const btn = q('.cp-cat')
      const idle = shape('.cp-cat')
      assert.equal(btn.querySelector('[id$="-shine"]'), null)
      assert.equal(btn.querySelector('[fill*="-blush"]'), null)
      fireEvent.click(btn)
      const portrait = shape('.cp-portrait')
      const happy = shape('.cp-cat')
      fireEvent.pointerDown(btn, { button: 0, pointerId: 1, clientX: 200, clientY: 300 })
      fireEvent.pointerMove(btn, { pointerId: 1, clientX: 260, clientY: 340 })
      assert.ok(btn.classList.contains('is-held'))
      const actual = { idle, portrait, happy, held: shape('.cp-cat') }
      if (!expected) expected = actual
      else assert.deepEqual(actual, expected, fur + ' / ' + pattern)
      view.unmount()
      cleanup()
    }
  }
  store.clear()
  plugin.register(ctx)
})

test('sleep sequence pauses for history, input gestures and reduced motion, then cleans up', () => {
  const timers = new Map()
  const originalTimer = ctx.setTimeout
  const originalMedia = window.matchMedia
  const listeners = new Set()
  const motion = {
    matches: false,
    addEventListener: (_, fn) => listeners.add(fn),
    removeEventListener: (_, fn) => listeners.delete(fn)
  }
  ctx.setTimeout = (fn, ms) => {
    timers.set(fn, ms)
    return () => timers.delete(fn)
  }
  window.matchMedia = () => motion
  try {
    const view = render(runtime.jsx(Overlay, {}))
    const pose = () => q('.cp-cat').dataset.pose
    assert.equal(pose(), 'loaf')
    for (const next of ['side','curl','stretch','loaf','side']) {
      assert.equal(timers.size, 1)
      act(() => timers.keys().next().value())
      assert.equal(pose(), next)
    }
    motion.matches = true
    act(() => listeners.forEach(fn => fn()))
    assert.equal(pose(), 'loaf')
    assert.equal(timers.size, 0)
    motion.matches = false
    act(() => listeners.forEach(fn => fn()))
    assert.equal(timers.size, 1)
    overlay = { ...overlay, scrolledUp: true }
    view.rerender(runtime.jsx(Overlay, {}))
    assert.equal(timers.size, 0)
    assert.equal(pose(), undefined)
    overlay = { ...overlay, scrolledUp: false }
    view.rerender(runtime.jsx(Overlay, {}))
    fireEvent.contextMenu(q('.cp-cat'))
    assert.equal(pose(), undefined)
    assert.ok(q('.is-nuzzle'))
    fireEvent.contextMenu(q('.cp-cat'))
    assert.ok(q('.is-shy [data-part="eyes-shy"]'))
    view.unmount()
    assert.equal(listeners.size, 0)
    assert.equal(timers.size, 0)
  } finally {
    cleanup()
    overlay = { ...overlay, scrolledUp: false }
    ctx.setTimeout = originalTimer
    window.matchMedia = originalMedia
  }
})

test('history: tuck at the edge only while reading, never during wardrobe interaction', () => {
  const view = render(runtime.jsx(Overlay, {}))
  const tucked = () => q('.cp-cat').classList.contains('is-tucked')
  assert.equal(tucked(), false)
  overlay = { ...overlay, scrolledUp: true, busy: true }
  view.rerender(runtime.jsx(Overlay, {}))
  assert.ok(tucked())
  assert.equal(q('.cp-zzz'), null)
  fireEvent.click(q('.cp-cat'))
  assert.equal(tucked(), false)
  assert.ok(q('.cp-panel'))
  overlay = { ...overlay, scrolledUp: false, busy: false }
  view.unmount()
  cleanup()
  const bottom = render(runtime.jsx(Overlay, {}))
  assert.equal(tucked(), false)
  bottom.unmount()
  cleanup()
})

test('states: idle sleeps, click wakes with a hop, hover does not, busy sleeps with zzz', async () => {
  overlay = { ...overlay, busy: false }
  const view = render(runtime.jsx(Overlay, {}))
  assert.equal(q('.cp-cat').getAttribute('data-pet-state'), 'idle')
  assert.ok(q('[data-part="eyes-closed"]'))
  assert.equal(q('.cp-eyes'), null)

  fireEvent.mouseEnter(q('.cp-cat'))
  assert.equal(q('.cp-cat').getAttribute('data-pet-state'), 'idle', 'hover keeps it asleep')

  fireEvent.click(q('.cp-cat'))
  assert.equal(q('.cp-cat').getAttribute('data-pet-state'), 'awake')
  assert.ok(q('.cp-cat').classList.contains('is-hop'), 'click triggers the hop animation')
  assert.ok(q('[data-part="eyes-happy"]'), 'click reaction shows happy eyes')
  assert.ok(q('.cp-panel'), 'click also opens the wardrobe')
  await new Promise((resolve) => setTimeout(resolve, 900))
  assert.ok(q('.cp-cat .cp-eyes'), 'after the hop the cat stays awake with open eyes')
  fireEvent.keyDown(window, { key: 'Escape' })
  assert.equal(q('.cp-cat').getAttribute('data-pet-state'), 'awake', 'stays awake shortly after closing')
  view.unmount()
  cleanup()

  overlay = { ...overlay, busy: true }
  const v2 = render(runtime.jsx(Overlay, {}))
  assert.equal(q('.cp-cat').getAttribute('data-pet-state'), 'sleeping')
  assert.ok(q('[data-part="eyes-closed"]'))
  assert.ok(q('.cp-zzz'), 'sleeping while the agent is busy')
  overlay = { ...overlay, busy: false }
  v2.unmount()
  cleanup()
})

test('drag moves the cat, persists position, and does not open the wardrobe', () => {
  store.clear()
  const view = render(runtime.jsx(Overlay, {}))
  const btn = q('.cp-cat')
  fireEvent.pointerDown(btn, { button: 0, pointerId: 1, clientX: 200, clientY: 300 })
  fireEvent.pointerMove(btn, { pointerId: 1, clientX: 260, clientY: 340 })
  assert.equal(q('.cp-cat').getAttribute('data-pet-state'), 'held', 'dragging switches to the picked-up state')
  assert.ok(q('.cp-cat').classList.contains('is-held'))
  assert.equal(all('.cp-cat .cp-leg').length, 4)
  assert.ok(q('[data-part="eyes-held"]'), 'held pose squeezes the eyes')
  fireEvent.pointerUp(btn, { pointerId: 1, clientX: 260, clientY: 340 })
  assert.equal(q('.cp-cat').getAttribute('data-pet-state'), 'idle', 'back to idle after release')
  assert.deepEqual(store.get('pet').pos, { x: 60, y: 0 }, 'drop snaps back onto the composer top edge')
  assert.equal(q('.cp-cat').style.left, '254px')
  assert.equal(q('.cp-cat').style.top, '570px')
  assert.equal(q('.cp-panel'), null)
  fireEvent.click(q('.cp-cat'))
  assert.equal(q('.cp-panel'), null, 'the click that follows a drag is swallowed')

  // 不拖动的一次点击仍然能开关衣柜
  fireEvent.pointerDown(q('.cp-cat'), { button: 0, pointerId: 2, clientX: 254, clientY: 610 })
  fireEvent.pointerUp(q('.cp-cat'), { pointerId: 2, clientX: 254, clientY: 610 })
  fireEvent.click(q('.cp-cat'))
  assert.ok(q('.cp-panel'))
  view.unmount()
  cleanup()
})

test('drop area is limited to the strip above the composer', () => {
  store.clear()
  plugin.register(ctx)
  const view = render(runtime.jsx(Overlay, {}))
  const btn = q('.cp-cat')
  // 往右上远远拖：松手后仍被按回对话框上沿，且横向不超出对话框宽度
  fireEvent.pointerDown(btn, { button: 0, pointerId: 3, clientX: 200, clientY: 300 })
  fireEvent.pointerMove(btn, { pointerId: 3, clientX: 2200, clientY: 20 })
  fireEvent.pointerUp(btn, { pointerId: 3, clientX: 2200, clientY: 20 })
  const maxX = 200 + 480 - 72 + 6 - 194
  assert.deepEqual(store.get('pet').pos, { x: maxX, y: 0 })
  assert.equal(q('.cp-cat').style.left, `${194 + maxX}px`)
  assert.equal(q('.cp-cat').style.top, '570px')
  view.unmount()
  cleanup()
})

test('narrow overlay clamps the wardrobe inside the layer', () => {
  store.clear()
  plugin.register(ctx) // 重置模块级 prefs atom（清掉上一条拖动测试的位置）
  const prev = overlay
  overlay = { ...overlay, width: 240, height: 420, composer: { left: 20, top: 300, width: 200 } }
  const view = render(runtime.jsx(Overlay, {}))
  fireEvent.click(q('.cp-cat'))
  const panel = q('.cp-panel')
  const w = parseFloat(panel.style.width)
  const left = parseFloat(panel.style.left)
  assert.ok(w <= 224, `panel width ${w} fits layer`)
  assert.ok(left >= 8 && left + w <= 240 - 8 + 0.5, `panel left ${left} inside layer`)
  assert.ok(parseFloat(panel.style.maxHeight) <= 300 - 50 - 16 + 0.5)
  view.unmount()
  cleanup()
  overlay = prev
})

test('corrupt storage falls back to defaults without crashing', () => {
  store.set('pet', { nickname: 42, fur: 'red', eyes: null, pattern: 'weird', collar: {} })
  regs.length = 0
  plugin.register(ctx)
  const again = regs.find((r) => r.area === 'chat.overlay')
  const view = render(runtime.jsx(again.render, {}))
  fireEvent.click(q('.cp-cat'))
  assert.equal(q('[aria-label="毛色：夜墨"]').getAttribute('aria-pressed'), 'true')
  assert.equal(q('[aria-label="花纹：围兜"]').getAttribute('aria-pressed'), 'true')
  assert.equal(q('.cp-input').value, '')
  view.unmount()
  cleanup()
})

test('migrates legacy cindy-pet prefs into the hermes-cat namespace once', () => {
  store.clear()
  dom.window.localStorage.clear()
  dom.window.localStorage.setItem(
    'hermes.plugin.cindy-pet.pet',
    JSON.stringify({ nickname: 'Mochi', fur: '#f9eee0', eyes: '#77c6ff', pattern: 'calico', collar: 'bell', pos: { x: 24, y: 0 } })
  )
  regs.length = 0
  plugin.register(ctx)
  const again = regs.find((r) => r.area === 'chat.overlay')
  const view = render(runtime.jsx(again.render, {}))
  assert.deepEqual(store.get('pet'), {
    nickname: 'Mochi',
    fur: '#f9eee0',
    eyes: '#77c6ff',
    pattern: 'calico',
    collar: 'bell',
    pos: { x: 24, y: 0 }
  }, 'legacy prefs copied into the new storage key')
  fireEvent.click(q('.cp-cat'))
  assert.equal(q('[aria-label="毛色：奶油"]').getAttribute('aria-pressed'), 'true')
  assert.equal(q('.cp-input').value, 'Mochi')
  view.unmount()
  cleanup()
  dom.window.localStorage.clear()
})

test('contextmenu pets the cat with purr without opening wardrobe', () => {
  store.clear()
  plugin.register(ctx)
  const view = render(runtime.jsx(Overlay, {}))
  const btn = q('.cp-cat')
  fireEvent.contextMenu(btn)
  assert.equal(q('.cp-panel'), null, 'right-click does not open wardrobe')
  assert.equal(btn.getAttribute('data-pet-state'), 'awake')
  assert.ok(btn.classList.contains('is-hop'))
  assert.ok(q('.cp-purr'), 'right-click shows purr bubble')
  view.unmount()
  cleanup()
})

test('activity: gaze tracks pointer when awake and typing twitches ear while asleep', () => {
  store.clear()
  plugin.register(ctx)
  const view = render(runtime.jsx(Overlay, {}))
  const btn = q('.cp-cat')

  // 睡着时鼠标移动不转动瞳孔
  act(() => emitActivity({ type: 'pointer', x: 600, y: 200 }))
  assert.equal(btn.style.getPropertyValue('--cp-lx'), '0px')

  // 输入文字时轻微抖耳，但不吵醒
  act(() => emitActivity({ type: 'input' }))
  assert.ok(btn.classList.contains('is-twitch'), 'typing triggers subtle ear twitch')
  assert.equal(btn.getAttribute('data-pet-state'), 'idle', 'typing keeps cat asleep')

  // 点醒后视线跟随鼠标，离开后回中
  fireEvent.click(btn)
  act(() => emitActivity({ type: 'pointer', x: 600, y: 200 }))
  assert.ok(parseFloat(btn.style.getPropertyValue('--cp-lx')) > 0, 'awake cat looks toward right pointer')
  assert.ok(parseFloat(btn.style.getPropertyValue('--cp-ly')) < 0, 'awake cat looks toward upper pointer')
  assert.ok(parseFloat(btn.style.getPropertyValue('--cp-look')) > 0)
  const far = parseFloat(btn.style.getPropertyValue('--cp-iris'))
  act(() => emitActivity({ type: 'pointer', x: 219, y: 598 }))
  assert.ok(parseFloat(btn.style.getPropertyValue('--cp-iris')) > far)
  act(() => emitActivity({ type: 'leave' }))
  assert.equal(btn.style.getPropertyValue('--cp-look'), '')
  assert.equal(btn.style.getPropertyValue('--cp-iris'), '')
  assert.equal(btn.style.getPropertyValue('--cp-lx'), '0px')
  assert.equal(btn.style.getPropertyValue('--cp-ly'), '0px')

  view.unmount()
  cleanup()
})

test('nickname flips left near right edge and wardrobe reset restores position', () => {
  store.set('pet', { nickname: '小煤球', fur: '#1c1b21', eyes: '#64dbc4', pattern: 'siamese', collar: 'flower', pos: { x: 400, y: 0 } })
  plugin.register(ctx)
  const view = render(runtime.jsx(Overlay, {}))
  const name = q('.cp-name')
  assert.ok(name, 'nickname renders')
  assert.ok(name.classList.contains('is-left'), 'nickname flips to left side near right edge')

  fireEvent.click(q('.cp-cat'))
  assert.ok(q('[data-part="collar-flower"]'), 'new flower collar renders')
  const resetBtn = q('[aria-label="复位位置"]')
  assert.ok(resetBtn, 'reset button appears when cat was moved')
  fireEvent.click(resetBtn)
  assert.equal(store.get('pet').pos.x, 0, 'reset button restores pos.x to 0')
  assert.equal(q('[aria-label="复位位置"]'), null, 'reset button hides after reset')
  assert.equal(q('.cp-name').classList.contains('is-left'), false, 'nickname returns to right side')

  fireEvent.click(q('[aria-label="摸摸小猫"]'))
  assert.ok(q('.cp-purr'), 'wardrobe pet button shows purr bubble')
  assert.ok(q('.cp-panel'), 'wardrobe stays open after petting inside panel')
  view.unmount()
  cleanup()
})

test('style is injected once, survives older disposer on reload, and removes on latest dispose', () => {
  assert.equal(all('#hermes-cat-styles').length, 1)
  disposers.length = 0
  regs.length = 0
  plugin.register(ctx)
  const firstDisposer = disposers.pop()
  plugin.register(ctx)
  const secondDisposer = disposers.pop()
  assert.equal(all('#hermes-cat-styles').length, 1)
  // 旧实例 dispose 不应删掉新实例正在使用的 style
  firstDisposer()
  assert.equal(all('#hermes-cat-styles').length, 1)
  // 当前活跃实例 dispose 才移除 style
  secondDisposer()
  assert.equal(all('#hermes-cat-styles').length, 0)
})
