<template>
  <div class="dashboard-page">
    <main class="dashboard-main">
      <div class="main-container">
        <!-- Hero -->
        <section class="hero-card">
          <div class="hero-left">
            <img
              :src="tokenStore.selectedToken?.avatar || '/icons/xiaoyugan.png'"
              alt=""
              class="hero-avatar"
            />
            <div class="hero-meta">
              <div class="hero-title-row">
                <h1>{{ tokenStore.selectedToken?.name || "XYZW 云端控制台" }}</h1>
                <span
                  v-if="tokenStore.selectedToken"
                  class="glass-pill"
                  :class="isCurrentOnline ? 'is-online' : 'is-offline'"
                >
                  <span class="status-indicator-dot" />
                  {{ isCurrentOnline ? "在线" : "未连接" }}
                </span>
              </div>
              <span class="hero-date">{{ currentDate }}</span>
            </div>
          </div>
          <div class="hero-actions">
            <n-button
              type="primary"
              round
              size="large"
              @click="router.push('/admin/daily-tasks')"
            >
              日常与阵容
            </n-button>
            <n-button
              round
              size="large"
              @click="router.push('/admin/cloud-tasks')"
            >
              云端任务
            </n-button>
          </div>
        </section>

        <!-- Real Cloud KPI Grid -->
        <section class="kpi-grid">
          <button class="kpi-card" @click="router.push('/tokens')">
            <span class="kpi-icon blue"><n-icon size="20"><PersonCircle /></n-icon></span>
            <span class="kpi-value">{{ tokenCount }}</span>
            <span class="kpi-label">云端账号</span>
          </button>
          <button class="kpi-card" @click="router.push('/admin/cloud-tasks')">
            <span class="kpi-icon indigo"><n-icon size="20"><CloudOutline /></n-icon></span>
            <span class="kpi-value">{{ enabledTaskCount }}/{{ scheduledTasks.length }}</span>
            <span class="kpi-label">运行中任务</span>
          </button>
          <button class="kpi-card" @click="router.push('/admin/daily-tasks')">
            <span class="kpi-icon green"><n-icon size="20"><LayersOutline /></n-icon></span>
            <span class="kpi-value">{{ lineupCount }}</span>
            <span class="kpi-label">云端阵容</span>
          </button>
          <button class="kpi-card" @click="router.push('/admin/PushingLevels')">
            <span class="kpi-icon amber"><n-icon size="20"><FlashOutline /></n-icon></span>
            <span class="kpi-value">{{ connectedCount }}</span>
            <span class="kpi-label">实时连接</span>
          </button>
        </section>

        <!-- Quick Actions -->
        <section class="actions-grid">
          <button
            v-for="item in quickEntries"
            :key="item.key"
            class="entry-card"
            @click="handleEntry(item.key)"
          >
            <span class="entry-icon" :class="item.tone">
              <n-icon size="22"><component :is="item.icon" /></n-icon>
            </span>
            <span class="entry-title">{{ item.title }}</span>
            <n-icon size="16" class="entry-arrow"><ChevronForward /></n-icon>
          </button>
        </section>

        <!-- Cloud Schedules Preview -->
        <section v-if="scheduledTasks.length > 0" class="schedules-card">
          <div class="section-head">
            <h2>云端定时</h2>
            <button class="link-btn" @click="router.push('/admin/cloud-tasks')">
              全部
              <n-icon size="14"><ChevronForward /></n-icon>
            </button>
          </div>
          <div class="schedule-list">
            <div
              v-for="task in previewTasks"
              :key="task.id"
              class="schedule-row"
              @click="router.push('/admin/cloud-tasks')"
            >
              <span
                class="row-dot"
                :class="task.enabled !== false ? 'on' : 'off'"
              />
              <span class="row-name">{{ task.name || task.id }}</span>
              <code class="row-cron">{{ task.cron }}</code>
              <span class="row-next">{{ formatNextRun(task) }}</span>
            </div>
          </div>
        </section>
      </div>
    </main>
  </div>
</template>

<script setup>
import {
  AppsOutline,
  ChevronForward,
  CloudOutline,
  FlashOutline,
  GameControllerOutline,
  LayersOutline,
  PersonCircle,
  SettingsOutline,
  TimeOutline,
  TrendingUpOutline,
} from "@vicons/ionicons5";
import { useMessage } from "naive-ui";
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useRouter } from "vue-router";
import { authApi, scheduledTasksApi } from "@/api/serverApi.js";
import useIndexedDB from "@/hooks/useIndexedDB";
import { useTokenStore } from "@/stores/tokenStore";
import { prepareSingleGameLaunch } from "@/utils/gameLauncher.js";

const router = useRouter();
const message = useMessage();
const tokenStore = useTokenStore();
const { getArrayBuffer } = useIndexedDB();

const scheduledTasks = ref([]);
const lineupCount = ref(0);

const currentDate = computed(() =>
  new Date().toLocaleDateString("zh-CN", {
    month: "long",
    day: "numeric",
    weekday: "short",
  }),
);

