#!/usr/bin/env bash
# 在 Mac 或 Linux 构建单架构离线包。源码部署也使用同一份构建上下文。
set -euo pipefail

build_rinova_image() {
  local arch=$1 file list
  local -a inputs
  command -v git >/dev/null || { echo '源码构建需要 Git' >&2; exit 1; }
  docker buildx version >/dev/null
  revision=$(git rev-parse --verify HEAD)
  tag="rinova-iconfont:$revision-$arch"
  inputs=(.dockerignore docker/Dockerfile LICENSE package.json pnpm-workspace.yaml
          pnpm-lock.yaml tsconfig.base.json test/unit/package.json test/e2e/package.json
          apps/web/index.html apps/web/vite.config.ts packages/shared/src/dict/zh-icon-dict.json
          apps/server/src/modules/ai/model-specs.json apps/web/src/assets/avatar-sheet.png
          apps/web/public/favicon.ico apps/web/public/fonts/greeting.woff2
          apps/web/public/fonts/Bricolage-OFL.txt)
  list=$(git ls-tree -r --name-only "$revision" -- apps packages)
  while IFS= read -r file; do
    case "$file" in
      *.test.ts|*.spec.ts|*/data/*|*/node_modules/*|*/dist/*|*/.*) continue ;;
    esac
    # 只收录目录内的服务商 SVG，名称可能包含点号（如 wafer.ai）。
    if [[ $file =~ ^apps/web/public/provider-logos/[a-zA-Z0-9_][a-zA-Z0-9_.-]*\.svg$ ||
          $file =~ ^(apps/(web|server)|packages/(shared|svg-engine|font-compiler))/(package\.json|tsconfig\.json|src/([a-zA-Z0-9_-]+/)*[a-zA-Z0-9_.-]+\.(ts|vue|css))$ ||
          $file =~ ^apps/server/drizzle/([0-9]+_[a-zA-Z0-9_]+\.sql|meta/[a-zA-Z0-9_]+\.json)$ ]]; then
      inputs+=("$file")
    fi
  done <<< "$list"
  echo "构建 linux/${arch}，仅使用 Git HEAD ${revision}，忽略未提交内容"
  git archive --format=tar "$revision" -- "${inputs[@]}" |
    docker buildx build --platform "linux/$arch" --load --provenance=false \
      --label "org.opencontainers.image.revision=$revision" -f docker/Dockerfile -t "$tag" -
  [[ $(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$tag") == "linux/$arch" ]] ||
    { echo '构建结果架构不匹配' >&2; exit 1; }
}

pack_rinova() {
  local arch=${1:-} out sha
  case "$arch" in amd64|arm64) ;; *) echo '用法：bash docker/build.sh amd64|arm64' >&2; exit 2 ;; esac
  cd "$(dirname "${BASH_SOURCE[0]}")/.."
  umask 077
  export COPYFILE_DISABLE=1
  for tool in docker shasum sed gzip awk grep mktemp; do
    command -v "$tool" >/dev/null || { echo "制包缺少 $tool" >&2; exit 1; }
  done
  mkdir -p dist/offline
  work=$(mktemp -d dist/offline/.pack.XXXXXXXX)
  trap 'rm -rf -- "$work"' EXIT
  build_rinova_image "$arch"
  out="dist/offline/rinova-iconfont-${revision:0:12}-linux-$arch.run"
  [[ ! -e $out ]] || { echo "$out 已存在，请先移走旧包" >&2; exit 1; }
  docker image save "$tag" | gzip -1 > "$work/image.tar.gz"
  sha=$(shasum -a 256 "$work/image.tar.gz" | awk '{print $1}')
  git show "$revision:docker/deploy.sh" |
    sed "s/^payload=source$/payload=$arch:$revision:$sha/" > "$work/installer"
  grep -q "^payload=$arch:$revision:$sha$" "$work/installer"
  printf '\n__RINOVA_IMAGE__\n' >> "$work/installer"
  cat "$work/image.tar.gz" >> "$work/installer"
  mv "$work/installer" "$out"
  echo '交付下列单文件，另通过可信渠道传递 SHA-256：'
  shasum -a 256 "$out"
}

if [[ ${BASH_SOURCE[0]} == "$0" ]]; then
  pack_rinova "$@"
fi
