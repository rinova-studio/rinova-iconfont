import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

describe('Docker 构建上下文', () => {
  it('从 HEAD 归档前后端资源，不带本地配置、业务数据或测试源码', () => {
    // 只替换 Docker 命令，直接读取 buildx 实际收到的 tar 流。
    const output = execFileSync('bash', ['-c', `
      source docker/build.sh
      docker() {
        case "$1 $2" in
          "buildx version") return 0 ;;
          "buildx build") tar -tf - ;;
          "image inspect") echo linux/arm64 ;;
          *) return 1 ;;
        esac
      }
      build_rinova_image arm64
    `], { encoding: 'utf8' });
    const files = output.split('\n').slice(1).filter(path => path && !path.endsWith('/'));
    const publicFiles = execFileSync('git', ['ls-tree', '-r', '--name-only', 'HEAD', '--', 'apps/web/public'], {
      encoding: 'utf8',
    }).trim().split('\n');
    expect(files.filter(path => path.startsWith('apps/web/public/'))).toEqual(publicFiles);
    expect(files).toEqual(expect.arrayContaining([
      'apps/web/src/assets/avatar-sheet.png',
      'apps/web/public/favicon.ico',
      'apps/web/public/fonts/greeting.woff2',
      'apps/web/public/fonts/Bricolage-OFL.txt',
      'apps/web/public/provider-logos/wafer.ai.svg',
      'apps/server/src/modules/ai/model-specs.json',
      'packages/shared/src/dict/zh-icon-dict.json',
    ]));
    expect(files.filter(path => /(^|\/)(data|node_modules|dist|\.env[^/]*|\.secret)(\/|$)|\.(key|pem|sqlite|db|test\.ts|spec\.ts)$/.test(path))).toEqual([]);
  });
});
