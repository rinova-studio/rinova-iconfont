import { APP_VERSION, ERROR_CODES } from '@rinova/shared';
import type { FastifyInstance } from 'fastify';
import { AppError } from '../../errors.js';
import { requireAuthUser } from '../../plugins/auth-guard.js';
import type { McpService } from './service.js';

export interface McpRoutesOptions {
  mcpService: McpService;
}

const MCP_TOOLS = [
  {
    name: 'list_libraries',
    description: '列出当前用户有权访问且已发布的图标库（仅包含已发布版本，不泄露纯草稿项目）。',
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: '按库名、库标识或简介过滤' },
        status: {
          type: 'string',
          enum: ['all', 'active', 'archived'],
          description: '归档状态筛选，默认 all',
        },
        page: { type: 'integer', minimum: 1, default: 1 },
        pageSize: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
      },
    },
  },
  {
    name: 'list_releases',
    description: '按发布记录从新到旧分页查询指定图标库的正式发布版本列表。',
    inputSchema: {
      type: 'object',
      required: ['library'],
      properties: {
        library: { type: 'string', description: '图标库 ID 或英文标识 slug' },
        page: { type: 'integer', minimum: 1, default: 1 },
        pageSize: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
      },
    },
  },
  {
    name: 'get_release',
    description: '获取指定图标库与发布版本的字体配置、接入示例、增删改变更、失效引用与比较基准。',
    inputSchema: {
      type: 'object',
      required: ['library', 'version'],
      properties: {
        library: { type: 'string', description: '图标库 ID 或英文标识 slug' },
        version: { type: 'string', description: '发布版本 ID 或版本号（如 1.0.0 或 v1.0.0）' },
      },
    },
  },
  {
    name: 'search_icons',
    description: '跨已发布库或指定库/指定历史版本搜索图标（支持名称、标识、关键词或 Unicode）。',
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: '搜索关键词或 Unicode（指定 library 时可省略以分页浏览）' },
        library: { type: 'string', description: '限定图标库 ID 或 slug' },
        version: { type: 'string', description: '指定历史版本（必须同时指定 library）' },
        status: { type: 'string', enum: ['all', 'active', 'archived'], default: 'all' },
        page: { type: 'integer', minimum: 1, default: 1 },
        pageSize: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
      },
    },
  },
  {
    name: 'get_icons',
    description: '批量获取指定图标库与确切版本中的一枚或多枚图标 SVG、来源许可与引用方式。',
    inputSchema: {
      type: 'object',
      required: ['library', 'version', 'icons'],
      properties: {
        library: { type: 'string', description: '图标库 ID 或 slug' },
        version: { type: 'string', description: '确切版本 ID 或版本号' },
        icons: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          maxItems: 50,
          description: '图标 slug 或 releaseIconId 列表',
        },
        variant: {
          type: 'string',
          enum: ['adjusted', 'original'],
          default: 'adjusted',
          description: '默认返回版本调整后的 SVG，可选 original 获取原图',
        },
      },
    },
  },
  {
    name: 'download_release',
    description: '获取指定图标库与确切版本的冻结 ZIP 资源包信息、SHA-256 校验值与鉴权下载路径。',
    inputSchema: {
      type: 'object',
      required: ['library', 'version'],
      properties: {
        library: { type: 'string', description: '图标库 ID 或 slug' },
        version: { type: 'string', description: '确切版本 ID 或版本号' },
        includeBase64: {
          type: 'boolean',
          default: false,
          description: '是否在返回中附带 Base64 编码的 ZIP 内容（≤10MB）',
        },
      },
    },
  },
] as const;

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

function jsonRpcError(id: string | number | null | undefined, code: number, message: string, data?: unknown) {
  return {
    jsonrpc: '2.0',
    id: id ?? null,
    error: {
      code,
      message,
      ...(data !== undefined ? { data } : {}),
    },
  };
}

function jsonRpcResult(id: string | number | null | undefined, result: unknown) {
  return {
    jsonrpc: '2.0',
    id: id ?? null,
    result,
  };
}

export async function mcpRoutes(app: FastifyInstance, options: McpRoutesOptions): Promise<void> {
  const { mcpService } = options;

  app.get('/api/mcp', async (request) => {
    requireAuthUser(request);
    return {
      name: 'rinova-iconfont',
      version: APP_VERSION,
      protocol: 'mcp-jsonrpc-2.0',
      readOnly: true,
      tools: MCP_TOOLS.map((t) => t.name),
    };
  });

  app.post('/api/mcp', async (request, reply) => {
    requireAuthUser(request);

    const body = request.body as JsonRpcRequest | null;
    if (!body || typeof body !== 'object' || body.jsonrpc !== '2.0' || typeof body.method !== 'string') {
      return reply.code(400).send(jsonRpcError(null, -32600, '无效的 JSON-RPC 2.0 请求'));
    }

    const { id, method, params } = body;

    if (method === 'notifications/initialized') {
      return reply.code(202).send();
    }

    if (method === 'ping') {
      return jsonRpcResult(id, {});
    }

    if (method === 'initialize') {
      return jsonRpcResult(id, {
        protocolVersion: '2025-03-26',
        capabilities: {
          tools: {},
        },
        serverInfo: {
          name: 'rinova-iconfont',
          version: APP_VERSION,
        },
      });
    }

    if (method === 'tools/list') {
      return jsonRpcResult(id, { tools: MCP_TOOLS });
    }

    if (method === 'tools/call') {
      const toolName = typeof params?.name === 'string' ? params.name : '';
      const toolArgs = params?.arguments ?? {};
      const requestOrigin = request.headers.host
        ? `${request.protocol}://${request.headers.host}`
        : null;

      try {
        let data: unknown;
        switch (toolName) {
          case 'list_libraries':
            data = mcpService.listLibraries(toolArgs);
            break;
          case 'list_releases':
            data = mcpService.listReleases(toolArgs);
            break;
          case 'get_release':
            data = mcpService.getRelease(toolArgs);
            break;
          case 'search_icons':
            data = mcpService.searchIcons(toolArgs);
            break;
          case 'get_icons':
            data = mcpService.getIcons(toolArgs);
            break;
          case 'download_release':
            data = mcpService.downloadRelease(toolArgs, requestOrigin);
            break;
          default:
            return jsonRpcError(id, -32602, `未知的 MCP 工具「${toolName}」`);
        }

        return jsonRpcResult(id, {
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
          structuredContent: data,
          isError: false,
        });
      } catch (err) {
        const errorCode = err instanceof AppError ? err.code : ERROR_CODES.INTERNAL_ERROR;
        const message = err instanceof AppError ? err.message : '执行 MCP 工具失败';
        return jsonRpcResult(id, {
          content: [
            {
              type: 'text',
              text: JSON.stringify({ error: { code: errorCode, message } }),
            },
          ],
          isError: true,
        });
      }
    }

    return jsonRpcError(id, -32601, `不支持的 MCP 方法「${method}」`);
  });
}
