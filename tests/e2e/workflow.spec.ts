import { expect, test } from '@playwright/test';
import { clearSection, encode, fillEnrollmentForm, login, postAs, sectionPage, staffBrowser, tag, uniqueLrn } from './helpers';

/**
 * The legacy system's workflows, end to end, as different staff.
 */

test('the sidebar is school green', async ({ page }) => {
    await login(page, 'registrar');
    const bg = await page
        .locator('aside')
        .first()
        .evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(bg).toBe('rgb(8, 80, 25)');
});

test('an adviser checks the details, saves, and the learner is enrolled at once with a seat', async ({ browser }) => {
    const adviser = await staffBrowser(browser, 'adviser');
    const key = await staffBrowser(browser, 'keyteacher');
    await clearSection(key, 'Integrity');
    const lrn = uniqueLrn();
    const name = `ESPINO, JOY ${tag(lrn)}`;

    await adviser.page.goto('/enrollments/create');
    await fillEnrollmentForm(adviser.page, { lrn, last: 'Espino', first: `Joy ${tag(lrn)}` });
    await adviser.page.getByRole('button', { name: 'Submit Enrollment' }).click();

    // The double-check shows what gets locked, and going back changes nothing.
    const check = adviser.page.getByRole('dialog', { name: 'Check the details before enrolling' });
    await expect(check).toContainText(lrn);
    await expect(check).toContainText(name);
    await expect(check).toContainText('Grade 11 · HUMSS');
    await check.getByRole('button', { name: 'Go back and fix' }).click();
    await expect(check).toBeHidden();
    await expect(adviser.page.getByLabel('Learner Reference No. (LRN)')).toHaveValue(lrn);

    await adviser.page.getByRole('button', { name: 'Submit Enrollment' }).click();
    await check.getByRole('button', { name: 'Yes, enroll this learner' }).click();
    await expect(adviser.page.getByRole('status').filter({ hasText: `Enrolled ${name} in Grade 11 - HUMSS - Integrity.` })).toBeVisible();

    await adviser.page.goto(`/enrollments?search=${lrn}`);
    const row = adviser.page.getByRole('row', { name: new RegExp(name) });
    await expect(row.getByText('Enrolled')).toBeVisible();
    await expect(row.getByText('Integrity')).toBeVisible();

    await adviser.context.close();
    await key.context.close();
});

test('the LRN, name, birth date and sex are locked after enrolling', async ({ browser }) => {
    const reg = await staffBrowser(browser, 'registrar');
    const ict = await staffBrowser(browser, 'ict');
    const lrn = uniqueLrn();
    await encode(reg.page, { lrn, last: 'Tama', first: `Lito ${tag(lrn)}` });
    await reg.page.goto(`/enrollments?search=${lrn}`);
    await reg.page.getByRole('link', { name: /^TAMA, LITO/ }).first().click();
    await reg.page.waitForURL(/\/enrollments\/\d+$/);
    const id = reg.page.url().match(/enrollments\/(\d+)/)![1];

    // The ICT Coordinator may edit records, but not who the learner is.
    await ict.page.goto(`/enrollments/${id}/edit`);
    await expect(ict.page.getByLabel(/^Last Name \*/)).toHaveAttribute('readonly', '');
    await expect(ict.page.getByText('Ask the Registrar if one of them is wrong.')).toBeVisible();
    await expect(ict.page.getByRole('button', { name: 'Correct them' })).toHaveCount(0);

    // The Registrar corrects one, with a reason that goes to the audit log.
    await reg.page.goto(`/enrollments/${id}/edit`);
    await reg.page.getByRole('button', { name: 'Correct them' }).click();
    await reg.page.getByLabel('Birthdate').fill('05/21/2009');
    await reg.page.getByRole('button', { name: 'Save Changes' }).click();
    await expect(reg.page.getByText('Give the reason for the correction')).toBeVisible();
    await reg.page.getByLabel('Reason for the correction').fill('From the PSA birth certificate');
    await reg.page.getByRole('button', { name: 'Save Changes' }).click();
    await expect(reg.page.getByRole('status').filter({ hasText: 'Changes saved.' })).toBeVisible();
    await expect(reg.page.getByText('Reason for correction: From the PSA birth certificate')).toBeVisible();

    await reg.context.close();
    await ict.context.close();
});

