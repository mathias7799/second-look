/* Colours as OKLab, where equal distances look about equally far apart. Alpha is kept beside, not mixed in. */
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const toGamma = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)
const clamp = (c) => Math.min(1, Math.max(0, c))

/** `{ rgb: [0..1], alpha }`, or null for what is not a fixed colour (`rgb(var(--x))`). */
export function colourOf(text) {
  const value = text.trim().toLowerCase()
  if (value.startsWith('#')) {
    let hex = value.slice(1)
    if (hex.length <= 4) hex = [...hex].map((c) => c + c).join('')
    const parts = hex.match(/../gu)?.map((pair) => parseInt(pair, 16) / 255) ?? []
    return parts.length >= 3 && parts.every(Number.isFinite) ? { rgb: parts.slice(0, 3), alpha: parts[3] ?? 1 } : null
  }
  const call = /^(rgb|hsl|oklch|oklab)a?\(([^()]*)\)$/u.exec(value)
  if (call === null || /var\(|calc\(|[$@{]/u.test(call[2]) || /from\s/u.test(call[2])) return null
  const words = call[2].split(/[\s,/]+/u).filter(Boolean)
  const number = (word, whole = 1) => (word === 'none' ? 0 : word.endsWith('%') ? (parseFloat(word) / 100) * whole : parseFloat(word))
  const alpha = words[3] === undefined ? 1 : number(words[3])
  if (words.length < 3 || !words.slice(0, 3).every((word) => Number.isFinite(number(word)))) return null
  if (call[1] === 'rgb') return { rgb: words.slice(0, 3).map((word) => clamp(number(word, 255) / 255)), alpha }
  if (call[1] === 'hsl') {
    const [h, s, l] = [parseFloat(words[0]), parseFloat(words[1]) / 100, parseFloat(words[2]) / 100]
    const at = (n) => { const k = (n + h / 30) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)) }
    return { rgb: [at(0), at(8), at(4)].map(clamp), alpha }
  }
  const L = number(words[0])
  const [a, b] = call[1] === 'oklch' ? [number(words[1], 0.4) * Math.cos((parseFloat(words[2]) * Math.PI) / 180), number(words[1], 0.4) * Math.sin((parseFloat(words[2]) * Math.PI) / 180)] : [number(words[1], 0.4), number(words[2], 0.4)]
  const [l, m, s] = [L + 0.3963377774 * a + 0.2158037573 * b, L - 0.1055613458 * a - 0.0638541728 * b, L - 0.0894841775 * a - 1.291485548 * b].map((x) => x ** 3)
  return { rgb: [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map((c) => clamp(toGamma(Math.max(0, c)))), alpha }
}

export function hexOf({ rgb, alpha }) {
  const two = (c) => Math.round(clamp(c) * 255).toString(16).padStart(2, '0')
  return `#${rgb.map(two).join('')}${alpha < 1 ? two(alpha) : ''}`
}

const lab = ({ rgb }) => {
  const [r, g, b] = rgb.map(toLinear)
  const [l, m, s] = [0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b].map(Math.cbrt)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
}

/** How far apart two colours look, about 2 being the least most people can see side by side. See-through ones only match their like. */
export function difference(a, b) {
  const [x, y] = [lab(a), lab(b)]
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) * 100 + Math.abs(a.alpha - b.alpha) * 100
}

/** WCAG contrast of two solid colours. */
export function contrast(a, b) {
  const bright = ({ rgb }) => { const [r, g, bl] = rgb.map(toLinear); return 0.2126 * r + 0.7152 * g + 0.0722 * bl }
  const [hi, lo] = [bright(a), bright(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
