import {
  appendBezierCurve,
  clip,
  closePath,
  endPath,
  LineCapStyle,
  lineTo,
  moveTo,
  type PDFFont,
  type PDFImage,
  type PDFPage,
  popGraphicsState,
  pushGraphicsState,
  type RGB,
  rgb,
  setCharacterSpacing,
} from 'pdf-lib'

/*
 * Drawing in the design's units: CSS pixels from the top left of an A4 sheet at 96 dpi
 * (794 × 1123), which is 0.75 pt a pixel. Positions can be read straight off the design.
 */

export const PAGE = { width: 794, height: 1123 }
const PT = 0.75

/** Inter's ascent and its content height, as parts of the font size. */
const ASCENT = 0.969
const CONTENT = 1.21

export const colour = (hex: string): RGB =>
  rgb(
    Number.parseInt(hex.slice(1, 3), 16) / 255,
    Number.parseInt(hex.slice(3, 5), 16) / 255,
    Number.parseInt(hex.slice(5, 7), 16) / 255,
  )

export interface TextStyle {
  font: PDFFont
  size: number
  color: RGB
  /** Added between letters, in px. */
  tracking?: number
}

export class Canvas {
  constructor(readonly page: PDFPage) {}

  private y = (top: number) => this.page.getHeight() - top * PT

  widthOf(text: string, { font, size, tracking = 0 }: TextStyle) {
    return font.widthOfTextAtSize(text, size) + tracking * Math.max(0, text.length - 1)
  }

  /** `top` is the top of the line box and `line` its height, as CSS counts them. */
  text(text: string, x: number, top: number, style: TextStyle, line = style.size * CONTENT) {
    this.textAt(text, x, top + (line - style.size * CONTENT) / 2 + style.size * ASCENT, style)
  }

  /** The text's baseline at `baseline`. */
  textAt(text: string, x: number, baseline: number, style: TextStyle) {
    const { font, size, color, tracking = 0 } = style
    this.page.pushOperators(setCharacterSpacing(tracking * PT))
    this.page.drawText(text, { x: x * PT, y: this.y(baseline), size: size * PT, font, color })
    this.page.pushOperators(setCharacterSpacing(0))
  }

  /** Lines that fit `width`, broken between words; a word that is too wide is cut. */
  wrap(text: string, width: number, style: TextStyle): string[] {
    const lines: string[] = []
    let line = ''
    for (let word of text.split(/\s+/).filter(Boolean)) {
      const joined = line ? `${line} ${word}` : word
      if (this.widthOf(joined, style) <= width) {
        line = joined
        continue
      }
      if (line) lines.push(line)
      while (this.widthOf(word, style) > width && word.length > 1) {
        let end = word.length - 1
        while (end > 1 && this.widthOf(word.slice(0, end), style) > width) end -= 1
        lines.push(word.slice(0, end))
        word = word.slice(end)
      }
      line = word
    }
    return line ? [...lines, line] : lines
  }

  private static roundedPath(x: number, y: number, w: number, h: number, r: number) {
    const k = r * 0.5523
    return `M ${x + r} ${y} H ${x + w - r} C ${x + w - r + k} ${y} ${x + w} ${y + r - k} ${x + w} ${y + r} V ${y + h - r} C ${x + w} ${y + h - r + k} ${x + w - r + k} ${y + h} ${x + w - r} ${y + h} H ${x + r} C ${x + r - k} ${y + h} ${x} ${y + h - r + k} ${x} ${y + h - r} V ${y + r} C ${x} ${y + r - k} ${x + r - k} ${y} ${x + r} ${y} Z`
  }

  box(
    x: number,
    top: number,
    width: number,
    height: number,
    radius: number,
    { fill, border, borderWidth = 1 }: { fill?: RGB; border?: RGB; borderWidth?: number },
  ) {
    this.page.drawSvgPath(Canvas.roundedPath(0, 0, width, height, radius), {
      x: x * PT,
      y: this.y(top),
      scale: PT,
      ...(fill ? { color: fill } : {}),
      // `scale` scales the path's own units, the border width among them.
      ...(border ? { borderColor: border, borderWidth } : {}),
    })
  }

  rule(x: number, top: number, width: number, thickness: number, color: RGB) {
    this.page.drawRectangle({
      x: x * PT,
      y: this.y(top + thickness),
      width: width * PT,
      height: thickness * PT,
      color,
    })
  }

  circle(x: number, top: number, radius: number, color: RGB) {
    this.page.drawEllipse({
      x: x * PT,
      y: this.y(top),
      xScale: radius * PT,
      yScale: radius * PT,
      color,
    })
  }

  /** A stroke along an SVG path drawn in a 24 × 24 box, `size` px across. */
  icon(path: string, x: number, top: number, size: number, color: RGB, strokeWidth: number) {
    this.page.drawSvgPath(path, {
      x: x * PT,
      y: this.y(top),
      scale: (size / 24) * PT,
      borderColor: color,
      borderWidth: strokeWidth,
      borderLineCap: LineCapStyle.Round,
    })
  }

  /**
   * A soft ellipse of colour, `alpha` at its centre and nothing at its edge: a radial gradient,
   * made of rings because pdf-lib draws none.
   */
  glow(cx: number, cy: number, rx: number, ry: number, color: RGB, alpha: number) {
    const rings = 36
    for (let i = 0; i < rings; i += 1) {
      const scale = 1 - i / rings
      // The opacity this ring adds so that the stack fades evenly.
      const opacity = 1 - (1 - (alpha * (i + 1)) / rings) / (1 - (alpha * i) / rings)
      this.page.drawEllipse({
        x: cx * PT,
        y: this.y(cy),
        xScale: rx * scale * PT,
        yScale: ry * scale * PT,
        color,
        opacity,
      })
    }
  }

  /** Draws `inside` clipped to a rounded box. */
  clipped(
    x: number,
    top: number,
    width: number,
    height: number,
    radius: number,
    inside: () => void,
  ) {
    const px = (v: number) => v * PT
    const [left, right, high, low] = [px(x), px(x + width), this.y(top), this.y(top + height)]
    const r = px(radius)
    const k = r * 0.4477
    this.page.pushOperators(
      pushGraphicsState(),
      moveTo(left + r, high),
      lineTo(right - r, high),
      appendBezierCurve(right - k, high, right, high - k, right, high - r),
      lineTo(right, low + r),
      appendBezierCurve(right, low + k, right - k, low, right - r, low),
      lineTo(left + r, low),
      appendBezierCurve(left + k, low, left, low + k, left, low + r),
      lineTo(left, high - r),
      appendBezierCurve(left, high - k, left + k, high, left + r, high),
      closePath(),
      clip(),
      endPath(),
    )
    inside()
    this.page.pushOperators(popGraphicsState())
  }

  image(image: PDFImage, x: number, top: number, width: number, height: number) {
    this.page.drawImage(image, {
      x: x * PT,
      y: this.y(top + height),
      width: width * PT,
      height: height * PT,
    })
  }
}
