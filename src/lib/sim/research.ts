/**
 * Purchased market research on another company. Stored as JSON in a SimMessage of kind "INTEL" addressed to the buyer,
 * and shown as a table on the Market & economy tab (not in the message feed). Client-safe: no server imports.
 */
export type ResearchReport = {
  v: 1;
  targetId: string;
  /** Company name if set, else the team name, at the time of purchase. */
  targetName: string;
  roleKey: string;
  /** Year the figures come from; null = the company has no processed year yet. */
  basedOn: number | null;
  /** Year the report was bought in. */
  boughtInYear: number;
  revenue: number | null;
  profit: number | null;
  cash: number;
  debt: number | null;
  capacity: number;
  capacityComing: number;
  produced: number | null;
  inventory: number | null;
  marketing: number | null;
  technologySpend: number | null;
  employeeSpend: number | null;
  technology: number | null;
  customerSat: number | null;
  employeeSat: number | null;
  reliabilityPct: number | null;
  assets: string[];
};

/** Reads an INTEL message body. Older reports were plain text; those come back as { text }. */
export function parseResearch(body: string): ResearchReport | { text: string } {
  try {
    const r = JSON.parse(body) as ResearchReport;
    if (r && r.v === 1 && typeof r.targetId === "string") return r;
  } catch {}
  return { text: body };
}
