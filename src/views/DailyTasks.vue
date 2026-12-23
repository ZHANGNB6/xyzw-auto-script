<template>
  <div class="daily-tasks-page">
    <div class="page-header">
      <div class="container">
        <div class="header-content">
          <div class="header-left">
            <h1 class="page-title">日常与阵容</h1>
            <span v-if="accountName" class="account-chip">{{ accountName }}</span>
          </div>
          <div class="header-actions">
            <span
              class="glass-pill"
              :class="isConnected ? 'is-online' : 'is-offline'"
            >
              <span class="status-indicator-dot" />
              {{ isConnected ? "已连接" : "未连接" }}
            </span>
            <n-button
              v-if="!isConnected && tokenStore.selectedToken"
              size="small"
              type="primary"
              round
              :loading="connecting"
              @click="connectSelectedToken"
            >
              连接
            </n-button>
          </div>
        </div>
      </div>
    </div>

    <!-- 日常状态卡片组（与游戏功能页「日常」标签一致，基于当前选中账号的真实数据） -->
    <div class="container">
      <div class="daily-grid">
        <TeamFormation
          :applying-lineup-id="applyingLineupId"
          @quick-apply-lineup="handleQuickApplyLineup"
          @save-lineup="handleSaveCurrentLineup"
          @manage-lineups="handleManageLineups"
        />
        <DailyTaskStatus />
        <TowerStatus v-if="isShowTowerStatus" />
        <WeirdTowerStatus />
        <BottleHelperCard />
        <HangUpStatusCard />
      </div>
    </div>

    <!-- 隐藏挂载阵容助手实例，为「日常任务」页的云端阵容按钮提供完整交互与弹窗 -->
    <Unlimitedlineup ref="unlimitedLineupRef" v-show="false" />
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from "vue";
import { useMessage } from "naive-ui";
import { useTokenStore } from "@/stores/tokenStore";
import { gameTokens } from "@/stores/tokenStore";
import TeamFormation from "@/components/Team/TeamFormation.vue";
import DailyTaskStatus from "@/components/Daily/DailyTaskStatus.vue";
import TowerStatus from "@/components/Tower/TowerStatus.vue";
import WeirdTowerStatus from "@/components/Tower/WeirdTowerStatus.vue";
import BottleHelperCard from "@/components/cards/BottleHelperCard.vue";
import HangUpStatusCard from "@/components/cards/HangUpStatusCard.vue";
import Unlimitedlineup from "@/components/cards/Unlimitedlineup.vue";

const message = useMessage();
const tokenStore = useTokenStore();
const connecting = ref(false);
const unlimitedLineupRef = ref(null);
const applyingLineupId = ref("");

const handleQuickApplyLineup = async (lineup) => {
  if (!lineup || applyingLineupId.value) return;
  const key = lineup.id || lineup.name;
  applyingLineupId.value = key;
  try {
    await unlimitedLineupRef.value?.applyLineup(lineup);
  } finally {
    applyingLineupId.value = "";
  }
};

const handleSaveCurrentLineup = async () => {
  if (applyingLineupId.value) return;
  if (!unlimitedLineupRef.value) return;
  await unlimitedLineupRef.value.saveCurrentLineup?.();
};

const handleManageLineups = () => {
  unlimitedLineupRef.value?.openSavedLineupsModal?.();
};

const selectedToken = computed(() => tokenStore.selectedToken);
const accountName = computed(() => selectedToken.value?.name || "");

const isConnected = computed(() => {
  if (!selectedToken.value) return false;
  return (
    tokenStore.getWebSocketStatus(selectedToken.value.id) === "connected"
  );
});

// 咸将塔卡片显示条件（与 GameStatus 一致：高层数后隐藏）
const isShowTowerStatus = computed(() => {
  const tower = tokenStore.gameData?.roleInfo?.role?.tower;
  const floor = Math.floor((tower?.id || 0) / 10) + 1;
  return floor <= 450;
});

// 初始化当前账号的游戏数据（与 GameFeatures 一致）
const initializeGameData = async () => {
  if (!selectedToken.value) return;
  try {
    const tokenId = selectedToken.value.id;
    tokenStore.sendMessage(tokenId, "role_getroleinfo");
    tokenStore.sendMessage(tokenId, "tower_getinfo");
    tokenStore.sendMessage(tokenId, "evotower_getinfo");
    tokenStore.sendMessage(tokenId, "presetteam_getinfo");
    const res = await tokenStore.sendMessageWithPromise(
      tokenId,
      "fight_startlevel",
    );
    tokenStore.setBattleVersion(res?.battleData?.version);
  } catch (error) {
    // 静默处理初始化异常
  }
};

const connectSelectedToken = () => {
  if (!selectedToken.value) {
    message.warning("请先选择一个账号");
    return;
  }
  try {
    connecting.value = true;
    const tokenId = selectedToken.value.id;
    tokenStore.createWebSocketConnection(tokenId, selectedToken.value.token);
    setTimeout(async () => {
      connecting.value = false;
      if (tokenStore.getWebSocketStatus(tokenId) === "connected") {
        message.success("连接成功");
        await initializeGameData();
      }
    }, 2000);
  } catch (error) {
    connecting.value = false;
    console.error("WebSocket连接失败:", error);
    message.error("连接失败");
  }
};

onMounted(() => {
  // 未选择账号时自动选中第一个，避免页面空转
  if (!selectedToken.value && gameTokens.value.length > 0) {
    tokenStore.selectToken(gameTokens.value[0].id);
  }
  // 已选账号但未连接时自动建连，保证卡片拿到真实数据
  if (selectedToken.value) {
    const status = tokenStore.getWebSocketStatus(selectedToken.value.id);
    if (status !== "connected") {
      connectSelectedToken();
    } else {
      initializeGameData();
    }
  }
});
</script>

<style scoped lang="scss">
.daily-tasks-page {
  min-height: calc(100vh - 80px);
  padding-bottom: 36px;
}

.page-header {
  padding: 20px 0 8px;
}

.container {
  max-width: 1280px;
  margin: 0 auto;
  padding: 0 24px;
}

.header-content {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  flex-wrap: wrap;
}

.page-title {
  font-size: 26px;
  font-weight: 700;
  letter-spacing: -0.025em;
  margin: 0;
  color: var(--text-primary);
}

.account-chip {
  padding: 4px 12px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 500;
  background: var(--glass-bg);
  border: var(--glass-border-subtle);
  color: var(--text-secondary);
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

/* Balanced Apple Bento Grid */
.daily-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 18px;
  padding: 16px 0 24px;

  @media (max-width: 1180px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  @media (max-width: 768px) {
    grid-template-columns: minmax(0, 1fr);
    gap: 14px;
    padding: 12px 0 20px;

    > * {
      min-width: 0;
    }
  }
}

@media (max-width: 768px) {
  .container {
    padding: 0 12px;
  }

  .page-header {
    padding: 14px 0 4px;
  }

  .page-title {
    font-size: 22px;
  }
}
</style>
