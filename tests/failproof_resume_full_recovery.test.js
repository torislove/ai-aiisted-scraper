'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'scraper-resume-purity-'));
process.env.STORAGE_ROOT = TMP_ROOT;
process.env.NODE_ENV = 'production';
process.env.ENFORCE_LOCAL_QUOTA = '1';

const store = require('../server/src/store');
const folderStore = require('../server/src/folderStore');
const searchUsage = require('../server/src/services/searchUsage');
const { classifyQuery, passesUniversalPurityGate } = require('../server/src/taxonomy/classifier');

async function main() {
  try {
    // 1. Cross-sector Healthcare contamination gate for non-medical searches ('photographers')
    const photoSpec = classifyQuery('photographers', 'IN');
    const badHospitalLeads = [
      { name: 'EXPERT DIAGNOSTIC', category: 'Photography service', website: 'https://expertdentalcare.in', businessModel: 'Healthcare & Medical' },
      { name: 'Om Sri Sai Diagnostic Centre', category: 'Photography studio', businessModel: 'Healthcare & Medical' },
      { name: 'Saijyothi Eye Hospital | Best Eye Hospital', category: 'Photographer', website: 'https://saijyothieyehospital.com', email: 'saijyothieyehospital@gmail.com', businessModel: 'Healthcare & Medical' },
      { name: 'ramesh eye care', category: 'Photography studio', website: 'https://carehospitals.com', businessModel: 'Healthcare & Medical' },
      { name: 'Dr Rakesh Dental Clinic', category: 'Wedding photographer', businessModel: 'Healthcare & Medical' },
      { name: 'Dr chakris superspeciality Clinic', category: 'Photography service', businessModel: 'Healthcare & Medical' }
    ];
    for (const bad of badHospitalLeads) {
      assert.strictEqual(
        passesUniversalPurityGate({ ...bad, query: 'photographers' }, photoSpec),
        false,
        `Contaminated healthcare row must be blocked from photographers: ${bad.name}`
      );
    }

    const validPhotoLeads = [
      { name: 'Zero Gravity Photography - Wedding Photography', category: 'Wedding photographer', businessModel: 'Service & Trades' },
      { name: 'Central studios', category: 'Photo studio', businessModel: 'Service & Trades' }
    ];
    for (const okLead of validPhotoLeads) {
      assert.strictEqual(
        passesUniversalPurityGate({ ...okLead, query: 'photographers' }, photoSpec),
        true,
        `Valid photographer must pass purity gate: ${okLead.name}`
      );
    }

    // 2. Folder reads automatically scrub previously stored healthcare contamination
    const dirtySid = `sweep_dirty_${Date.now()}`;
    const fDirty = folderStore.startFolder({
      sessionId: dirtySid,
      query: 'Photographers',
      city: 'Hyderabad',
      country: 'IN',
      totalZones: 12,
      completedZones: 3,
      completedZoneIndices: [0, 2, 5],
      zonesSnapshot: Array.from({ length: 12 }, (_, idx) => ({ name: `Zone ${idx + 1}`, lat: 17.4 + idx * 0.01, lng: 78.4 })),
      ownerUserId: 'usr_resume_check'
    });
    store.saveVendor({ id: 'bad_hosp_1', name: 'Saijyothi Eye Hospital', category: 'Photographer', city: 'Hyderabad', country: 'IN', query: 'Photographers' }, dirtySid);
    store.saveVendor({ id: 'ok_photo_1', name: 'Zero Gravity Photography', category: 'Photographer', city: 'Hyderabad', country: 'IN', query: 'Photographers' }, dirtySid);

    const detail = folderStore.getFolderDetail(fDirty.id);
    assert.ok(detail && detail.folder, 'Folder detail must exist');
    assert.deepStrictEqual(detail.folder.completedZoneIndices, [0, 2, 5], 'Out-of-order zone checkpoints must be preserved');
    assert.strictEqual(detail.leads.some((l) => /Saijyothi Eye Hospital/i.test(l.name)), false, 'Hospital must be filtered out of Photographers folder');
    assert.strictEqual(detail.leads.some((l) => /Zero Gravity Photography/i.test(l.name)), true, 'Valid photographer must remain in folder');

    // 3. Free Resume (1 complete sweep = 1 credit total across multiple pauses; works even at 0 remaining quota!)
    const uId = `usr_resume_free_${Date.now()}`;
    const userObj = { id: uId, plan: 'starter', role: 'user' };
    // Consume all 1 Master free credit on initial launch
    const mStart = searchUsage.reserve(userObj, { edition: 'master', idempotencyKey: 'm_init_1' });
    assert.strictEqual(mStart.remaining, 0);
    searchUsage.complete(uId, 'm_init_1', 'master_sid_1', { ok: true });

    const masterFolder = folderStore.startFolder({
      sessionId: 'master_sid_1',
      query: 'Imitation Jewellery',
      city: 'Guntur District',
      country: 'IN',
      totalZones: 20,
      completedZones: 4,
      completedZoneIndices: [0, 3, 7, 10],
      isMaster: true,
      ownerUserId: uId
    });
    folderStore.updateFolderProgress('master_sid_1', { status: 'stopped', stopReason: 'user_stopped' });

    // Resuming ongoing incomplete sweep MUST succeed at 0 extra quota cost even with 0 Master credits left!
    const r1 = searchUsage.reserveResume(userObj, {
      edition: 'master',
      idempotencyKey: `resume:${masterFolder.id}:4`,
      sourceSessionId: 'master_sid_1',
      sourceFolder: masterFolder,
      isSessionLive: false
    });
    assert.strictEqual(r1.resume, true);
    assert.strictEqual(r1.duplicate, false);
    searchUsage.complete(uId, r1.idempotencyKey, 'master_sid_2', { ok: true });

    const r2 = searchUsage.reserveResume(userObj, {
      edition: 'master',
      idempotencyKey: `resume:${masterFolder.id}:4`,
      sourceSessionId: 'master_sid_1',
      sourceFolder: masterFolder,
      isSessionLive: false
    });
    assert.strictEqual(r2.resume, true);
    assert.strictEqual(r2.duplicate, false);
    const usageRow = searchUsage.getUsage(uId, userObj);
    assert.strictEqual(usageRow.master_remaining, 0, 'Resuming ongoing sweep must leave master quota untouched (0 extra cost)');

    // 4. Verify CSV -> TSV & Populated Sheet HTML preserves quoted commas & never generates empty sheet
    const launcher = await import(pathToFileURL(path.resolve(__dirname, '../shared/utils/sheetHtmlBuilder.js')).href);
    const sampleCsv = '"Business Name","Address","Mobile"\r\n"Emmadi Silver Jewellery","5-87-70, Lakshmipuram Main Rd, Guntur","+91 92810 79396"\r\n"Star Imitation Jewellery","Brodipet 4/1, Guntur","+91 99633 92372"';
    const { tsv, rowCount } = launcher.csvToBrandedTsv(sampleCsv);
    assert.strictEqual(rowCount, 2, 'CSV must parse 2 data rows cleanly');
    assert.ok(tsv.includes('5-87-70, Lakshmipuram Main Rd, Guntur'), 'Quoted commas inside address must remain intact in TSV');
    const html = launcher.buildPortableSheetHtml(sampleCsv, { title: 'Imitation Jewellery Guntur' });
    assert.ok(html.includes('2 Verified Contacts Loaded'), 'Interactive Sheet HTML must display populated row count');
    assert.ok(html.includes('Emmadi Silver Jewellery'), 'Interactive Sheet HTML must embed all lead rows');

    console.log('[PASS] tests/failproof_resume_full_recovery.test.js');
  } finally {
    try { fs.rmSync(TMP_ROOT, { recursive: true, force: true }); } catch (_) {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
