/**
 * Put `data-popover-trigger="user-profile"` on every element that opens this card (avatars,
 * names, member rows): a pointerdown on one is not treated as an outside click, so its own
 * click opens/switches the card instead of the card closing and instantly re-opening.
 */
export const USER_PROFILE_TRIGGER = "user-profile";
