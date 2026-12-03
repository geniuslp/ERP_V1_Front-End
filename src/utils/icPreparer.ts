// IC "ผู้จัดทำ" is locked to the logged-in user, except for these usernames (compared case-insensitively):
// they may pick the preparer from the list (GET /ic/preparers) on the IC pages.
const IC_PREPARER_PICKERS = ['pondsnara.s']

export const canPickICPreparer = (username?: string | null): boolean =>
  !!username && IC_PREPARER_PICKERS.includes(username.trim().toLowerCase())
