import { z } from 'zod';
import type {
  IconSourceItem,
  IconifyCatalogItem,
  IconifyCatalogResponse,
} from './sources.js';

export const SOURCE_ADMIN_ERROR_CODES = {
  SOURCE_NOT_FOUND: 'SOURCE_NOT_FOUND',
  SOURCE_CODE_TAKEN: 'SOURCE_CODE_TAKEN',
  SOURCE_DISABLED: 'SOURCE_DISABLED',
  SOURCE_NOT_SUPPORTED: 'SOURCE_NOT_SUPPORTED',
  SOURCE_INVALID_METADATA: 'SOURCE_INVALID_METADATA',
  SOURCE_INVALID_CONFIG: 'SOURCE_INVALID_CONFIG',
  SOURCE_INVALID_RESPONSE: 'SOURCE_INVALID_RESPONSE',
  SOURCE_UNAVAILABLE: 'SOURCE_UNAVAILABLE',
  SOURCE_TIMEOUT: 'SOURCE_TIMEOUT',
  SOURCE_ICON_NOT_FOUND: 'SOURCE_ICON_NOT_FOUND',
  SOURCE_OFFLINE_UNAVAILABLE: 'SOURCE_OFFLINE_UNAVAILABLE',
  SOURCE_UPLOAD_TOO_LARGE: 'SOURCE_UPLOAD_TOO_LARGE',
  SOURCE_ARCHIVE_UNSAFE: 'SOURCE_ARCHIVE_UNSAFE',
  SOURCE_ARCHIVE_INVALID: 'SOURCE_ARCHIVE_INVALID',
  SOURCE_ICON_INVALID: 'SOURCE_ICON_INVALID',
} as const;

export type SourceAdminErrorCode =
  (typeof SOURCE_ADMIN_ERROR_CODES)[keyof typeof SOURCE_ADMIN_ERROR_CODES];

export const CUSTOM_SOURCE_UPLOAD_FIELD = 'file';

export const customUrlSourceRequestSchema = z.object({
  baseUrl: z
    .string()
    .trim()
    .min(1, '请填写图标库地址')
    .max(2000, '图标库地址不能超过 2000 个字符')
    .refine((value) => {
      try {
        const url = new URL(value);
        return (
          (url.protocol === 'http:' || url.protocol === 'https:') &&
          url.username === '' &&
          url.password === ''
        );
      } catch {
        return false;
      }
    }, '请输入有效的 http 或 https 图标库地址'),
});

export type CustomUrlSourceRequest = z.infer<typeof customUrlSourceRequestSchema>;

export interface AdminSourcesResponse {
  sources: IconSourceItem[];
  teamDefaultSourceIds: string[];
}

export interface AdminSourceResponse {
  source: IconSourceItem;
}

export interface AdminIconifyCatalogItem extends IconifyCatalogItem {
  missingFields: string[];
  canEnable: boolean;
}

export interface AdminIconifyCatalogResponse extends IconifyCatalogResponse {
  items: AdminIconifyCatalogItem[];
}

export interface SourceValidationIssue {
  field?: string;
  file?: string;
  iconKey?: string;
  message: string;
}

export type CustomSourceValidationStage =
  | 'manifest'
  | 'search'
  | 'icon'
  | 'parse'
  | 'sanitize'
  | 'archive';

export interface SourceValidationErrorDetails {
  stage?: CustomSourceValidationStage;
  missingFields?: string[];
  issues?: SourceValidationIssue[];
  reason?: string;
  iconKey?: string;
  file?: string;
  missingFiles?: string[];
  svgCode?: string;
  entry?: string;
  url?: string;
  status?: number;
}

export interface CustomUrlSourceManifest {
  name: string;
  author: string;
  license: string;
  licenseUrl?: string;
  homepageUrl?: string;
  searchEndpoint: string;
  iconEndpoint: string;
  sampleQuery?: string;
  sampleIcon?: string;
}

export interface LocalJsonIconManifestItem {
  key: string;
  name?: string;
  displayName?: string;
  body?: string;
  svg?: string;
  width?: number;
  height?: number;
  viewBox?: string;
  tags?: string[] | string;
  category?: string;
}

export type SourceAuthorField = string | { name: string; url?: string };

export type SourceLicenseField =
  | string
  | { title?: string; name?: string; spdx?: string; url?: string };

export interface LocalJsonRinovaManifest {
  name: string;
  author: SourceAuthorField;
  license: SourceLicenseField;
  licenseUrl?: string;
  homepageUrl?: string;
  icons: LocalJsonIconManifestItem[];
}

export interface LocalZipIconManifestItem {
  key: string;
  file: string;
  displayName?: string;
  width?: number;
  height?: number;
  viewBox?: string;
  tags?: string[] | string;
  category?: string;
}

export interface LocalZipManifest {
  name: string;
  author: SourceAuthorField;
  license: SourceLicenseField;
  licenseUrl?: string;
  homepageUrl?: string;
  icons: LocalZipIconManifestItem[];
}

export interface CustomSourceImportResponse {
  source: IconSourceItem;
}
