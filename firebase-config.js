// ─── NK Trade Tracker — Firebase Config ──────────────────────────────────────
// Credentials are stored in localStorage (key: nktt_firebase_config).
// Set them via the app's Settings → Configuration, or the first-run setup screen.

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

const _cfg = (() => {
  try { return JSON.parse(localStorage.getItem("nktt_firebase_config") || "null"); } catch { return null; }
})();

export const needsSetup = !_cfg;
export const db = _cfg ? getFirestore(initializeApp(_cfg)) : null;

export const TRADES_COLLECTION = "nktt_trades";
export const AUTH_COLLECTION   = "nktt_auth";
