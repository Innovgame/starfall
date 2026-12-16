export interface CommunityConfig {
  groupTitle: string;
  groupSubtitle: string;
  groupBadge: string;
  groupNotice: string;
  groupQrImage: string;
  groupFallbackUrl: string;
  tipTitle: string;
  tipSubtitle: string;
  wechatTipImage: string;
  wechatLabel: string;
  wechatFallbackUrl: string;
  alipayTipImage: string;
  alipayLabel: string;
  alipayFallbackUrl: string;
  repoUrl: string;
}

/**
 * 社群交流群与打赏二维码默认配置。
 * 仓库维护者只需将真实二维码图片放到：
 *   - public/qr/group-qr.png     （交流群二维码）
 *   - public/qr/wechat-pay.png   （微信赞赏码）
 *   - public/qr/alipay-pay.png   （支付宝打赏码）
 * 即可自动加载展示；用户也可在弹窗内一键本地上传替换预览。
 */
export const COMMUNITY_CONFIG: CommunityConfig = {
  groupTitle: '星穹创意交流群',
  groupSubtitle: '交流 WebGL 粒子光影、理想/带鱼屏车机适配与节日定制玩法',
  groupBadge: 'COMMUNITY',
  groupNotice: '支持扫码加入交流群；点击下方「替换群码」可一键上传你自己的微信群 / QQ 群二维码。',
  groupQrImage: './qr/group-qr.png',
  groupFallbackUrl: 'https://github.com/Innovgame/celestial-christmas-tree/discussions',
  tipTitle: '赞赏支持 · 请作者喝杯冬日热可可',
  tipSubtitle: '开源不易，如果这棵星穹圣诞树点亮了你的冬夜或座舱大屏，欢迎随心赞赏支持持续更新 ✦',
  wechatTipImage: './qr/wechat-pay.png',
  wechatLabel: '微信赞赏',
  wechatFallbackUrl: 'https://github.com/Innovgame/celestial-christmas-tree#readme',
  alipayTipImage: './qr/alipay-pay.png',
  alipayLabel: '支付宝打赏',
  alipayFallbackUrl: 'https://github.com/Innovgame/celestial-christmas-tree',
  repoUrl: 'https://github.com/Innovgame/celestial-christmas-tree',
};

export interface CustomQrStore {
  group?: string;
  wechat?: string;
  alipay?: string;
}

const CUSTOM_QR_KEY = 'celestial-noel-custom-qrs';

export function loadCustomQrs(): CustomQrStore {
  try {
    const raw = localStorage.getItem(CUSTOM_QR_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as CustomQrStore;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveCustomQrs(next: CustomQrStore): void {
  try {
    localStorage.setItem(CUSTOM_QR_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota issues gracefully
  }
}
