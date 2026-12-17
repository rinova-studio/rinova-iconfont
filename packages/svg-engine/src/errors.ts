export type SvgErrorCode =
  | 'SVG_PARSE_ERROR'
  | 'MULTIPLE_SVGS_NOT_ALLOWED'
  | 'UNSAFE_SVG_CONTENT'
  | 'EMPTY_SVG_CANVAS';

export class SvgEngineError extends Error {
  readonly code: SvgErrorCode;

  constructor(code: SvgErrorCode, message: string) {
    super(message);
    this.name = 'SvgEngineError';
    this.code = code;
  }
}
