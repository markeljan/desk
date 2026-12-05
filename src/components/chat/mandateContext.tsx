"use client";

import { createContext, useContext } from "react";
import type { AutonomyMandate } from "@/lib/contracts";
import { DEFAULT_MANDATE } from "./autonomyApi";

/** The PM's pre-authorized autonomy mandate, shared with every ticket card in the stream and thread. */
export const MandateContext = createContext<AutonomyMandate>(DEFAULT_MANDATE);

export function useMandate() {
  return useContext(MandateContext);
}
