/*
 * Public runtime config for KT7/2402 Electrical Studio Web Hosting (GitHub Pages).
 * Contains ZERO secrets and ZERO apartment data — only the Apps Script Web App URL.
 * Server-side PINs (VIEW_PIN / PUSH_PIN) and GEMINI_API_KEY live privately in
 * Google Apps Script -> Project Settings -> Script Properties.
 */
window.KT7_CLOUD_CONFIG = {
  appsScriptUrl: 'https://script.google.com/macros/s/AKfycbx4IP2le1zSYtt55Iw1Ax-HuJOHLUACBTx2Tw842YXduG-j2C9ItXZ7DnZ22r2CVMkv/exec',
  defaultModel: 'gemini-4-hydrogen',
};
