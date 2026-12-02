export const SCREEN_COMPANION_SUFFIX = "::screen";

export function makeScreenCompanionIdentity(userId: string): string {
  return `${userId}${SCREEN_COMPANION_SUFFIX}`;
}

export function isScreenCompanionIdentity(identity: string): boolean {
  return identity.endsWith(SCREEN_COMPANION_SUFFIX);
}

export function baseIdentityOf(identity: string): string {
  return isScreenCompanionIdentity(identity)
    ? identity.slice(0, -SCREEN_COMPANION_SUFFIX.length)
    : identity;
}
