#!/usr/bin/env bash
# ==============================================================================
# AI观察日报 (AI Observer) 生产环境部署与平滑升级脚本
#
# 用法：
#   ./deploy/deploy.sh            执行完整构建、保存点备份、容器切换与健康终验
#   ./deploy/deploy.sh --status   只读查询当前容器运行态、健康探针与最近部署日志路径
# ==============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
COMPOSE_FILE="${SCRIPT_DIR}/docker-compose.yml"
LOG_DIR="${PROJECT_ROOT}/data/deploy_logs"
mkdir -p "${LOG_DIR}"

TIMESTAMP="$(date '+%Y%m%d_%H%M%S')"
LOG_FILE="${LOG_DIR}/deploy_${TIMESTAMP}.log"
LATEST_LOG_LINK="${LOG_DIR}/latest.log"
CURRENT_STAGE="初始化"

log_info() {
  local msg="[$(date '+%Y-%m-%d %H:%M:%S')] $1"
  echo "${msg}" | tee -a "${LOG_FILE}"
}

show_readonly_status() {
  echo "==================== 只读运行状态查询 ===================="
  echo "项目目录: ${PROJECT_ROOT}"
  if [[ -L "${LATEST_LOG_LINK}" || -f "${LATEST_LOG_LINK}" ]]; then
    echo "最近部署日志: $(cd "${LOG_DIR}" && pwd)/$(readlink "${LATEST_LOG_LINK}" 2>/dev/null || echo "latest.log")"
  else
    echo "最近部署日志: 尚无部署记录（日志目录: ${LOG_DIR}）"
  fi
  echo "--- AI观察日报 关联容器状态 ---"
  docker ps -a --filter "name=ai-observer" --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}" || true
  echo "--- 服务健康探针 (http://127.0.0.1:${APP_PORT:-8787}/api/health) ---"
  if curl -fsS --max-time 4 "http://127.0.0.1:${APP_PORT:-8787}/api/health"; then
    echo ""
    echo "[状态结论] 服务在线且健康探针响应正常。"
  else
    echo "[状态结论] 健康探针未响应，服务尚未启动或正在切换中。"
  fi
  echo "=========================================================="
}

if [[ "${1:-}" == "--status" ]]; then
  if [[ -f "${PROJECT_ROOT}/.env" ]]; then
    set -a
    # shellcheck disable=SC1091
    source "${PROJECT_ROOT}/.env"
    set +a
  fi
  show_readonly_status
  exit 0
fi

ln -sf "$(basename "${LOG_FILE}")" "${LATEST_LOG_LINK}"

on_failure() {
  local exit_code=$?
  echo "" | tee -a "${LOG_FILE}"
  log_info "[失败] 升级流程中断于阶段：「${CURRENT_STAGE}」（退出码: ${exit_code}）"
  log_info "完整部署日志路径：${LOG_FILE}"
  log_info "--- 当前容器实时运行状态 ---"
  docker ps -a --filter "name=ai-observer" --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}" | tee -a "${LOG_FILE}" || true
  log_info "--- 可安全执行的下一步 ---"
  log_info "1. 查看日志定位具体报错：tail -n 60 ${LOG_FILE}"
  log_info "2. 若数据库需回退保存点，备份位于：${PROJECT_ROOT}/data/backups/"
  log_info "3. 只读核查当前运行态：./deploy/deploy.sh --status"
  exit "${exit_code}"
}
trap on_failure ERR

log_info "========== 启动《AI观察日报》部署升级流程 =========="
log_info "部署日志实时写入：${LOG_FILE}"

# ------------------------------------------------------------------------------
# 阶段 1/5：环境、端口与配置文件校验
# ------------------------------------------------------------------------------
CURRENT_STAGE="阶段 1/5：环境与配置预校验"
log_info "[开始] ${CURRENT_STAGE}"

if [[ ! -f "${PROJECT_ROOT}/.env" ]]; then
  log_info "[阻塞] 缺少 ${PROJECT_ROOT}/.env 配置文件。请先复制 .env.example 为 .env 并填入 APP_API_TOKEN 与大模型密钥。"
  exit 1
fi

set -a
# shellcheck disable=SC1091
source "${PROJECT_ROOT}/.env"
set +a

docker compose version >/dev/null
log_info "[完成] ${CURRENT_STAGE}（目标监听端口: ${APP_PORT:-8787}，宿主机其他无关容器保持隔离不动）"

# ------------------------------------------------------------------------------
# 阶段 2/5：建立 SQLite 数据与旧镜像保存点
# ------------------------------------------------------------------------------
CURRENT_STAGE="阶段 2/5：建立数据与镜像保存点"
log_info "[开始] ${CURRENT_STAGE}"

BACKUP_DIR="${PROJECT_ROOT}/data/backups"
mkdir -p "${BACKUP_DIR}"

if [[ -f "${PROJECT_ROOT}/data/observer.db" ]]; then
  cp "${PROJECT_ROOT}/data/observer.db" "${BACKUP_DIR}/observer_${TIMESTAMP}.db"
  log_info "已保存 SQLite 数据库快照 -> ${BACKUP_DIR}/observer_${TIMESTAMP}.db"
else
  log_info "首次部署，尚无存量 observer.db，跳过数据库备份。"
fi

if docker image inspect ai-observer-backend:latest >/dev/null 2>&1; then
  docker tag ai-observer-backend:latest "ai-observer-backend:rollback_${TIMESTAMP}"
  log_info "已标记旧版镜像回滚保存点 -> ai-observer-backend:rollback_${TIMESTAMP}"
