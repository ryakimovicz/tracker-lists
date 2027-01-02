export type PlanTier = 'free' | 'premium';

export function getUserPlanTier(user: any): PlanTier {
  if (!user) return 'free';
  if (user.is_admin || user.is_vip || user.is_pro || user.has_active_subscription) {
    return 'premium';
  }
  return 'free';
}

export function isCategoryInPlan(user: any, _itemType?: string | null): boolean {
  return getUserPlanTier(user) === 'premium';
}

export function getMaxFavoritesForCategory(user: any, itemType?: string | null): number {
  return isCategoryInPlan(user, itemType) ? 10 : 3;
}

export function canUseAntiSpoiler(user: any): boolean {
  return getUserPlanTier(user) === 'premium';
}

export function canUseComicAntiSpoiler(user: any): boolean {
  return getUserPlanTier(user) === 'premium';
}

export function shouldBlurGuideItemCover(user: any, item: any, isCompleted = false): boolean {
  if (!item || isCompleted) return false;
  const type = String(item.item_type || '').toLowerCase();
  const extId = String(item.external_id || '');
  const title = String(item.title || '');
  const isEpisode = type === 'episode' || extId.startsWith('tvm-ep-') || /S\d+E\d+/i.test(title);
  if (isEpisode) {
    return Boolean(canUseAntiSpoiler(user) && user?.blur_unwatched_episodes);
  }
  const isComicIssue =
    extId.startsWith('cv_issue_') ||
    extId.startsWith('metron_issue_') ||
    (type === 'comic' && /#\d+/.test(title));
  if (isComicIssue) {
    return Boolean(canUseComicAntiSpoiler(user) && user?.blur_unread_comics);
  }
  return false;
}

export function canUseReconsumptionHistory(user: any, itemType?: string | null): boolean {
  return isCategoryInPlan(user, itemType);
}

export function canUsePrivateNotes(user: any): boolean {
  return getUserPlanTier(user) === 'premium';
}

export function canCustomizeColor(user: any): boolean {
  return getUserPlanTier(user) === 'premium';
}

export function canCreatePrivateGuides(user: any): boolean {
  return getUserPlanTier(user) === 'premium';
}

export function hasPremiumBadge(user: any): boolean {
  return getUserPlanTier(user) === 'premium';
}

export function getVisibleBannerUrl(user: any): string | null {
  if (!user?.is_pro || !user?.banner_url) return null;
  if (user.banner_category && !isCategoryInPlan(user, user.banner_category)) return null;
  return user.banner_url;
}

export function getVisibleBackgroundUrl(user: any): string | null {
  if (!user?.is_pro || !user?.background_url) return null;
  if (user.background_category && !isCategoryInPlan(user, user.background_category)) return null;
  return user.background_url;
}
