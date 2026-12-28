/**
 * 安卓原生系统能力桥接模块（返回手势栈、状态栏日夜色阶同步与触觉微反馈）。
 *
 * 在 Capacitor Android 真机环境下联动小米 HyperOS 边缘侧滑返回、顶部系统状态栏反色及轻触振动；
 * 在桌面浏览器调试环境下自动静默降级，确保双端行为一致。
 */

import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { StatusBar, Style } from '@capacitor/status-bar';

/**
 * 判断当前是否运行于 Capacitor 原生移动容器内。
 */
export function isNativeMobile(): boolean {
  return Capacitor.isNativePlatform();
}

/**
 * 将安卓顶部系统状态栏底色与深浅图标样式同步至当前纸媒明暗主题。
 */
export async function syncNativeStatusBar(resolvedTheme: 'light' | 'dark'): Promise<void> {
  if (!isNativeMobile()) return;
  try {
    await StatusBar.setOverlaysWebView({ overlay: false });
    if (resolvedTheme === 'dark') {
      await StatusBar.setBackgroundColor({ color: '#0F172A' });
      await StatusBar.setStyle({ style: Style.Dark });
    } else {
      await StatusBar.setBackgroundColor({ color: '#FAFBFD' });
      await StatusBar.setStyle({ style: Style.Light });
    }
  } catch {
    // 部分定制 ROM 不支持运行时状态栏覆写时静默忽略
  }
}

/**
 * 触发轻柔的安卓原生触觉微振（用于翻牌、拖动空降、收藏剪报及目录瞬移）。
 */
export async function triggerLightHaptic(): Promise<void> {
  if (!isNativeMobile()) return;
  try {
    await Haptics.impact({ style: ImpactStyle.Light });
  } catch {
    // 无振动马达或系统静音策略下忽略
  }
}

/**
 * 注册安卓系统侧滑返回手势监听器，按业务栈逐层消费返回动作，返回清理函数。
 */
export function subscribeNativeBackButton(onBackIntercept: () => boolean): () => void {
  if (!isNativeMobile()) {
    return () => {};
  }
  let lastExitAttempt = 0;
  const listenerPromise = CapApp.addListener('backButton', () => {
    const consumed = onBackIntercept();
    if (consumed) {
      return;
    }
    const now = Date.now();
    if (now - lastExitAttempt < 2000) {
      void CapApp.exitApp();
    } else {
      lastExitAttempt = now;
      window.dispatchEvent(new CustomEvent('ai-observer-exit-toast'));
    }
  });

  return () => {
    void listenerPromise.then((handle) => handle.remove());
  };
}