test('an adviser requests a change; the registrar approves it from Change Requests', async ({ browser }) => {
    const registrar = await staffBrowser(browser, 'registrar');
    const adviser = await staffBrowser(browser, 'adviser');
    const lrn = uniqueLrn();
    await encode(registrar.page, { lrn, last: 'Dizon', first: `Rey ${tag(lrn)}` });

    await adviser.page.goto(`/enrollments?search=${lrn}`);
    await adviser.page
        .getByRole('link', { name: new RegExp(`^DIZON, REY`) })
        .first()
        .click();
    await adviser.page.getByRole('link', { name: 'Request Changes' }).click();
    await expect(adviser.page.getByRole('heading', { name: 'Request Changes' })).toBeVisible();
    await adviser.page.getByLabel('Religion').fill('Iglesia ni Cristo');
    await adviser.page.getByLabel('Reason for the change').fill('Parent corrected the religion');
    await adviser.page.getByRole('button', { name: 'Send for Approval' }).click();
    await expect(adviser.page.getByRole('status').filter({ hasText: 'sent for approval' })).toBeVisible();
    await expect(adviser.page.getByText('Religion: ROMAN CATHOLIC').or(adviser.page.getByText('Religion:'))).toBeVisible();

    await registrar.page.goto('/change-requests');
    const card = registrar.page.locator('.panel', { hasText: `DIZON, REY ${tag(lrn)}` });
    await expect(card).toContainText('IGLESIA NI CRISTO');
    await card.getByRole('button', { name: 'Approve changes' }).click();
    await expect(registrar.page.getByRole('dialog')).toContainText('Religion');
    await registrar.page.getByRole('dialog').getByRole('button', { name: 'Yes, approve' }).click();
    await expect(registrar.page.getByRole('status').filter({ hasText: 'Changes approved and applied.' })).toBeVisible();

    await adviser.page.reload();
    await expect(adviser.page.getByRole('definition').filter({ hasText: 'IGLESIA NI CRISTO' })).toBeVisible();

    await registrar.context.close();
    await adviser.context.close();
});

test('the document checklist marks a learner complete', async ({ page }) => {
    await login(page, 'registrar');
    const lrn = uniqueLrn();
    await encode(page, { lrn, last: 'Lopez', first: `Ana ${tag(lrn)}` });
    await page.goto(`/enrollments?search=${lrn}`);
    await page
        .getByRole('link', { name: /^LOPEZ, ANA/ })
        .first()
        .click();
    await expect(page.getByText('Documents incomplete')).toBeVisible();

    const row = (label: string) =>
        page
            .locator('div', { has: page.getByText(label, { exact: true }) })
            .filter({ has: page.getByLabel('Submitted') })
            .last();
    await row('PSA Birth Certificate').getByLabel('Submitted').check();
    await expect(page.getByRole('status').filter({ hasText: 'PSA Birth Certificate updated.' })).toBeVisible();
    await row('Report Card (SF9)').getByLabel('Submitted').check();
    await expect(page.getByText('Documents incomplete')).toHaveCount(0);
});

test('placing and removing a learner both ask first', async ({ browser }) => {
    const reg = await staffBrowser(browser, 'registrar');
    const lrn = uniqueLrn();
    await encode(reg.page, { lrn, last: 'Placido', first: `Ana ${tag(lrn)}` });

    const key = await staffBrowser(browser, 'keyteacher');
    await clearSection(key, 'Integrity');
    await key.page.goto(`/section-assignments?grade=11&search=${lrn}`);
    await key.page.getByRole('listitem').filter({ hasText: lrn }).getByRole('checkbox').check();
    const picker = key.page.getByLabel('Section to place selected learners in');
    const integrity = await picker.locator('option', { hasText: 'Integrity' }).first().getAttribute('value');
    await picker.selectOption(integrity!);
    await key.page.getByRole('button', { name: 'Place', exact: true }).click();
    const dialog = key.page.getByRole('dialog');
    await expect(dialog).toContainText('Place 1 learner in Integrity?');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(key.page.getByRole('listitem').filter({ hasText: lrn })).toBeVisible();

    await key.page.getByRole('button', { name: 'Place', exact: true }).click();
    await dialog.getByRole('button', { name: 'Yes, place them' }).click();
    await expect(key.page.getByRole('status').filter({ hasText: 'Placed 1 learner in Integrity.' })).toBeVisible();

    await key.page.locator('details', { hasText: 'Integrity' }).locator('summary').click();
    await key.page.getByRole('button', { name: new RegExp(`^Remove PLACIDO, ANA ${tag(lrn)}`) }).click();
    await expect(dialog).toContainText('stays enrolled');
    await dialog.getByRole('button', { name: 'Yes, remove' }).click();
    await expect(key.page.getByRole('listitem').filter({ hasText: lrn })).toBeVisible();

    await reg.context.close();
    await key.context.close();
});