fi
log_info "[完成] ${CURRENT_STAGE}"

# ------------------------------------------------------------------------------
# 阶段 3/5：构建后端镜像（带每 10 秒实时状态刷新）
# ------------------------------------------------------------------------------
CURRENT_STAGE="阶段 3/5：构建后端容器镜像"
log_info "[开始] ${CURRENT_STAGE}"
log_info "[正常等待] 正在等待 Docker 构建 ai-observer-backend:latest（安装 WeasyPrint 与中文字体），预计超时 600 秒..."

BUILD_TIMEOUT=600
BUILD_START=$(date +%s)
docker compose -f "${COMPOSE_FILE}" build ai-observer >>"${LOG_FILE}" 2>&1 &
BUILD_PID=$!

while kill -0 "${BUILD_PID}" 2>/dev/null; do
  sleep 10
  if ! kill -0 "${BUILD_PID}" 2>/dev/null; then
    break
  fi
  NOW=$(date +%s)
  ELAPSED=$((NOW - BUILD_START))
  if (( ELAPSED >= BUILD_TIMEOUT )); then
    kill "${BUILD_PID}" 2>/dev/null || true
    log_info "[失败] 镜像构建超过预计超时 ${BUILD_TIMEOUT}s，已终止构建进程。"
    exit 1
  fi
  log_info "[正常等待] 镜像构建进行中，已等待 ${ELAPSED}s / ${BUILD_TIMEOUT}s（详细输出见 ${LOG_FILE}）..."
done

wait "${BUILD_PID}"
log_info "[完成] ${CURRENT_STAGE}"

# ------------------------------------------------------------------------------
# 阶段 4/5：平滑切换容器（明确提示预期状态与恢复责任）
# ------------------------------------------------------------------------------
CURRENT_STAGE="阶段 4/5：切换与启动服务容器组"
log_info "[开始] ${CURRENT_STAGE}"
PROFILE_ARGS=()
if [[ "${WEWE_RSS_BASE_URL:-}" == *"wewe-rss"* ]]; then
  PROFILE_ARGS=(--profile rss-bridge)
  log_info "【操作员须知】检测到已配置本地 rss-bridge 源，即将同步启动 ai-observer-wewe-rss 与 ai-observer-api。"
else
  log_info "【操作员须知】即将自动重建并切换 ai-observer-api 主服务容器（可选 rss-bridge 未启用）。"
fi
log_info "【操作员须知】预期状态：旧容器短暂停止并由本脚本自动拉起新实例；宿主机其他无关业务容器不受触碰。"
log_info "【操作员须知】自动流程仍在运行，请保持当前状态，切勿手动启动或干预脚本正在切换的容器；仅当脚本输出[失败]后才需人工介入。"

docker compose -f "${COMPOSE_FILE}" "${PROFILE_ARGS[@]}" up -d >>"${LOG_FILE}" 2>&1
log_info "[完成] ${CURRENT_STAGE}（容器组已下发启动指令）"

# ------------------------------------------------------------------------------
# 阶段 5/5：HTTP 健康检查与运行态验证（每 10 秒刷新进度）
# ------------------------------------------------------------------------------
CURRENT_STAGE="阶段 5/5：服务健康检查与运行验证"
HEALTH_URL="http://127.0.0.1:${APP_PORT:-8787}/api/health"
HEALTH_TIMEOUT=90
HEALTH_START=$(date +%s)

log_info "[开始] ${CURRENT_STAGE}"
log_info "[正常等待] 等待健康检查端点 ${HEALTH_URL} 返回 HTTP 200，预计超时 ${HEALTH_TIMEOUT} 秒..."

HEALTH_OK=0
while true; do
  if RESP="$(curl -fsS --max-time 4 "${HEALTH_URL}" 2>/dev/null)"; then
    log_info "[完成] 健康检查通过，服务端返回：${RESP}"
    HEALTH_OK=1
    break
  fi

  NOW=$(date +%s)
  ELAPSED=$((NOW - HEALTH_START))
  if (( ELAPSED >= HEALTH_TIMEOUT )); then
    log_info "[失败] 等待 ${HEALTH_URL} 超过 ${HEALTH_TIMEOUT}s 仍未就绪。"
    docker logs --tail 40 ai-observer-api >>"${LOG_FILE}" 2>&1 || true
    exit 1
  fi

  CONTAINER_STATE="$(docker inspect -f '{{.State.Status}}' ai-observer-api 2>/dev/null || echo 'unknown')"
  if [[ "${CONTAINER_STATE}" == "exited" || "${CONTAINER_STATE}" == "dead" ]]; then
    log_info "[阻塞] 容器 ai-observer-api 异常退出（状态: ${CONTAINER_STATE}），打印最近容器日志："
    docker logs --tail 40 ai-observer-api | tee -a "${LOG_FILE}" || true
    exit 1
  fi

  sleep 10
  NOW=$(date +%s)
  ELAPSED=$((NOW - HEALTH_START))
  log_info "[正常等待] 容器状态=${CONTAINER_STATE}，正在等待 FastAPI 初始化完成，已等待 ${ELAPSED}s / ${HEALTH_TIMEOUT}s..."
done

if [[ "${HEALTH_OK}" -eq 1 ]]; then
  log_info "==================== [升级成功] ===================="
  log_info "AI观察日报服务已完成容器切换并通过运行态健康验证。"
  log_info "API 地址: http://<服务器公网IP>:${APP_PORT:-8787}"
  log_info "只读状态查询命令: ./deploy/deploy.sh --status"
  log_info "本次完整部署日志: ${LOG_FILE}"
  log_info "===================================================="
fi
