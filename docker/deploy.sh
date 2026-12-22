#!/usr/bin/env bash
# 此文件也是离线包的入口。包尾是压缩镜像，请用 bash 执行，勿用编辑器重存。
set -euo pipefail
set +x
unset bind_arg port_arg origin_arg proxy_arg offline_arg
payload=source
name=rinova-iconfont
state=/var/lib/rinova-iconfont
label=io.rinova.iconfont.offline
self=${BASH_SOURCE[0]}

usage() {
  cat <<'HELP'
Rinova Iconfont · 接收方使用说明
需要 Linux amd64/arm64、Bash 4.4+、本机 Docker Engine（建议 28+）和常用命令
（flock、sha256sum、tar、awk、grep、tail 等）。运行前通过可信渠道核对包的 SHA-256。
请使用标准 rootful Docker（/var/run/docker.sock）和 GNU coreutils。
离线包无需源码、Git、Node、Python、Compose 或联网。不要将安装包交给不可信的人修改。

  sudo bash ./icons.run                   首装或升级，icons.run 为收到的包
  sudo bash ./icons.run --bind 10.0.0.8 --port 8080  访问 http://10.0.0.8:8080/
  sudo bash docker/deploy.sh              源码部署，另需 Git、Buildx 和联网构建
  sudo bash ./icons.run --restore 备份编号

首次默认只监听 http://127.0.0.1:3000，先用本机浏览器或 SSH 隧道访问 /setup 创建管理员，
再开放指定内网 IPv4 或 HTTPS 代理。请限制访问来源，勿将初始化页面公开到外网。
升级沿用 /data、会话密钥、端口和应用配置。升级前暂停访问，留足备份与镜像空间。
停机备份在 /var/lib/rinova-iconfont/编号，含密钥与业务数据，须私密保存并另做异机备份。
若新版启动失败，不要启动 retired 旧容器。确认服务已停后用 --restore 恢复到新卷。
恢复保留失败卷，备份之后的改动不会自动合并。切勿删除卷或执行 Docker 清理命令。

可选参数（不传沿用原值）
  --bind IPv4  --port 端口       首次默认 127.0.0.1:3000
  --origin https://域名          公共访问源，用 --origin '' 清除
  --trust-proxy true|false       仅在可信代理后启用，首次默认 false
  --offline true|false           外部图库离线模式，首次默认 true，不阻止 AI 出站
  --retry-install                仅重试本工具未完成的首次安装，沿用本机原镜像
  --adopt                        仅接管旧文档的标准手动容器和 rinova-data 卷
                                 接管默认收窄到 127.0.0.1，自定义 Docker 参数不会继承
HELP
}

die() { printf '错误：%s\n' "$*" >&2; exit 1; }
adopt=0
retry=0
restore=
while (( $# )); do
  case "$1" in
    --help|-h) usage; exit 0 ;;
    --retry-install) retry=1; shift; continue ;;
    --adopt) adopt=1; shift; continue ;;
    --bind|--port|--origin|--trust-proxy|--offline|--restore)
      (( $# >= 2 )) || die "$1 缺少值" ;;
    *) die '未知参数，请用 --help 查看说明' ;;
  esac
  case "$1" in
    --bind) bind_arg=$2 ;;
    --port) port_arg=$2 ;;
    --origin) origin_arg=$2 ;;
    --trust-proxy) proxy_arg=$2 ;;
    --offline) offline_arg=$2 ;;
    --restore) restore=$2; [[ $restore =~ ^[0-9]{8}T[0-9]{6}Z-[a-zA-Z0-9]{8}$ ]] || die '无效备份编号' ;;
  esac
  shift 2
done

[[ $(uname -s) == Linux && $EUID == 0 ]] || die '请在 Linux 目标主机用 sudo bash 运行'
(( BASH_VERSINFO[0] * 10 + BASH_VERSINFO[1] >= 44 )) || die '需要 Bash 4.4+'
for tool in docker flock sha256sum tar awk grep tail stat sync mktemp install date sleep cmp cp mv mkdir rm dirname; do
  command -v "$tool" >/dev/null || die "缺少命令 $tool"
done
if (( retry )); then
  [[ -z $restore && $adopt == 0 ]] || die '重试首次安装不能与接管或恢复同时使用'
