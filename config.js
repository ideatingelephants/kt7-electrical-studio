/*
 * Public runtime config for KT7/2402 Electrical Studio Web Hosting (GitHub Pages).
 * Contains ZERO secrets and ZERO apartment data — only the Apps Script Web App URL.
 * Server-side PINs (VIEW_PIN / PUSH_PIN) and GEMINI_API_KEY live privately in
 * Google Apps Script -> Project Settings -> Script Properties.
 */
window.KT7_CLOUD_CONFIG = {
  appsScriptUrl: '',
  defaultModel: 'gemini-4-hydrogen',
};
