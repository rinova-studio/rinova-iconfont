export { SvgEngineError, sanitizeSvg } from './sanitize.js';
export type { SanitizeResult, SvgErrorCode } from './sanitize.js';
export { canonicalizeSvg, computeGraphicHash } from './fingerprint.js';
export {
  analyzeSvgColors,
  convertToMonochrome,
  detectMulticolor,
} from './color.js';
export type { SvgColorAnalysis } from './color.js';
export { applyTransformToSvg } from './transform-svg.js';
export { SvgOutlineError, initStrokeOutline, outlineStrokes, outlineWithEngine } from './stroke-outline.js';
