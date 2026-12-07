/**
 * Splits the simulation's messages between the Announcements tab (organisers, the economy, events, warnings)
 * and the Messages feed (teams talking, deal notices, the auction). Client-safe.
 */
type FeedMessage = { kind: string; fromId: string | null; body: string };

// Auction notices stay in the Messages feed (they are posted as SYSTEM with no sender).
const AUCTION = /^(Now bidding:|Sold:|The setup auction|The auction is over)/;

/** Organiser and economy news. NEWS is used from now on; older games stored these as SYSTEM with no sender. */
export function isNews(m: FeedMessage) {
  return m.kind === "NEWS" || (m.kind === "SYSTEM" && m.fromId === null && !AUCTION.test(m.body));
}

/** A private warning (e.g. financial distress) that should stand out. */
export function isWarning(m: FeedMessage) {
  return isNews(m) && m.body.startsWith("Warning:");
}