fi
umask 077
unset DOCKER_CONTEXT DOCKER_TLS_VERIFY DOCKER_CERT_PATH
export DOCKER_HOST=unix:///var/run/docker.sock
[[ ! -L $state ]] || die '拒绝使用符号链接作为状态目录'
if [[ ! -e $state ]]; then install -d -m 700 "$state"; fi
[[ -d $state && $(stat -c '%u:%a' "$state") == 0:700 ]] || die "$state 须由 root 持有且权限为 0700"
exec 9>"$state/deploy.lock"
flock -n 9 || die '另一个部署任务正在运行'
server=$(docker version --format '{{.Server.Os}}/{{.Server.Arch}}')
case "$server" in linux/amd64|linux/arm64) arch=${server#linux/} ;; *) die '仅支持 Linux amd64/arm64' ;; esac
engine=$(docker version --format '{{.Server.Version}}')
if [[ $engine =~ ^([0-9]+) ]] && (( BASH_REMATCH[1] < 28 )); then
  echo '警告：旧版 Docker 的本机端口可能被同网段访问，请升级并确认网络隔离。' >&2
fi
if [[ $payload != source ]]; then
  IFS=: read -r target revision sha <<< "$payload"
  [[ $target == "$arch" && $revision =~ ^[a-f0-9]{40,64}$ && $sha =~ ^[a-f0-9]{64}$ ]] ||
    die "需要匹配 $server 的完整安装包"
fi

temp=$(mktemp -d "$state/.deploy.XXXXXXXX")
token="$(date -u +%Y%m%dT%H%M%SZ)-${temp##*.}"
backup=$state/$token
volume=rinova-data
bind=127.0.0.1
port=3000
old=
candidate=
phase=prepare
declare -A config=([OFFLINE_MODE]=true)
health() {
  local status until_time=$((SECONDS+150))
  while (( SECONDS < until_time )); do
    status=$(docker inspect --type container --format '{{.State.Running}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' "$1") || return 1
    [[ $status != 'true healthy' ]] || return 0
    [[ $status == true* ]] || return 1
    sleep 2
  done
  return 1
}

exclusive() {
  local users
  users=$(docker ps --no-trunc -q --filter "volume=$volume") || return 1
  [[ -z $users || $users == "${1:-}" ]]
}

finish() {
  local code=$?
  trap - EXIT
  trap '' INT TERM HUP
  set +e
  if (( code != 0 )); then
    case "$phase" in
      stopping)
        echo '尚未用新版写卷，尝试恢复原服务。' >&2
        if exclusive "$old" && docker update --restart="$restart" "$old" >/dev/null &&
           docker start "$old" >/dev/null && health "$old"; then
          echo '原容器已恢复健康，升级未完成。' >&2
        else
          echo "原服务未确认恢复，请检查容器 $old 和数据卷 $volume。" >&2
        fi ;;
      starting)
        if [[ -n $candidate ]]; then
          docker update --restart=no "$candidate" >/dev/null
          docker stop -t 90 "$candidate" >/dev/null || echo '请立即核对容器是否仍在写入。' >&2
        fi
        echo "启动未确认成功。保留卷 $volume，检查 docker ps -a 和 docker logs --tail 80 $name。" >&2
        if [[ -n $restore ]]; then
          echo "原备份未覆盖，可排障后再次使用 --restore $restore。" >&2
        elif [[ -f $state/initial/runtime ]]; then
          echo '若为首次安装，排障后用同一入口加 --retry-install 并指定正确地址和端口。' >&2
        elif [[ -n $old ]]; then
          echo "勿启动 retired 旧容器！核对停写后用同一入口加 --restore $token。" >&2
        fi ;;
    esac
  fi
  rm -rf -- "$temp"
  exit "$code"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP

read_config() {
  local item key
  config=()
  while IFS= read -r item; do
    key=${item%%=*}
    case "$key" in
      SESSION_SECRET|SESSION_TTL_HOURS|OFFLINE_MODE|TRUST_PROXY|PUBLIC_ORIGIN|MAX_UPLOAD_MB)
        config[$key]=${item#*=} ;;
    esac
  done < "$1"
}

write_config() {
  local key
  : > "$1"
  for key in "${!config[@]}"; do
    printf '%s=%s\n' "$key" "${config[$key]}" >> "$1"
  done
}

