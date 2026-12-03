'use strict';

/**
 * server/src/routes/googleSheetsRoutes.js
 * Native Google Sheet creation bridge (Apps Script Web App / Drive API)
 * with graceful fallback to universal TSV + sheets.new on mobile and desktop.
 */

const crmService = require('../services/crmService');
const { sanitizeSafeUrl, resolveSafePublicHost } = require('../middleware/security');

const SHEETS_BRAND_NAME = 'Scraper.co.in';
const SHEETS_BRAND_URL = 'https://scraper.co.in';

function registerGoogleSheetsRoutes(app) {
  app.post('/api/google-sheets/create', async (req, res) => {
    try {
      const uid = req.user?.id || req.user?.uid || 'default';
      const isAdmin = req.user?.role === 'admin' || req.user?.role === 'superadmin';
      const title = String(req.body?.title || `${SHEETS_BRAND_NAME} Leads`).slice(0, 140).trim();
      const csv = String(req.body?.csv || '');
      const shareUrl = String(req.body?.shareUrl || '');
      if (!csv.trim()) {
        return res.status(400).json({ ok: false, error: 'csv text is required.' });
      }

      // Check user's saved Google Sheets Apps Script bridge or optional global bridge URL
      const conns = crmService.listConnections(uid, isAdmin) || [];
      const gsConn = conns.find((c) => c?.connectorId === 'google_sheets' && c?.endpointUrl);
      const rawBridgeUrl = gsConn?.endpointUrl || process.env.GOOGLE_SHEETS_BRIDGE_URL || '';
      const cleanBridge = sanitizeSafeUrl(rawBridgeUrl);

      if (cleanBridge) {
        try {
          const parsed = new URL(cleanBridge);
          const safeHost = await resolveSafePublicHost(parsed.hostname);
          if (safeHost) {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 12000);
            try {
              const bridgeRes = await fetch(cleanBridge, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'User-Agent': 'Scraper-Sheets-Bridge/1.0'
                },
                body: JSON.stringify({
                  action: 'create_styled_sheet',
                  event: 'google_sheets.create',
                  platform: SHEETS_BRAND_NAME,
                  platformUrl: SHEETS_BRAND_URL,
                  title,
                  shareUrl,
                  csv
                }),
                signal: controller.signal
              });
              const bridgeJson = await bridgeRes.json().catch(() => ({}));
              const sheetUrl = sanitizeSafeUrl(bridgeJson?.spreadsheetUrl || bridgeJson?.url || '');
              if (bridgeRes.ok && sheetUrl) {
                return res.json({
                  ok: true,
                  mode: 'apps_script_bridge',
                  spreadsheetUrl: sheetUrl,
                  platform: SHEETS_BRAND_NAME,
                  platformUrl: SHEETS_BRAND_URL
                });
              }
            } finally {
              clearTimeout(timer);
            }
          }
        } catch (_) {
          // Gracefully degrade to universal clipboard + sheets.new
        }
      }

      return res.json({
        ok: true,
        mode: 'clipboard_sheets_new',
        spreadsheetUrl: '',
        platform: SHEETS_BRAND_NAME,
        platformUrl: SHEETS_BRAND_URL
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err?.message || 'Unable to launch Google Sheets' });
    }
  });
}

module.exports = {
  registerGoogleSheetsRoutes
};
