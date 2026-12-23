<template>
  <n-config-provider :theme="naiveTheme" :theme-overrides="themeOverrides">
    <n-message-provider>
      <n-loading-bar-provider>
        <n-notification-provider>
          <n-dialog-provider>
            <div id="app">
              <ErrorBoundary>
                <router-view />
              </ErrorBoundary>
              <GameWorkspace v-if="gameWorkspaceMounted" v-show="gameWorkspaceActive" :workspace-active="gameWorkspaceActive" />
              <GlobalLoading />
              <BackToTop />
              <SuccessAnimation
                :visible="showSuccess"
                :message="successMessage"
                @complete="showSuccess = false"
              />
              <CommandPalette ref="commandPaletteRef" />
              <DebugPanel v-if="isNativePlatform()" />
            </div>
          </n-dialog-provider>
        </n-notification-provider>
      </n-loading-bar-provider>
    </n-message-provider>
  </n-config-provider>
</template>

<script setup>
import { darkTheme } from "naive-ui";
import { computed, defineAsyncComponent, onMounted, onUnmounted, provide, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { resetHydrationState } from "@/utils/cloudSync.js";
import BackToTop from "@/components/Common/BackToTop.vue";
import CommandPalette from "@/components/Common/CommandPalette.vue";
import ErrorBoundary from "@/components/Common/ErrorBoundary.vue";
import GlobalLoading from "@/components/Common/GlobalLoading.vue";
import SuccessAnimation from "@/components/Common/SuccessAnimation.vue";
import DebugPanel from "@/components/DebugPanel.vue";
import { useCompactMode } from "@/composables/useCompactMode";
import { useTheme } from "@/composables/useTheme";
import { initCapacitor, isNativePlatform } from "@/utils/capacitor";
import { initUpdateChecker } from "@/utils/updateChecker";

const route = useRoute();
const router = useRouter();
const GameWorkspace = defineAsyncComponent(() => import("@/views/GameMultiPlayer.vue"));
const gameWorkspaceActive = computed(() => route.name === "GameMultiPlayer");
const gameWorkspaceMounted = ref(false);
watch(gameWorkspaceActive, (active) => {
  if (active) gameWorkspaceMounted.value = true;
}, { immediate: true });

const { isDark, initTheme, setupSystemThemeListener, updateReactiveState } =
  useTheme();

// 移动端自动启用紧凑模式（≤768px），桌面端按 ThemeSettings 手动设置；
// 裁决逻辑统一在 useCompactMode 中，ThemeSettings 的开关也走它，避免互相覆盖
useCompactMode();

// 成功动画
const showSuccess = ref(false);
const successMessage = ref('操作成功');

const showSuccessAnimation = (message = '操作成功') => {
  successMessage.value = message;
  showSuccess.value = true;
};

// 命令面板
const commandPaletteRef = ref(null);

const openCommandPalette = () => {
  commandPaletteRef.value?.open();
};

// 提供给全局使用
provide('showSuccessAnimation', showSuccessAnimation);
provide('openCommandPalette', openCommandPalette);

const primaryTextColor = (color) => {
  const rgb = color.match(/[a-f\d]{2}/gi)?.map((part) => Number.parseInt(part, 16) / 255) || [0, 0, 0];
  const linear = rgb.map((part) => part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4);
  const luminance = linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
  return luminance > 0.179 ? '#000000' : '#ffffff';
};
const accentPalette = ref({ primary: '', hover: '', pressed: '' });
let accentObserver;
const refreshAccentPalette = () => {
  const style = getComputedStyle(document.documentElement);
  // Arco owns body-level variables, so use distinct root tokens and body aliases.
  const channels = (color) => (color.match(/[a-f\d]{2}/gi) || []).map((part) => Number.parseInt(part, 16));
  const dark = document.documentElement.classList.contains('dark') || document.documentElement.dataset.theme === 'dark';
  if (dark) document.body.setAttribute('arco-theme', 'dark');
  else document.body.removeAttribute('arco-theme');
  const primary = style.getPropertyValue('--primary-color').trim();
  const surface = channels(style.getPropertyValue('--bg-primary').trim());
  for (let step = 1; step <= 10; step++) {
    const token = ({ 5: '--primary-color-hover', 6: '--primary-color', 7: '--primary-color-pressed' })[step];
    let rgb = channels(style.getPropertyValue(token || `--color-primary-${[50, 100, 200, 300, 400, 500, 600, 700, 800, 900][step - 1]}`).trim());
    if (dark && step <= 4) {
      const opacity = [0.08, 0.12, 0.18, 0.24][step - 1];
      rgb = channels(primary).map((value, index) => Math.round(value * opacity + surface[index] * (1 - opacity)));
    }
    document.documentElement.style.setProperty(`--accent-arco-${step}`, rgb.join(', '));
    document.documentElement.style.setProperty(`--primary-${step}`, rgb.join(', '));
  }
  accentPalette.value = {
    primary: style.getPropertyValue('--primary-color').trim(),
    hover: style.getPropertyValue('--primary-color-hover').trim(),
    pressed: style.getPropertyValue('--primary-color-pressed').trim(),
  };
  for (const [state, color] of Object.entries(accentPalette.value)) {
    document.documentElement.style.setProperty(`--accent-on-${state}`, primaryTextColor(color));
  }
};
refreshAccentPalette();

// Naive UI 主题
const naiveTheme = computed(() => {
  return isDark.value ? darkTheme : null;
});

// Naive UI 主题覆盖：只保留 common 全局项，组件级配色交给 darkTheme 默认值
// （common 的 textColor1~3 / bodyColor / cardColor 等会被绝大多数组件继承）
const themeOverrides = computed(() => {
  const isDarkMode = isDark.value;
  return {
    common: {
      primaryColor: accentPalette.value.primary || (isDarkMode ? '#0A84FF' : '#007AFF'),
      primaryColorHover: accentPalette.value.hover || (isDarkMode ? '#3399FF' : '#0066D6'),
      primaryColorPressed: accentPalette.value.pressed || '#0052AD',
      primaryColorSuppl: accentPalette.value.hover || (isDarkMode ? '#3399FF' : '#0066D6'),
      borderRadius: '14px',
      borderRadiusSmall: '10px',
      fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, sans-serif',
      fontSize: '14px',
      lineHeight: '1.5',
      cubicBezierEaseInOut: 'cubic-bezier(0.25, 0.1, 0.25, 1)',
      cubicBezierEaseOut: 'cubic-bezier(0.16, 1, 0.3, 1)',
      successColor: '#34C759',
      successColorHover: '#30D158',
      successColorPressed: '#28A745',
      successColorSuppl: '#30D158',
      errorColor: '#FF3B30',
      errorColorHover: '#FF5E55',
      errorColorPressed: '#D70015',
      errorColorSuppl: '#FF5E55',
      warningColor: '#FF9F0A',
      warningColorHover: '#FFB340',
      warningColorPressed: '#CC7A00',
      warningColorSuppl: '#FFB340',
      textColorBase: isDarkMode ? 'rgba(255,255,255,0.94)' : '#111827',
      textColor1: isDarkMode ? 'rgba(255,255,255,0.94)' : '#111827',
      textColor2: isDarkMode ? 'rgba(255,255,255,0.68)' : 'rgba(17,24,39,0.68)',
      textColor3: isDarkMode ? 'rgba(255,255,255,0.44)' : 'rgba(17,24,39,0.44)',
      bodyColor: isDarkMode ? '#0b0f18' : '#eef2f8',
      cardColor: isDarkMode ? 'rgba(28,34,48,0.66)' : 'rgba(255,255,255,0.72)',
      modalColor: isDarkMode ? 'rgba(30,36,50,0.86)' : 'rgba(255,255,255,0.88)',
      popoverColor: isDarkMode ? 'rgba(30,36,50,0.88)' : 'rgba(255,255,255,0.88)',
      borderColor: isDarkMode ? 'rgba(255,255,255,0.10)' : 'rgba(15,23,42,0.08)',
      dividerColor: isDarkMode ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.07)',
      placeholderColor: isDarkMode ? 'rgba(255,255,255,0.38)' : 'rgba(17,24,39,0.38)',
      disabledOpacity: 0.45,
    },
    Card: {
      borderColor: 'transparent',
      borderRadius: '22px',
      boxShadow: 'none',
    },
    Button: {
      borderRadiusMedium: '12px',
      borderRadiusSmall: '10px',
      borderRadiusLarge: '14px',
      fontWeight: '500',
      textColorPrimary: primaryTextColor(accentPalette.value.primary || '#007AFF'),
      textColorHoverPrimary: primaryTextColor(accentPalette.value.hover || '#0066D6'),
      textColorPressedPrimary: primaryTextColor(accentPalette.value.pressed || '#0052AD'),
      textColorFocusPrimary: primaryTextColor(accentPalette.value.hover || '#0066D6'),
    },
    Form: {
      asteriskColor: '#FF3B30',
    },
  };
});

