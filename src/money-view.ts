// SPDX-License-Identifier: AGPL-3.0-only

import type { CommodityRef, GncXmlDocument } from "@saldima/gnucash";

/** The real fraction for a commodity if the book declares one, else the universal 100 (cents) fallback. */
export function commodityFraction(
  document: GncXmlDocument,
  ref: CommodityRef | null,
): bigint {
  if (!ref) return 100n;
  const commodity = document
    .commodities()
    .find((candidate) => candidate.space === ref.space && candidate.id === ref.id);
  return commodity?.fraction ? BigInt(commodity.fraction) : 100n;
}
