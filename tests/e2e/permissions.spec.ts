import { expect, test } from '@playwright/test';
import { login } from './helpers';

const menu = [
    'Dashboard',
    'My Section',
    'My Classes',
    'New Enrollment',
    'Change Requests',
    'Learners',
    'Sections',
    'Assign to Sections',
    'Strands',
    'Reports',
    'School Years',
    'User Accounts',
    'Roles and Permissions',
    'Audit Log',
];
const headings = ['Enrollment', 'Sections', 'Administration'];

// The same pages each role had in the legacy system, now grouped.
const expected: Record<string, { items: string[]; groups: string[] }> = {
    admin: { items: menu.filter((m) => !['My Section', 'My Classes'].includes(m)), groups: headings },
    ict: {
        items: ['Dashboard', 'New Enrollment', 'Change Requests', 'Learners', 'School Years', 'User Accounts'],
        groups: ['Enrollment', 'Administration'],
    },
    registrar: {
        items: ['Dashboard', 'Reports', 'New Enrollment', 'Change Requests', 'Learners', 'User Accounts'],
        groups: ['Enrollment', 'Administration'],
    },
    keyteacher: { items: ['Dashboard', 'Learners', 'Sections', 'Assign to Sections', 'Strands'], groups: ['Enrollment', 'Sections'] },
    adviser: { items: ['Dashboard', 'My Section', 'New Enrollment', 'Learners'], groups: ['Enrollment'] },
    subject: { items: ['Dashboard', 'My Classes'], groups: [] },
};

// Whole names only: "Sections" must not match "Assign to Sections", and the
// Change Requests link also carries its count.
const linkName = (item: string) => new RegExp(`^${item}( \\d+\\+? waiting)?$`);

for (const [username, { items, groups }] of Object.entries(expected)) {
    test(`${username} sees only their menu items, grouped`, async ({ page }) => {
        await login(page, username);
        const nav = page.getByRole('navigation', { name: 'Main' }).first();
        await expect(nav).toBeVisible();
        for (const item of menu) {
            if (items.includes(item)) await expect(nav.getByRole('link', { name: linkName(item) })).toBeVisible();
            else await expect(nav.getByRole('link', { name: linkName(item) })).toHaveCount(0);
        }
        for (const heading of headings) {
            await expect(nav.getByRole('group', { name: heading, exact: true })).toHaveCount(groups.includes(heading) ? 1 : 0);
        }
    });
}

test('only the Administrator opens the audit log', async ({ page }) => {
    for (const username of ['registrar', 'ict', 'keyteacher', 'adviser']) {
        await login(page, username);
        expect((await page.goto('/audit-log'))?.status(), username).toBe(403);
        await page.context().clearCookies();
    }
    await login(page, 'admin');
    expect((await page.goto('/audit-log'))?.status()).toBe(200);
});

test('typing a forbidden address is refused by the server', async ({ page }) => {
    await login(page, 'subject');
    for (const url of [
        '/users',
        '/enrollments',
        '/enrollments/create',
        '/change-requests',
        '/sections',
        '/reports',
        '/analytics',
        '/school-years',
        '/audit-log',
        '/imports',
        '/backup',
    ]) {
        const response = await page.goto(url);
        expect(response?.status(), url).toBe(403);
    }
});