// 监听主题变化事件
const handleThemeChange = () => {
  updateReactiveState();
  refreshAccentPalette();
};

const handleCloudAuthExpired = () => {
  resetHydrationState();
  if (route.path !== "/login") {
    router.replace({ path: "/login", query: route.fullPath !== "/" ? { redirect: route.fullPath } : {} });
  }
};

onMounted(() => {
  initTheme();
  refreshAccentPalette();
  accentObserver = new MutationObserver(refreshAccentPalette);
  accentObserver.observe(document.documentElement, {
    attributes: true, attributeFilter: ['data-accent', 'data-theme', 'class'],
  });
  setupSystemThemeListener();
  window.addEventListener("theme-change", handleThemeChange);
  window.addEventListener("cloud-auth-expired", handleCloudAuthExpired);
  updateReactiveState();

  // 初始化 Capacitor（仅在原生应用中生效）
  initCapacitor();

  // 初始化热更新检查（仅在原生应用中生效）
  initUpdateChecker();
});

onUnmounted(() => {
  accentObserver?.disconnect();
  window.removeEventListener("theme-change", handleThemeChange);
  window.removeEventListener("cloud-auth-expired", handleCloudAuthExpired);
});
</script>

<style>
/* 主题变量 - 现代 SaaS 风格：中性底色，品牌色只做点缀 */
:root {
  --app-background: #F9FAFB;
}