const tokenCount = computed(() => (tokenStore.gameTokens || []).length);

const connectedCount = computed(
  () =>
    (tokenStore.gameTokens || []).filter(
      (t) => tokenStore.getWebSocketStatus?.(t.id) === "connected",
    ).length,
);

const isCurrentOnline = computed(() => {
  const id = tokenStore.selectedToken?.id;
  return id ? tokenStore.getWebSocketStatus?.(id) === "connected" : false;
});

const enabledTaskCount = computed(
  () => scheduledTasks.value.filter((t) => t.enabled !== false).length,
);

const previewTasks = computed(() => {
  const enabled = scheduledTasks.value.filter((t) => t.enabled !== false);
  return (enabled.length ? enabled : scheduledTasks.value).slice(0, 6);
});

const quickEntries = [
  { key: "daily", title: "日常与阵容", icon: LayersOutline, tone: "blue" },
  { key: "cloud", title: "云端任务", icon: CloudOutline, tone: "indigo" },
  { key: "push", title: "主线推关", icon: TrendingUpOutline, tone: "amber" },
  { key: "tokens", title: "账号管理", icon: PersonCircle, tone: "green" },
  { key: "features", title: "更多功能", icon: AppsOutline, tone: "slate" },
  { key: "batch", title: "批量日常", icon: TimeOutline, tone: "slate" },
  { key: "game", title: "进入游戏", icon: GameControllerOutline, tone: "blue" },
  { key: "settings", title: "系统设置", icon: SettingsOutline, tone: "slate" },
];

const loadLineupCount = () => {
  const id = tokenStore.selectedToken?.id;
  if (!id) {
    lineupCount.value = 0;
    return;
  }
  try {
    const raw = localStorage.getItem(`saved_lineups_${id}`);
    const parsed = raw ? JSON.parse(raw) : [];
    lineupCount.value = Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    lineupCount.value = 0;
  }
};

const formatNextRun = (task) => {
  if (task.enabled === false) return "已停用";
  if (!task.nextRunAt) return "-";
  const d = new Date(task.nextRunAt);
  if (Number.isNaN(d.getTime())) return "-";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
};

const openGame = async () => {
  try {
    await prepareSingleGameLaunch({
      token: tokenStore.selectedToken,
      getArrayBuffer,
      localStorage,
    });
    await router.push("/game");
  } catch (error) {
    message.error(error.message || "打开游戏失败");
  }
};

const handleEntry = (key) => {
  switch (key) {
    case "daily":
      router.push("/admin/daily-tasks");
      break;
    case "cloud":
      router.push("/admin/cloud-tasks");
      break;
    case "push":
      router.push("/admin/PushingLevels");
      break;
    case "tokens":
      router.push("/tokens");
      break;
    case "features":
      router.push("/admin/game-features");
      break;
    case "batch":
      router.push("/admin/batch-daily-tasks");
      break;
    case "game":
      openGame();
      break;
    case "settings":
      router.push("/admin/profile");
      break;
  }
};

onMounted(async () => {
  window.addEventListener("saved-lineups-updated", loadLineupCount);
  if (!tokenStore.hasTokens) {
    router.push("/tokens");
    return;
  }
  tokenStore.initTokenStore();
  loadLineupCount();

  if (authApi.isLoggedIn()) {
    try {
      const list = await scheduledTasksApi.getAll();
      scheduledTasks.value = Array.isArray(list) ? list : [];
    } catch {
      scheduledTasks.value = [];
    }
  }
});

onUnmounted(() => {
  window.removeEventListener("saved-lineups-updated", loadLineupCount);
});
</script>

<style scoped lang="scss">
.dashboard-page {
  min-height: calc(100vh - 80px);
}

.dashboard-main {
  padding: 20px 24px 36px;
}

.main-container {
  max-width: 1200px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

/* Hero */
.hero-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 26px 28px;
  border-radius: 26px;
  background: var(--glass-bg-strong);
  backdrop-filter: var(--glass-blur-heavy);
  -webkit-backdrop-filter: var(--glass-blur-heavy);
  border: var(--glass-border);
  box-shadow: var(--glass-shadow);
}

.hero-left {
  display: flex;
  align-items: center;
  gap: 18px;
  min-width: 0;
}

.hero-avatar {
  width: 58px;
  height: 58px;
  border-radius: 18px;
  object-fit: cover;
  background: var(--glass-bg-well);
  border: var(--glass-border);
  box-shadow: var(--glass-shadow-sm);
  flex-shrink: 0;
}

.hero-meta {
  min-width: 0;
}

.hero-title-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;

  h1 {
    margin: 0;
    font-size: 24px;
    font-weight: 700;
    letter-spacing: -0.025em;
    color: var(--text-primary);
  }
}

.hero-date {
  display: block;
  margin-top: 4px;
  font-size: 13px;
  color: var(--text-secondary);
}

.hero-actions {
  display: flex;
  gap: 10px;
  flex-shrink: 0;
}

/* KPI Grid */
.kpi-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
}

