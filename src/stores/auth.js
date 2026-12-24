import { defineStore } from "pinia";
import { computed, ref } from "vue";
import { useLocalTokenStore } from "./localTokenManager";

export const useAuthStore = defineStore("auth", () => {
  // 状态
  // user 必须与 token 一样从 localStorage 恢复：
  // 否则刷新后 isAuthenticated 恒为 false，日常任务等页面会被误弹回 Token 页
  const user = ref((() => {
    try {
      return JSON.parse(localStorage.getItem("user") || "null");
    } catch {
      return null;
    }
  })());
  const token = ref(localStorage.getItem("token") || null);
  const isLoading = ref(false);

  const localTokenStore = useLocalTokenStore();

  // 计算属性
  const isAuthenticated = computed(() => !!token.value && !!user.value);
  const userInfo = computed(() => user.value);

  // 登录与注册统一走服务端接口（见 api/serverApi.js 与 useCloudAuth），
  // 不再提供本地伪造登录或把明文密码写入 localStorage 的旧方法。

  // 登出
  const logout = () => {
    user.value = null;
    token.value = null;

    // 清除本地存储
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    localStorage.removeItem("gameRoles");

    // 清除token管理器中的数据
    localTokenStore.clearUserToken();
    localTokenStore.clearAllGameTokens();
  };

  // 获取用户信息 - 移除API调用，使用本地数据
  const fetchUserInfo = async () => {
    try {
      if (!token.value) return false;

      // 从本地存储获取用户信息
      const savedUser = localStorage.getItem("user");
      if (savedUser) {
        try {
          user.value = JSON.parse(savedUser);
          return true;
        } catch (error) {
          console.error("解析用户信息失败:", error);
          logout();
          return false;
        }
      } else {
        logout();
        return false;
      }
    } catch (error) {
      console.error("获取用户信息失败:", error);
      logout();
      return false;
    }
  };

  // 初始化认证状态 - 移除API验证，使用本地验证
  const initAuth = async () => {
    // 清理旧版本地模拟注册遗留的明文凭据
    localStorage.removeItem("registeredUsers");
    const savedUser = localStorage.getItem("user");
    if (token.value && savedUser) {
      try {
        user.value = JSON.parse(savedUser);
        // 初始化token管理器
        localTokenStore.initTokenManager();
      } catch (error) {
        console.error("初始化认证失败:", error);
        logout();
      }
    }
  };

  return {
    // 状态
    user,
    token,
    isLoading,

    // 计算属性
    isAuthenticated,
    userInfo,

    // 方法
    logout,
    fetchUserInfo,
    initAuth,
  };
});