/* 深色主题变量 */
.dark,
[data-theme="dark"] {
  --app-background: #111827;
  color-scheme: dark;
}

#app {
  min-height: 100vh;
  background: var(--app-background);
  transition: background 0.3s ease;
}

/* 全局样式重置 */
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

html,
body {
  height: 100%;
  font-family: var(--font-family-base);
  font-variant-numeric: tabular-nums;
  transition: color 0.3s ease;
}

/* 键盘导航焦点环（可达性） */
:focus-visible {
  outline: 2px solid var(--primary-color);
  outline-offset: 2px;
}

/* 滚动条样式 */
::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}

::-webkit-scrollbar-track {
  background: rgba(255, 255, 255, 0.1);
  border-radius: 3px;
}

::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.3);
  border-radius: 3px;
}

::-webkit-scrollbar-thumb:hover {
  background: rgba(255, 255, 255, 0.5);
}

/* 深色模式滚动条 */
.dark ::-webkit-scrollbar-track,
[data-theme="dark"] ::-webkit-scrollbar-track {
  background: rgba(0, 0, 0, 0.2);
}

.dark ::-webkit-scrollbar-thumb,
[data-theme="dark"] ::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.2);
}

.dark ::-webkit-scrollbar-thumb:hover,
[data-theme="dark"] ::-webkit-scrollbar-thumb:hover {
  background: rgba(255, 255, 255, 0.3);
}
</style>
