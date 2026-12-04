'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('JustDial SSR URL builder and __NEXT_DATA__ payload parser', () => {
  const { buildJustdialSsrUrl, parseJustdialSsrPayload, expandJdKeywords } = require('../server/src/engines/justdial');

  assert.equal(
    buildJustdialSsrUrl({ category: 'Photography Studios', city: 'Delhi', zoneName: 'Connaught Place', ncatid: 10365365, page: 3 }),
    'https://www.justdial.com/Delhi/Photography-Studios-in-Connaught-Place/nct-10365365?page=3'
  );
  assert.equal(
    buildJustdialSsrUrl({ category: 'Photographers', city: 'Delhi', zoneName: 'Delhi', ncatid: 10365365, page: 1 }),
    'https://www.justdial.com/Delhi/Photographers/nct-10365365?page=1'
  );

  const sampleRow = ['DOC_1', 'Studio Lens Craft', '', 'Block B Connaught Place', '28.6315', '77.2167', '', '4.8', '', '', '', '', 'Connaught Place', '', 'Photo Studios', '09811223344', '42'];
  const html = `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
    props: { pageProps: { listData: { totalNumberofResults: '167', results: { data: [sampleRow] } } } }
  })}</script></html>`;

  const parsed = parseJustdialSsrPayload(html);
  assert.equal(parsed.total, 167);
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0][1], 'Studio Lens Craft');

  const kws = expandJdKeywords('Photography Studios', []);
  assert.ok(kws.includes('Photographers'));
  assert.ok(kws.includes('Wedding Photographers'));
  assert.ok(kws.includes('Photo Studios'));
});

test('socialDork & SERP Yahoo parser ignores <style> .compTitle, unwraps RU, and preserves DDG Lite rawUrl', () => {
  const { parseSocialCards, unwrapSearchUrl } = require('../server/src/engines/socialDork');
  const { parseYahooCards } = require('../server/src/engines/serp');

  const yahooHtml = `
    <html>
      <head><style>.compTitle h3 { color: blue; } .compText { font-size: 13px; }</style></head>
      <body>
        <div class="dd algo algo-sr">
          <div class="compTitle"><a data-matarget="algo" href="https://r.search.yahoo.com/_ylt=abc/RU=https%3A%2F%2Fwww.instagram.com%2Fstudio_delhi_clicks%2F/RK=2/RS=xyz"><div class="thmb algo-favicon"><img src="x"/></div><span>instagram.com</span><h3>Studio Delhi Clicks (@studio_delhi_clicks)</h3></a></div>
          <div class="compText"><p>Wedding photographers in Rohini Delhi +91 9876543210</p></div>
        </div>
        <div class="dd algo algo-sr">
          <div class="compTitle"><a href="https://r.search.yahoo.com/_ylt=def/RU=https%3A%2F%2Fwww.facebook.com%2FDelhiLensStudio%2F/RK=2/RS=uvw"><h3>Delhi Lens Studio - Facebook</h3></a></div>
          <div class="compText"><p>Connaught Place photo studio info@delhilens.in</p></div>
        </div>
      </body>
    </html>
  `;

  const socialCards = parseSocialCards(yahooHtml);
  assert.equal(socialCards.length, 2);
  assert.equal(unwrapSearchUrl(socialCards[0].rawUrl), 'https://www.instagram.com/studio_delhi_clicks/');
  assert.equal(unwrapSearchUrl(socialCards[1].rawUrl), 'https://www.facebook.com/DelhiLensStudio/');
  assert.ok(socialCards[0].title.includes('Studio Delhi Clicks'));

  const serpCards = parseYahooCards(yahooHtml);
  assert.equal(serpCards.length, 2);

  const ddgLiteHtml = `
    <table>
      <tr><td><a rel="nofollow" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.instagram.com%2Fpixelstudio_in%2F" class="result-link">Pixel Studio Instagram</a></td></tr>
      <tr><td class="result-snippet">Delhi photographer +91 9811112233</td></tr>
    </table>
  `;
  const ddgCards = parseSocialCards(ddgLiteHtml);
  assert.equal(ddgCards.length, 1);
  assert.equal(ddgCards[0].rawUrl, 'https://www.instagram.com/pixelstudio_in/');
});

test('contactExtractor & leadEnricher support fb.com shortlinks and filter non-studio segments', () => {
  const { parseContactDataFromHtml } = require('../server/src/engines/contactExtractor');
  const { parseSerpCardsForLead } = require('../server/src/services/leadEnricher');

  const html = `
    <html><body>
      <a href="https://www.instagram.com/popular/delhi-photographers">Popular</a>
      <a href="https://www.instagram.com/klicks_delhi/">IG</a>
      <a href="https://fb.com/KlicksStudioDelhi">FB</a>
    </body></html>
  `;
  const extracted = parseContactDataFromHtml(html, 'IN');
  assert.equal(extracted.instagram, 'https://instagram.com/klicks_delhi');
  assert.equal(extracted.facebook, 'https://facebook.com/KlicksStudioDelhi');

  const serpRes = parseSerpCardsForLead([
    {
      title: 'Klicks Studio Delhi',
      snippet: 'Call +91 9810011223',
      url: 'https://fb.com/KlicksStudioDelhi'
    }
  ], { name: 'Klicks Studio Delhi', city: 'Delhi' }, 'IN');
  assert.equal(serpRes.facebook, 'https://facebook.com/KlicksStudioDelhi');
});

test('orchestrator removes zIdx < 5 social gate and zoneIndex < 3 JustDial SSR gate', () => {
  const orchSrc = fs.readFileSync(path.join(__dirname, '..', 'server', 'src', 'orchestrator.js'), 'utf8');
  const jdSrc = fs.readFileSync(path.join(__dirname, '..', 'server', 'src', 'engines', 'justdial', 'index.js'), 'utf8');
  const dirSrc = fs.readFileSync(path.join(__dirname, '..', 'server', 'src', 'engines', 'directories', 'index.js'), 'utf8');

  assert.equal(/if\s*\(\s*zIdx\s*<\s*5\s*\)/.test(orchSrc), false, 'orchestrator should run socialDork beyond first 5 zones');
  assert.equal(/zoneIndex\s*<\s*3/.test(jdSrc), false, 'justdial single zone SSR must not be gated to zoneIndex < 3');
  assert.equal(/zones\.slice\(\s*0\s*,\s*24\s*\)/.test(dirSrc), false, 'directories Wave-0 should not cap zones at 24');
});
