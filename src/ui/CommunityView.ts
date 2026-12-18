declare const __COMMUNITY_QRS__: Record<'group' | 'wechat' | 'alipay', string | null>;

export function loadCommunityQrs(): void {
  const actions = document.getElementById('community-actions')!;
  const group = document.getElementById('btn-group')!;
  const tip = document.getElementById('btn-tip')!;
  const separator = actions.querySelector('span')!;

  for (const [slot, url] of Object.entries(__COMMUNITY_QRS__)) {
    if (!url) continue;
    const img = document.getElementById(`img-qr-${slot}`) as HTMLImageElement;
    const card = img.closest<HTMLElement>('.qr-card-well')!;
    const trigger = slot === 'group' ? group : tip;
    // Only expose entries with a loaded image. Either payment method enables sponsorship.
    img.onload = () => {
      card.hidden = false;
      trigger.hidden = false;
      separator.hidden = group.hidden || tip.hidden;
      actions.hidden = false;
    };
    img.src = url;
  }
}