containers=$(docker ps -a --no-trunc --filter "name=^/${name}$" --format '{{.ID}}')
if [[ -n $containers ]]; then
  old=$containers
  [[ $old =~ ^[a-f0-9]{64}$ ]] || die '容器身份不明确'
  info() { docker inspect --type container --format "$1" "$old"; }
  managed=$(info '{{if .Config.Labels}}{{index .Config.Labels "io.rinova.iconfont.offline"}}{{end}}')
  if [[ $managed == 1 ]]; then
    (( adopt == 0 )) || die '已由本脚本管理，请去掉 --adopt'
  else
    [[ $adopt == 1 && -z $restore ]] || die '拒绝更改非本脚本管理的同名容器，标准旧部署可显式 --adopt'
  fi
  mounts=$(info '{{range .Mounts}}{{.Type}}:{{.Name}}:{{.Destination}}:{{.RW}};{{end}}')
  [[ $mounts =~ ^volume:(rinova-data(-restore-[a-zA-Z0-9-]+)?):/data:true\;$ ]] || die '挂载不属于支持的标准部署'
  volume=${BASH_REMATCH[1]}
  [[ $adopt == 0 || $volume == rinova-data ]] || die '旧部署须使用 rinova-data'
  shape=$(info '{{.Config.User}}:{{join .Config.Cmd " "}}:{{.HostConfig.AutoRemove}}:{{.HostConfig.Privileged}}:{{.HostConfig.NetworkMode}}')
  [[ $shape == rinova:node\ apps/server/dist/index.js:false:false:bridge ||
     $shape == rinova:node\ apps/server/dist/index.js:false:false:default ]] || die '容器不是标准部署，拒绝接管'
  mapping=$(info '{{range $k,$v := .HostConfig.PortBindings}}{{range $v}}{{$k}}={{.HostIp}}:{{.HostPort}};{{end}}{{end}}')
  [[ $mapping =~ ^3000/tcp=([0-9.]*):([0-9]+)\;$ ]] || die '非标准端口映射'
  bind=${BASH_REMATCH[1]}
  port=${BASH_REMATCH[2]}
  if (( adopt )); then bind=127.0.0.1; fi
  old_image=$(info '{{.Image}}')
  old_state=$(info '{{.State.Status}}')
  exclusive "$old" || die '卷另有运行中的容器，请先排查'
  if [[ -z $restore && $retry == 0 ]]; then
    [[ $old_state == running && $(info '{{.State.Health.Status}}') == healthy ]] || die '旧容器未通过健康检查，请先排查或恢复'
    info '{{range .Config.Env}}{{printf "%s\x00" .}}{{end}}' > "$temp/env.bin"
    while IFS= read -r -d '' item; do
      [[ $item != *$'\n'* && $item != *$'\r'* ]] || die '不支持多行环境变量'
      printf '%s\n' "$item"
    done < "$temp/env.bin" > "$temp/old.env"
    grep -qx 'DATA_DIR=/data' "$temp/old.env" && grep -qx 'PORT=3000' "$temp/old.env" &&
      grep -qx 'HOST=0.0.0.0' "$temp/old.env" || die '非标准应用路径或端口'
    read_config "$temp/old.env"
    write_config "$temp/previous.env"
    old_bind=$bind
    old_port=$port
  else
    [[ $old_state == exited || $old_state == created || $old_state == dead ]] || die '恢复前须先隔离流量并停止当前容器'
  fi
else
  (( adopt == 0 )) || die '找不到旧容器'
  if [[ -z $restore ]]; then
    ! compgen -G "$state/*/SHA256SUMS" >/dev/null || die '存在备份但原容器缺失，请先核查或恢复'
  fi
fi

if [[ -n $restore ]]; then
  source_dir=$state/$restore
  [[ -f $source_dir/SHA256SUMS ]] || die '备份不存在或未完成'
  (cd "$source_dir" && sha256sum data.tar image.tar app.env runtime > "$temp/recheck")
  cmp -s "$temp/recheck" "$source_dir/SHA256SUMS" || die '备份校验失败，拒绝恢复'
  tar -tf "$source_dir/data.tar" >/dev/null
  read_config "$source_dir/app.env"
  read -r platform image bind port < "$source_dir/runtime"
  [[ $platform == "$server" && $image =~ ^sha256:[a-f0-9]{64}$ ]] || die '备份镜像架构或编号不匹配'
  volume="rinova-data-restore-$token"