test('learners can be dragged onto a section and back out, confirming each time', async ({ browser }) => {
    const reg = await staffBrowser(browser, 'registrar');
    const lrn = uniqueLrn();
    await encode(reg.page, { lrn, last: 'Hila', first: `Dina ${tag(lrn)}` });

    const key = await staffBrowser(browser, 'keyteacher');
    await clearSection(key, 'Integrity');
    await key.page.goto(`/section-assignments?grade=11&search=${lrn}`);
    const learner = key.page.locator('li[draggable="true"]', { hasText: lrn });
    const integrity = key.page.locator('details', { hasText: 'Integrity' });
    const dialog = key.page.getByRole('dialog');

    // Onto a section: the same confirmation as ticking and pressing Place.
    await learner.dragTo(integrity.locator('summary'));
    await expect(dialog).toContainText('Place 1 learner in Integrity?');
    await dialog.getByRole('button', { name: 'Yes, place them' }).click();
    await expect(key.page.getByRole('status').filter({ hasText: 'Placed 1 learner in Integrity.' })).toBeVisible();
    await expect(key.page.locator('li[draggable="true"]', { hasText: lrn })).toHaveCount(0);

    // Back out to the unassigned list: asks first, then removes.
    await integrity.locator('summary').click();
    await integrity
        .locator('li[draggable="true"]', { hasText: `HILA, DINA ${tag(lrn)}` })
        .dragTo(key.page.getByRole('heading', { name: /Unassigned Students/ }));
    await expect(dialog).toContainText(`Remove HILA, DINA ${tag(lrn)} from Integrity?`);
    await dialog.getByRole('button', { name: 'Yes, remove' }).click();
    await expect(key.page.locator('li[draggable="true"]', { hasText: lrn })).toBeVisible();

    await reg.context.close();
    await key.context.close();
});

test('changing the strand of a placed learner warns that they leave the section', async ({ browser }) => {
    const reg = await staffBrowser(browser, 'registrar');
    const lrn = uniqueLrn();
    await encode(reg.page, { lrn, last: 'Lipat', first: `Rosa ${tag(lrn)}` });

    const key = await staffBrowser(browser, 'keyteacher');
    await clearSection(key, 'Integrity');
    await key.page.goto(`/section-assignments?grade=11&search=${lrn}`);
    const data = JSON.parse((await key.page.locator('#app').getAttribute('data-page')) ?? '{}').props;
    const integrity = data.sections.find((s: { name: string }) => s.name === 'Integrity');
    const id = data.unassigned.find((u: { lrn: string }) => u.lrn === lrn).id;
    await postAs(key.context, key.context.request, '/section-assignments', { enrollment_ids: [id], section_id: integrity.id });

    await reg.page.goto(`/enrollments/${id}/edit`);
    await reg.page.getByRole('radio', { name: /^ABM/ }).check();
    await reg.page.getByRole('button', { name: 'Save Changes' }).click();
    const dialog = reg.page.getByRole('dialog');
    await expect(dialog).toContainText('Take the learner out of Integrity?');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(reg.page).toHaveURL(new RegExp(`/enrollments/${id}/edit`));

    await reg.page.getByRole('button', { name: 'Save Changes' }).click();
    await dialog.getByRole('button', { name: 'Yes, save changes' }).click();
    await expect(reg.page.getByRole('status').filter({ hasText: 'Changes saved.' })).toBeVisible();
    await expect(reg.page.getByText('Strand: HUMSS → ABM')).toBeVisible();

    await reg.context.close();
    await key.context.close();
});

test('two people race for the last seat in a section: it never overfills', async ({ browser }) => {
    const reg = await staffBrowser(browser, 'registrar');
    const learners = [uniqueLrn(), uniqueLrn(), uniqueLrn()];
    for (const lrn of learners) {
        await encode(reg.page, { lrn, last: 'Seat', first: `Racer ${tag(lrn)}` });
    }

    const key = await staffBrowser(browser, 'keyteacher');
    const admin = await staffBrowser(browser, 'admin');
    await clearSection(key, 'Integrity');
    const props = await sectionPage(key);
    const section = props.sections.find((s) => s.name === 'Integrity')!;
    const ids = props.unassigned.filter((u) => learners.includes(u.lrn)).map((u) => u.id);
    expect(ids).toHaveLength(3);
    const free = section.capacity - section.learners.length;

    // Everyone tries to place every racer at the same moment, from two computers.
    await Promise.all(
        ids.flatMap((id: number) => [
            postAs(key.context, key.context.request, '/section-assignments', { enrollment_ids: [id], section_id: section.id }),
            postAs(admin.context, admin.context.request, '/section-assignments', { enrollment_ids: [id], section_id: section.id }),
        ]),
    );

    await key.page.goto('/section-assignments?grade=11');
    const after = JSON.parse((await key.page.locator('#app').getAttribute('data-page')) ?? '{}').props.sections.find(
        (s: { id: number }) => s.id === section.id,
    );
    expect(after.learners.length).toBeLessThanOrEqual(section.capacity);
    expect(after.learners.length).toBe(Math.min(section.capacity, section.learners.length + 3));
    expect(free).toBeGreaterThanOrEqual(0);

    await reg.context.close();
    await key.context.close();
    await admin.context.close();
});

