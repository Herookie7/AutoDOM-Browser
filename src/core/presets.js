(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.__AutoDomPresets = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  function getDemoPreset(kind, baseUrl) {
    const origin = String(baseUrl || '').replace(/\/$/, '');
    if (kind === 'marks') {
      return {
        name: 'University Marks Bulk Entry (3 Pages + Reload Safe)',
        url: `${origin}/portal/marks`,
        scopeMode: 'origin',
        submitGuard: true,
        rawData: [
          'roll,internal,lab,verified,grade,remarks',
          'CS101,34,52,true,Distinction,Consistent lab work',
          'CS102,31,49,true,Distinction,Great project',
          'CS103,26,42,true,Pass,Needs revision',
          'CS104,37,56,true,Distinction,Top scorer',
          'CS105,29,44,true,Pass,On track',
          'CS106,33,51,true,Distinction,Strong viva',
          'CS107,22,38,false,Pass,Verify attendance',
          'CS108,35,54,true,Distinction,Clean code',
          'CS109,28,45,true,Pass,Good progress',
          'CS110,36,55,true,Distinction,Excellent lab',
          'CS111,24,40,true,Pass,Completed on time',
          'CS112,38,58,true,Distinction,Outstanding',
        ].join('\n'),
        script: `// Reload-persistent marks automation using unique Roll No matching
await autodom.setTotal(autodom.data.length);

let filledOnPage = 0;
for (const rowData of autodom.data) {
  if (await autodom.isCompleted(rowData.roll)) continue;

  const tr = autodom.findRowByKey('#marks-table', rowData.roll, 0);
  if (!tr) continue; // Row belongs to another page

  await autodom.setValue(tr.querySelector('td:nth-child(3) input'), rowData.internal);
  await autodom.setValue(tr.querySelector('td:nth-child(4) input'), rowData.lab);
  await autodom.setValue(tr.querySelector('td:nth-child(5) input[type="checkbox"]'), rowData.verified);
  await autodom.setValue(tr.querySelector('td:nth-child(6) select'), rowData.grade);
  await autodom.setValue(tr.querySelector('td:nth-child(7) input'), rowData.remarks);

  await autodom.markCompleted(rowData.roll, { name: rowData.roll });
  filledOnPage++;
  await autodom.log('Filled ' + rowData.roll);
}

if (filledOnPage > 0) {
  await autodom.setStep('Saving page marks (' + filledOnPage + ' rows)…');
  await autodom.submitOrPause('#save-marks-btn');
} else {
  const state = await autodom.getState();
  if (state.completedKeys.length < autodom.data.length) {
    const nextBtn = document.querySelector('a.next-page');
    if (nextBtn) {
      await autodom.setStep('Moving to next page…');
      await autodom.click(nextBtn);
    }
  } else {
    await autodom.log('All ' + autodom.data.length + ' students saved!');
  }
}`,
      };
    }

    return {
      name: 'SPA Form + Embedded Iframe Fill',
      url: `${origin}/portal/spa-form`,
      scopeMode: 'origin_path',
      submitGuard: true,
      rawData: JSON.stringify(
        [
          {
            fullName: 'Ananya Verma',
            email: 'ananya.verma@acme.io',
            role: 'eng',
            ndaSigned: true,
            notes: 'Auto-onboarded via AutoDOM',
            department: 'CSE',
            approverCode: 'HOD-2026',
            deptApproved: true,
          },
        ],
        null,
        2
      ),
      script: `const rec = autodom.data[0];
await autodom.setTotal(1);

await autodom.setValue('#spa-fullname', rec.fullName);
await autodom.setValue('#spa-email', rec.email);
await autodom.setValue('#spa-role', rec.role);
await autodom.setValue('#spa-nda', rec.ndaSigned);
await autodom.setValue('#spa-notes', rec.notes);

// Target embedded iframe (#1) seamlessly
await autodom.setValue({ frame: 1, selector: '#iframe-dept' }, rec.department);
await autodom.setValue({ frame: 1, selector: '#iframe-approver' }, rec.approverCode);
await autodom.setValue({ frame: 1, selector: '#iframe-approved' }, rec.deptApproved);

await autodom.markCompleted(rec.email);
await autodom.submitOrPause('#spa-submit-btn');`,
    };
  }

  return { getDemoPreset };
});
