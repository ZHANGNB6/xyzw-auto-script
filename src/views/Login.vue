<template>
  <div class="cloud-login-page">
    <div class="cloud-login-card">
      <div class="login-brand">
        <div class="brand-logo-wrap">
          <img src="/icons/xiaoyugan.png" alt="XYZW" class="brand-logo" />
        </div>
        <h1 class="brand-title">XYZW</h1>
        <p class="brand-subtitle">
          {{ isRegisterMode ? "创建云端账号" : "云端控制台" }}
        </p>
      </div>

      <n-form
        ref="formRef"
        :model="form"
        :rules="rules"
        size="large"
        :show-label="false"
        @submit.prevent="handleSubmit"
      >
        <n-form-item path="username">
          <n-input
            v-model:value="form.username"
            placeholder="用户名"
            :disabled="submitting"
            :input-props="{ autocomplete: 'username' }"
            @keydown.enter="handleSubmit"
          />
        </n-form-item>

        <n-form-item path="password">
          <n-input
            v-model:value="form.password"
            type="password"
            show-password-on="click"
            :placeholder="isRegisterMode ? '密码（12-128位）' : '密码'"
            :disabled="submitting"
            :input-props="{
              autocomplete: isRegisterMode ? 'new-password' : 'current-password',
            }"
            @keydown.enter="handleSubmit"
          />
        </n-form-item>

        <n-alert
          v-if="errorMsg"
          type="error"
          :show-icon="true"
          style="margin-bottom: 16px"
        >
          {{ errorMsg }}
        </n-alert>

        <n-alert
          v-if="syncProgress"
          type="info"
          :show-icon="true"
          style="margin-bottom: 16px"
        >
          {{ syncProgress }}
        </n-alert>

        <n-button
          type="primary"
          size="large"
          block
          round
          :loading="submitting"
          @click="handleSubmit"
        >
          {{ isRegisterMode ? "注册" : "登录" }}
        </n-button>
      </n-form>

      <div v-if="allowRegister" class="login-switch">
        <n-button text type="primary" :disabled="submitting" @click="toggleMode">
          {{ isRegisterMode ? "返回登录" : "创建账号" }}
        </n-button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { useMessage } from "naive-ui";
import { onMounted, reactive, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { authApi } from "@/api/serverApi.js";
import { hydrateFromCloud } from "@/utils/cloudSync.js";

const router = useRouter();
const route = useRoute();
const message = useMessage();

const formRef = ref(null);
const submitting = ref(false);
const allowRegister = ref(false);
const isRegisterMode = ref(false);
const errorMsg = ref("");
const syncProgress = ref("");

const form = reactive({
  username: "",
  password: "",
});

const rules = {
  username: [{ required: true, message: "请输入用户名", trigger: "blur" }],
  password: [{
    validator: (_rule, value) => {
      if (!value) return new Error("请输入密码");
      if (isRegisterMode.value && (value.length < 12 || value.length > 128)) {
        return new Error("注册密码长度须为 12-128 位");
      }
      return true;
    },
    trigger: "blur",
  }],
};

const isMobileDevice = () =>
  /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
    navigator.userAgent,
  );

function toggleMode() {
  isRegisterMode.value = !isRegisterMode.value;
  errorMsg.value = "";
}

async function resolveTargetRoute(tokenCount) {
  const redirect = typeof route.query.redirect === "string" ? route.query.redirect : "";
  if (redirect && redirect.startsWith("/") && !redirect.startsWith("/login")) {
    return redirect;
  }
  if (tokenCount > 0) {
    return isMobileDevice() ? "/mobile/dashboard" : "/admin/dashboard";
  }
  return isMobileDevice() ? "/mobile/tokens" : "/tokens";
}

async function handleSubmit() {
  errorMsg.value = "";
  syncProgress.value = "";
  try {
    await formRef.value?.validate();
  } catch {
    return;
  }

  submitting.value = true;
  try {
    const username = form.username.trim();
    const res = isRegisterMode.value
      ? await authApi.register(username, form.password)
      : await authApi.login(username, form.password);

    authApi.saveAuth(res);

    syncProgress.value = "登录成功，正在从云端拉取账号与 BIN...";
    const syncRes = await hydrateFromCloud({
      force: true,
      onProgress: (text) => {
        syncProgress.value = text;
      },
    });

    const target = await resolveTargetRoute(syncRes.tokenCount);
    message.success(
      `登录成功，已同步 ${syncRes.tokenCount} 个账号（${syncRes.binCount} 个 BIN）`,
    );
    await router.replace(target);
  } catch (e) {
    errorMsg.value =
      e?.response?.data?.error || e?.message || "登录失败，请检查账号密码";
    syncProgress.value = "";
  } finally {
    submitting.value = false;
  }
}

onMounted(async () => {
  try {
    const st = await authApi.status();
    allowRegister.value = Boolean(st?.allowRegister);
    if (st?.allowRegister && (route.query.mode === 'register' || !st?.hasUsers)) {
      isRegisterMode.value = true;
    }
  } catch {
    allowRegister.value = false;
  }

  if (authApi.isLoggedIn()) {
    submitting.value = true;
    syncProgress.value = "检测到已登录，正在同步云端数据...";
    try {
      const syncRes = await hydrateFromCloud({
        force: false,
        onProgress: (text) => {
          syncProgress.value = text;
        },
      });
      const target = await resolveTargetRoute(syncRes.tokenCount);
      await router.replace(target);
    } catch {
      authApi.logout();
      syncProgress.value = "";
    } finally {
      submitting.value = false;
    }
  }
});
</script>

<style scoped>
.cloud-login-page {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px 16px;
  background: transparent;
}

.cloud-login-card {
  width: 100%;
  max-width: 380px;
  padding: 40px 32px 34px;
  border-radius: 28px !important;
  background: var(--glass-bg-strong);
  backdrop-filter: var(--glass-blur-heavy);
  -webkit-backdrop-filter: var(--glass-blur-heavy);
  border: var(--glass-border);
  box-shadow: var(--glass-shadow-hover);
}

.login-brand {
  text-align: center;
  margin-bottom: 30px;
}

.brand-logo-wrap {
  width: 68px;
  height: 68px;
  margin: 0 auto 14px;
  padding: 10px;
  border-radius: 20px;
  background: var(--glass-bg-well);
  border: var(--glass-border);
  box-shadow: var(--glass-shadow-sm);
  display: grid;
  place-items: center;
}

.brand-logo {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.brand-title {
  margin: 0;
  font-size: 26px;
  font-weight: 700;
  letter-spacing: -0.03em;
  color: var(--text-primary);
}

.brand-subtitle {
  margin: 6px 0 0;
  font-size: 14px;
  color: var(--text-secondary);
}

.login-switch {
  margin-top: 16px;
  text-align: center;
}
</style>