test('closing enrollment stops new submissions', async ({ browser }) => {
    const ict = await staffBrowser(browser, 'ict');
    const reg = await staffBrowser(browser, 'registrar');

    await ict.page.goto('/school-years');
    await ict.page.getByRole('button', { name: 'Close Enrollment' }).click();
    await expect(ict.page.getByRole('dialog')).toContainText('Staff will no longer be able to encode');
    await ict.page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
    await expect(ict.page.getByText('Enrollment open')).toBeVisible();

    await ict.page.getByRole('button', { name: 'Close Enrollment' }).click();
    await ict.page.getByRole('dialog').getByRole('button', { name: 'Yes, close enrollment' }).click();
    await expect(ict.page.getByText('Enrollment closed')).toBeVisible();

    await reg.page.goto('/enrollments/create');
    await expect(reg.page.getByText(/Enrollment for school year .* is closed/)).toBeVisible();

    await ict.page.getByRole('button', { name: 'Open Enrollment' }).click();
    await ict.page.getByRole('dialog').getByRole('button', { name: 'Yes, open enrollment' }).click();
    await expect(ict.page.getByText('Enrollment open')).toBeVisible();

    await ict.context.close();
    await reg.context.close();
});

test('a strand is switched off only after confirming, and back on with one tap', async ({ browser }) => {
    const key = await staffBrowser(browser, 'keyteacher');
    await key.page.goto('/strands');
    const toggle = key.page.getByRole('switch', { name: 'IA-EIM offered' });
    await expect(toggle).toHaveAttribute('aria-checked', 'true');

    await toggle.click();
    await expect(key.page.getByRole('dialog')).toContainText('Stop offering IA-EIM?');
    await key.page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');

    await toggle.click();
    await key.page.getByRole('dialog').getByRole('button', { name: 'Yes, make inactive' }).click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(toggle).toContainText('Inactive');

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');

    await key.context.close();
});