elif (( retry )); then
  [[ -f $state/initial/runtime && $volume == rinova-data ]] || die '没有可重试的首次安装'
  read -r first_token image bind port < "$state/initial/runtime"
  [[ $(docker volume inspect --format '{{index .Labels "io.rinova.iconfont.offline"}}' "$volume") == "$first_token" ]] ||
    die '首装卷已改变'
  [[ -z $old || $old_image == "$image" ]] || die '容器与首装镜像不一致'
  read_config "$state/initial/app.env"
fi
bind=${bind_arg-$bind}
port=${port_arg-$port}
[[ $bind =~ ^(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})$ ]] ||
  die '请指定单个 IPv4 地址'
(( BASH_REMATCH[1] > 0 && BASH_REMATCH[1] < 224 && BASH_REMATCH[2] <= 255 &&
   BASH_REMATCH[3] <= 255 && BASH_REMATCH[4] <= 255 )) || die '不能发布到全部网卡或非法 IPv4'
[[ $port =~ ^[1-9][0-9]{0,4}$ ]] && (( port <= 65535 )) || die '端口应为 1–65535'
if [[ -n ${origin_arg+x} ]]; then
  if [[ -z $origin_arg ]]; then
    unset 'config[PUBLIC_ORIGIN]'
  else
    [[ $origin_arg =~ ^https?://[a-zA-Z0-9][a-zA-Z0-9.-]*(:[1-9][0-9]{0,4})?/?$ ]] || die '访问源须为 http(s)://域名或IPv4，可带端口，不含路径'
    origin_port=${BASH_REMATCH[1]#:}
    (( ${origin_port:-1} <= 65535 )) || die '访问源端口无效'
    config[PUBLIC_ORIGIN]=${origin_arg%/}
  fi
fi
if [[ -n ${proxy_arg+x} ]]; then
  [[ $proxy_arg == true || $proxy_arg == false ]] || die '--trust-proxy 参数无效'
  config[TRUST_PROXY]=$proxy_arg
fi
if [[ -n ${offline_arg+x} ]]; then
  [[ $offline_arg == true || $offline_arg == false ]] || die '--offline 参数无效'
  config[OFFLINE_MODE]=$offline_arg
fi
write_config "$temp/app.env"

# 原容器停机之前完成构建/导入及镜像识别。恢复使用备份中的旧镜像。
if (( retry )); then
  echo "重试首次安装，保留原卷并使用本机已有镜像"
elif [[ -n $restore ]]; then
  docker image load -i "$source_dir/image.tar"
else
  if [[ $payload == source ]]; then
    cd "$(dirname "$self")/.."
    source docker/build.sh
    build_rinova_image "$arch"
  else
    line=$(awk '/^__RINOVA_IMAGE__$/ {print NR+1; exit}' "$self")
    [[ -n $line ]] || die '包中没有镜像'
    tail -n "+$line" "$self" > "$temp/image.tar.gz"
    (cd "$temp" && printf '%s  image.tar.gz\n' "$sha" | sha256sum -c -)
    docker image load -i "$temp/image.tar.gz"
    tag="rinova-iconfont:$revision-$arch"
  fi
  image=$(docker image inspect --format '{{.Id}}' "$tag")
  actual=$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image")
  [[ $actual == "$revision" ]] || die '镜像与交付版本不一致'
fi
[[ $(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$image") == "$server" ]] ||
  die '镜像平台与服务器不匹配'

# 辅助容器只使用本机的应用镜像；不授予网络、Docker 套接字或任何宿主目录。
helper() {
  exclusive || die '数据卷正在被其他容器使用'
  docker volume inspect "$volume" >/dev/null
  docker run --rm -i --pull=never --network=none --read-only --log-driver=none \
    --user=0:0 --mount "type=volume,src=$volume,dst=/data,volume-nocopy$1" \
    --entrypoint /bin/sh "$2" -ec "$3"
}

mount="type=volume,src=$volume,dst=/data"
check='test -s /data/db/rinova.db'
if [[ ! ${config[SESSION_SECRET]:-} =~ [^[:space:]] ]]; then
  check+=" && test -s /data/.secret && grep -q '[^[:space:]]' /data/.secret"
fi

if (( retry )); then
  if [[ -n $old ]]; then docker rename "$old" "$name-retired-$token"; fi
  helper '' "$image" 'chown rinova:rinova /data' </dev/null
  mount+=,volume-nocopy
elif [[ -n $restore || -z $old ]]; then
  volumes=$(docker volume ls -q)
  if grep -Fxq "$volume" <<< "$volumes"; then die "发现已有卷 $volume，拒绝接管或覆盖"; fi
  docker volume create --label "$label=$token" "$volume" >/dev/null
  [[ $(docker volume inspect --format '{{index .Labels "io.rinova.iconfont.offline"}}' "$volume") == "$token" ]] ||
    die '新卷归属不明确'
  if [[ -n $restore ]]; then
    echo "恢复到独立卷 $volume，原卷不变"
    helper '' "$image" "umask 000 && tar -C /data -xf - && chown rinova:rinova /data && $check" < "$source_dir/data.tar"
    mount+=,volume-nocopy
    if [[ -n $old ]]; then
      docker update --restart=no "$old" >/dev/null
      docker rename "$old" "$name-retired-$token"
    fi
  else
    mkdir "$state/initial"
    cp "$temp/app.env" "$state/initial/app.env"
    printf '%s %s %s %s\n' "$token" "$image" "$bind" "$port" > "$state/initial/runtime"
  fi
else
  if [[ $adopt == 0 && $image == "$old_image" && $old_bind == "$bind" && $old_port == "$port" ]] &&
     cmp -s "$temp/previous.env" "$temp/app.env"; then
    echo "容器已健康运行且镜像、配置相同，无需重启。http://$bind:$port/"
    exit 0
  fi
  [[ $(docker volume inspect --format '{{.Driver}}{{if .Options}}:custom{{end}}' "$volume") == local ]] ||
    die '只支持普通本地命名卷'
  restart=$(info '{{.HostConfig.RestartPolicy.Name}}')
  restart=${restart:-no}
  [[ $restart == no || $restart == always || $restart == unless-stopped ]] || die '不支持自定义重启策略'
  [[ $(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$old_image") == "$server" ]] ||
    die '旧镜像与宿主架构不同，请单独迁移'
  echo "准备备份至 $backup（内含密钥，请妥善保管）"
  mkdir "$backup"
  docker image save "$old_image" > "$backup/image.tar"
  tar -tf "$backup/image.tar" >/dev/null
  cp "$temp/previous.env" "$backup/app.env"
  printf '%s %s %s %s\n' "$server" "$old_image" "$old_bind" "$old_port" > "$backup/runtime"
  exclusive "$old" || die '卷被其他容器占用'
  phase=stopping
  docker update --restart=no "$old" >/dev/null
  docker stop -t 90 "$old" >/dev/null
  [[ $(info '{{.State.Status}}:{{.State.ExitCode}}') == exited:0 ]] || die '旧程序未正常退出，取消升级'
  helper ',readonly' "$old_image" "$check && exec tar -C /data -cf - ." </dev/null > "$backup/data.tar"
  tar -tf "$backup/data.tar" > "$temp/entries"
  grep -Eq '^(\./)?db/rinova\.db$' "$temp/entries" || die '归档缺少数据库'
  if [[ ! ${config[SESSION_SECRET]:-} =~ [^[:space:]] ]]; then
    grep -Eq '^(\./)?\.secret$' "$temp/entries" || die '归档缺少卷内密钥'
  fi
  (cd "$backup" && sha256sum data.tar image.tar app.env runtime > sums.tmp &&
    sha256sum -c sums.tmp && sync -f . && mv sums.tmp SHA256SUMS && sync -f .)
  echo "停机备份完成。恢复参数 --restore $token"
  mount+=,volume-nocopy
  docker rename "$old" "$name-retired-$token"
fi

phase=starting
exclusive || die '数据卷有其他写入者'
docker volume inspect "$volume" >/dev/null
candidate=$(docker create --pull=never --name "$name" --label "$label=1" --restart=no \
  --stop-timeout=90 --health-interval=5s --health-timeout=4s --health-retries=6 \
  --env-file "$temp/app.env" --mount "$mount" -p "$bind:$port:3000" "$image")
docker start "$candidate" >/dev/null
health "$candidate" || die '容器退出或 150 秒内未通过 /api/health 检查'
docker update --restart=unless-stopped "$candidate" >/dev/null
phase=done
if [[ -d $state/initial ]]; then mv "$state/initial" "$state/installed-$token"; fi
echo "健康检查通过。数据卷 $volume，主机端点 http://$bind:$port/"
echo '首次使用请在可信网络访问 /setup 创建管理员。'
exit 0
