export type FontCompilerErrorCode =
  | 'INVALID_INPUT'
  | 'INVALID_FONT_CONFIG'
  | 'ICON_COMPILE_FAILED'
  | 'FONT_BUILD_FAILED'
  | 'ZIP_BUILD_FAILED';

export interface FontCompileIconFailure {
  iconId: string;
  slug: string;
  reason: string;
}

export class FontCompilerError extends Error {
  readonly code: FontCompilerErrorCode;
  readonly failures: FontCompileIconFailure[];

  constructor(
    code: FontCompilerErrorCode,
    message: string,
    failures: FontCompileIconFailure[] = [],
  ) {
    super(message);
    this.name = 'FontCompilerError';
    this.code = code;
    this.failures = failures;
  }
}
