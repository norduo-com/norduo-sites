/**
 * The `bod` of an invite link's path, however a request may spell it: the route matches any
 * case, on the percent-decoded path, so `/%62od/…` reaches the invite page too.
 */
export const INVITE_SEGMENT = '(?:b|%[46]2)(?:o|%[46]f)(?:d|%[46]4)'
