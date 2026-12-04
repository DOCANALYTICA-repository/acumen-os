import type { Prisma } from "@prisma/client";

/**
 * Organiser test accounts use emails on the reserved .test domain (e.g. team4a@acumen.test), which can never be a
 * real address. They, and teams an organiser has disqualified, are left out of every headline count.
 */
export const TEST_EMAIL_SUFFIX = ".test";

export function isTestEmail(email: string) {
  return email.toLowerCase().endsWith(TEST_EMAIL_SUFFIX);
}

/** Participants who count: not a test account and not in a disqualified team (students without a team still count). */
export const countedParticipant: Prisma.UserWhereInput = {
  role: "PARTICIPANT",
  email: { not: { endsWith: TEST_EMAIL_SUFFIX } },
  NOT: { membership: { is: { team: { is: { disqualified: true } } } } },
};

/** Teams that count: not disqualified and with no test-account member. */
export const countedTeam: Prisma.TeamWhereInput = {
  disqualified: false,
  members: { none: { user: { email: { endsWith: TEST_EMAIL_SUFFIX } } } },
};