.kpi-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  padding: 20px 22px;
  border-radius: 22px;
  background: var(--glass-bg);
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
  border: var(--glass-border);
  box-shadow: var(--glass-shadow);
  cursor: pointer;
  text-align: left;
  transition: transform 220ms var(--apple-spring),
    box-shadow 220ms var(--apple-spring),
    background 180ms var(--apple-ease);

  &:hover {
    transform: translateY(-2px);
    background: var(--glass-bg-strong);
    box-shadow: var(--glass-shadow-hover);
  }
}

.kpi-icon {
  width: 36px;
  height: 36px;
  border-radius: 12px;
  display: grid;
  place-items: center;

  &.blue {
    background: rgba(0, 122, 255, 0.14);
    color: #007aff;
  }
  &.indigo {
    background: rgba(88, 86, 214, 0.14);
    color: #5856d6;
  }
  &.green {
    background: rgba(52, 199, 89, 0.15);
    color: #28a745;
  }
  &.amber {
    background: rgba(255, 159, 10, 0.16);
    color: #d97706;
  }
}

.kpi-value {
  font-size: 28px;
  font-weight: 700;
  letter-spacing: -0.03em;
  font-variant-numeric: tabular-nums;
  line-height: 1.1;
  color: var(--text-primary);
}

.kpi-label {
  font-size: 13px;
  font-weight: 500;
  color: var(--text-secondary);
}

/* Quick Entry Grid */
.actions-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
}

.entry-card {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px 18px;
  border-radius: 18px;
  background: var(--glass-bg);
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
  border: var(--glass-border);
  box-shadow: var(--glass-shadow-sm);
  cursor: pointer;
  color: var(--text-primary);
  transition: transform 200ms var(--apple-spring),
    background 180ms var(--apple-ease),
    box-shadow 200ms var(--apple-spring);

  &:hover {
    transform: translateY(-2px);
    background: var(--glass-bg-strong);
    box-shadow: var(--glass-shadow);

    .entry-arrow {
      transform: translateX(2px);
      color: var(--text-primary);
    }
  }
}

.entry-icon {
  width: 40px;
  height: 40px;
  border-radius: 12px;
  display: grid;
  place-items: center;
  flex-shrink: 0;

  &.blue {
    background: rgba(0, 122, 255, 0.13);
    color: #007aff;
  }
  &.indigo {
    background: rgba(88, 86, 214, 0.13);
    color: #5856d6;
  }
  &.green {
    background: rgba(52, 199, 89, 0.14);
    color: #28a745;
  }
  &.amber {
    background: rgba(255, 159, 10, 0.15);
    color: #d97706;
  }
  &.slate {
    background: var(--glass-bg-well);
    color: var(--text-secondary);
  }
}

.entry-title {
  flex: 1;
  text-align: left;
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
}

.entry-arrow {
  color: var(--text-tertiary);
  transition: transform 180ms var(--apple-ease), color 180ms var(--apple-ease);
}

/* Cloud Schedules Preview */
.schedules-card {
  padding: 20px 24px;
  border-radius: 24px;
  background: var(--glass-bg);
  backdrop-filter: var(--glass-blur);
  -webkit-backdrop-filter: var(--glass-blur);
  border: var(--glass-border);
  box-shadow: var(--glass-shadow);
}

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 14px;

  h2 {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
    letter-spacing: -0.015em;
    color: var(--text-primary);
  }
}

.link-btn {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: 13px;
  font-weight: 500;
  color: var(--primary-color);
  cursor: pointer;
}

.schedule-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.schedule-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  border-radius: 14px;
  background: var(--glass-bg-well);
  cursor: pointer;
  transition: background 180ms var(--apple-ease);

  &:hover {
    background: var(--primary-color-light);
  }
}

.row-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;

  &.on {
    background: var(--success-color);
  }
  &.off {
    background: var(--text-tertiary);
  }
}

.row-name {
  flex: 1;
  min-width: 0;
  font-size: 14px;
  font-weight: 500;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row-cron {
  font-size: 12px;
  padding: 2px 8px;
  border-radius: 8px;
  background: var(--glass-bg-subtle);
  color: var(--text-secondary);
  font-variant-numeric: tabular-nums;
}

.row-next {
  font-size: 12px;
  font-weight: 500;
  color: var(--text-secondary);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

@media (max-width: 1024px) {
  .kpi-grid,
  .actions-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 768px) {
  .dashboard-main {
    padding: 14px 12px 24px;
  }

  .hero-card {
    flex-direction: column;
    align-items: flex-start;
    padding: 20px;
  }

  .hero-actions {
    width: 100%;

    :deep(.n-button) {
      flex: 1;
    }
  }

  .kpi-grid {
    gap: 10px;
  }

  .kpi-card {
    padding: 16px;
  }

  .kpi-value {
    font-size: 24px;
  }

  .actions-grid {
    gap: 10px;
  }

  .entry-card {
    padding: 14px;
  }

  .row-cron {
    display: none;
  }
}
</style>
