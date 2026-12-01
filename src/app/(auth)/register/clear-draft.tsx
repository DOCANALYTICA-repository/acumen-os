"use client";

import { useEffect } from "react";
import { clearDraft } from "./draft";

/** Registered: the saved draft has done its job, so the next visit starts a fresh form. */
export function ClearDraft() {
  useEffect(() => {
    void clearDraft();
  }, []);
  return null;
}