test('advisers download SF1 and class lists; reports draw charts', async ({ browser }) => {
    const adviser = await staffBrowser(browser, 'adviser');
    await adviser.page.goto('/my-section');
    await expect(adviser.page.getByRole('heading', { name: /Students List/ })).toBeVisible();
    const [sf1] = await Promise.all([adviser.page.waitForEvent('download'), adviser.page.getByRole('link', { name: 'Export SF1' }).click()]);
    expect(sf1.suggestedFilename()).toMatch(/^DJIHS_SF1_Grade_11_.*Integrity_SY\d{4}-\d{4}_\d{4}-\d{2}-\d{2}\.xlsx$/);
    const [csv] = await Promise.all([adviser.page.waitForEvent('download'), adviser.page.getByRole('link', { name: 'Export CSV' }).click()]);
    expect(csv.suggestedFilename()).toMatch(/\.csv$/);
    const [sf8] = await Promise.all([adviser.page.waitForEvent('download'), adviser.page.getByRole('link', { name: 'Export SF8' }).click()]);
    expect(sf8.suggestedFilename()).toMatch(/^DJIHS_SF8_Grade_11_.*Integrity_SY\d{4}-\d{4}_\d{4}-\d{2}-\d{2}\.xlsx$/);
    await adviser.context.close();

    // On Sections, one Export button opens every form, by tap or click, not hover.
    const admin = await staffBrowser(browser, 'admin');
    await admin.page.goto('/sections');
    await admin.page.getByRole('button', { name: /^Export for .*Integrity/ }).click();
    const menu = admin.page.getByRole('menu');
    await expect(menu.getByRole('menuitem')).toHaveCount(5);
    await expect(menu.getByRole('menuitem', { name: /SF1 – School Register/ })).toBeFocused();
    const [fromMenu] = await Promise.all([
        admin.page.waitForEvent('download'),
        menu.getByRole('menuitem', { name: /SF8 – Health and Nutrition/ }).click(),
    ]);
    expect(fromMenu.suggestedFilename()).toMatch(/^DJIHS_SF8_/);
    await expect(menu).toBeHidden();
    await admin.page.getByRole('button', { name: /^Export for .*Integrity/ }).click();
    await admin.page.keyboard.press('Escape');
    await expect(admin.page.getByRole('menu')).toBeHidden();
    await admin.context.close();

    const registrar = await staffBrowser(browser, 'registrar');
    await registrar.page.goto('/reports');
    await expect(registrar.page.getByRole('heading', { name: 'Reports', exact: true })).toBeVisible();
    for (const heading of ['This year at a glance', 'Where learners are', 'How enrollment is changing', 'Who the learners are', 'Needs attention']) {
        await expect(registrar.page.getByRole('heading', { name: heading })).toBeVisible();
    }
    // The numbers are drawn as charts, each with its exact figures one click away.
    await expect(registrar.page.getByRole('img', { name: /^Male and female: Male \d+/ })).toBeVisible();
    await expect(registrar.page.getByRole('img', { name: /^Learners by grade level: / })).toBeVisible();
    await expect(registrar.page.getByRole('img', { name: /^Grade 11 learners by strand: / })).toBeVisible();
    await expect(registrar.page.getByRole('img', { name: /^Type of learner: / })).toBeVisible();
    await expect(registrar.page.getByRole('cell', { name: 'All grades' })).toHaveCount(0);
    await registrar.page.getByText("Show the full table, like the workbook's MONITORING tab").click();
    await expect(registrar.page.getByRole('cell', { name: 'All grades' })).toBeVisible();
    // The DepEd rates are for administrators only.
    await expect(registrar.page.getByRole('heading', { name: 'DepEd indicators' })).toHaveCount(0);

    // The dashboard leads with charts too.
    await registrar.page.goto('/dashboard');
    await expect(registrar.page.getByRole('img', { name: /^Enrolled learners by grade level: / })).toBeVisible();
    await expect(registrar.page.getByRole('img', { name: /^Senior high learners by strand: / })).toBeVisible();
    await registrar.page.goto('/reports');
    for (const [label, pattern] of [
        ['Export Excel', /^DJIHS_Enrollment_Report_SY\d{4}-\d{4}_\d{4}-\d{2}-\d{2}\.xlsx$/],
        ['Export CSV', /^DJIHS_Enrollment_Report_SY\d{4}-\d{4}_\d{4}-\d{2}-\d{2}\.csv$/],
    ] as const) {
        const [file] = await Promise.all([registrar.page.waitForEvent('download'), registrar.page.getByRole('link', { name: label }).click()]);
        expect(file.suggestedFilename()).toMatch(pattern);
    }
    await registrar.page.goto('/imports');
    const [template] = await Promise.all([
        registrar.page.waitForEvent('download'),
        registrar.page.getByRole('link', { name: 'CSV', exact: true }).first().click(),
    ]);
    expect(template.suggestedFilename()).toBe('ENROLLMENT_ENCODING_TEMPLATE.csv');
    const [returning] = await Promise.all([
        registrar.page.waitForEvent('download'),
        registrar.page.getByRole('link', { name: 'Excel Template' }).nth(1).click(),
    ]);
    expect(returning.suggestedFilename()).toBe('RETURNING_LEARNERS_TEMPLATE.xlsx');
    // A guide to filling in either template, with what not to type in ENROLLMENTSTATUS.
    const guide = registrar.page.getByRole('region', { name: 'How to fill in the template' });
    await expect(guide.getByRole('heading', { name: 'Enrollment status (column AL)' })).toBeVisible();
    await expect(guide.getByText(/Don't type DROPPED or TRANSFERRED OUT/)).toBeVisible();
    await guide.getByText(/^Column by column/).click();
    await expect(guide.getByText('GRADE LEVEL TO ENROLL')).toBeVisible();
    await guide.getByRole('button', { name: 'Required only' }).click();
    await expect(guide.getByText('REMARKS', { exact: true })).toHaveCount(0);
    await expect(guide.getByText('ENROLLMENTSTATUS', { exact: true })).toBeVisible();
    await registrar.context.close();

    const subject = await staffBrowser(browser, 'subject');
    await subject.page.goto('/my-students');
    await expect(subject.page.getByText('General Mathematics').first()).toBeVisible();
    await subject.context.close();
});
