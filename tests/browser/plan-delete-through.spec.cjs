const { test, expect } = require('@playwright/test');

const line = { id: 'line', head: 'a', category: 'personal', name: '아침 루틴', createdAt: '2026-12-01T00:00:00.000Z', nodes: [
    { id: 'a', text: '씻기', completed: true, next: 'b' },
    { id: 'b', text: '밥 먹기', completed: true, notes: [{ id: 'n1', text: '계란 두 개' }], next: 'c' },
    { id: 'c', text: '산책', completed: false, next: 'd' },
    { id: 'd', text: '독서', completed: false, notes: [{ id: 'n2', text: '30쪽' }], next: null }
] };
const other = { id: 'other', head: 'x', category: 'personal', name: '다른 라인', nodes: [{ id: 'x', text: '남는 라인', completed: false, next: null }] };
const luminance = color => color.match(/[\d.]+/g).slice(0, 3).map(Number).map(value => {
    const s = value / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
const contrast = (a, b) => {
    const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (high + 0.05) / (low + 0.05);
};
const saved = page => page.evaluate(() => JSON.parse(localStorage.getItem('linkedPlans.v3')));

test.beforeEach(async ({ page }) => {
    await page.route('https://**', route => route.abort());
    await page.goto('/plan/');
    await page.evaluate(data => localStorage.setItem('linkedPlans.v3', JSON.stringify(data)),
        { version: 3, deletedChains: [], chains: [line, other] });
    await page.reload();
    await expect(page.locator('.node-title')).toHaveCount(5);
});

test('deleting through an element asks first, then moves the start of the line and its notes to the history', async ({ page }) => {
    const titles = page.locator('#chain-line .node-title');
    const button = page.getByRole('button', { name: '처음부터 산책까지 삭제', exact: true });
    let message = '';
    page.once('dialog', dialog => { message = dialog.message(); dialog.dismiss(); });
    await button.click();
    expect(message).toContain('처음부터 ‘산책’까지 3개 계획을 삭제할까요?');
    await expect(titles).toHaveText(['씻기', '밥 먹기', '산책', '독서']);
    expect((await saved(page)).deletedChains).toEqual([]);

    page.once('dialog', dialog => dialog.accept());
    await button.click();
    await expect(titles).toHaveText(['독서']);
    await expect(page.locator('#chain-line .chain-title')).toHaveText('아침 루틴');
    await expect(page.locator('#chain-line .node-note-text')).toHaveText('30쪽');
    await expect(page.locator('#chain-line .node-card').first()).toBeFocused();
    await expect(page.locator('#chain-other .node-title')).toHaveText('남는 라인');
    await expect(page.locator('#liveMessage')).toContainText('3개 계획을 삭제 내역으로 옮겼습니다');

    const data = await saved(page);
    expect(data.chains[0].nodes.map(node => node.text)).toEqual(['독서']);
    expect(data.deletedChains[0]).toMatchObject({ name: '아침 루틴', partial: true,
        createdAt: '2026-12-01T00:00:00.000Z', items: ['씻기', '밥 먹기', '산책'], notes: [[], ['계란 두 개'], []] });

    await page.reload();
    await page.locator('#historyToggle').click();
    const entry = page.locator('.history-entry');
    await expect(entry.locator('.history-chain-name')).toHaveText('아침 루틴 일부 삭제');
    await expect(entry.locator('.history-partial-tag')).toHaveText('일부 삭제');
    await expect(entry.locator('p')).toHaveText('씻기 → 밥 먹기 → 산책');
    await expect(entry.locator('.history-note-item')).toHaveText('밥 먹기');
    await expect(entry.locator('.history-note')).toHaveText('계란 두 개');
});

test('the first element goes without a prompt and the last one takes the whole line', async ({ page }) => {
    page.on('dialog', dialog => { throw new Error(`unexpected dialog: ${dialog.message()}`); });
    await page.getByRole('button', { name: '처음부터 씻기까지 삭제', exact: true }).click();
    await expect(page.locator('#chain-line .node-title')).toHaveText(['밥 먹기', '산책', '독서']);
    page.removeAllListeners('dialog');

    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: '처음부터 독서까지 삭제', exact: true }).click();
    await expect(page.locator('#chain-line')).toHaveCount(0);
    await expect(page.locator('#chain-other')).toBeFocused();

    const data = await saved(page);
    expect(data.chains.map(chain => chain.id)).toEqual(['other']);
    expect(data.deletedChains.map(entry => [entry.items, entry.partial ?? false])).toEqual([
        [['밥 먹기', '산책', '독서'], false],
        [['씻기'], true]
    ]);
    expect(data.deletedChains[0].notes).toEqual([['계란 두 개'], [], ['30쪽']]);
    await page.locator('#historyToggle').click();
    await expect(page.locator('.history-entry').first().locator('.history-partial-tag')).toHaveCount(0);
    await expect(page.locator('.history-entry').nth(1).locator('.history-partial-tag')).toHaveCount(1);
});

for (const [label, viewport] of [['desktop', { width: 1280, height: 900 }], ['narrow desktop', { width: 800, height: 900 }], ['phone', { width: 320, height: 700 }]]) {
    test(`the four element actions and the drag handle stay inside the card on a ${label}`, async ({ page }) => {
        await page.setViewportSize(viewport);
        const card = page.locator('#chain-line .node-card').first();
        await card.hover();
        const box = await card.boundingBox();
        const buttons = card.locator('.node-actions .action-button');
        await expect(buttons).toHaveCount(4);
        for (const control of [...await buttons.all(), card.locator('.node-drag-handle')]) {
            const rect = await control.boundingBox();
            expect(rect.x).toBeGreaterThanOrEqual(box.x);
            expect(rect.x + rect.width).toBeLessThanOrEqual(box.x + box.width);
            expect(rect.width).toBeGreaterThanOrEqual(22);
        }
    });
}

test('the trash icon is red and the delete-through icon is purple, readable in both brightness modes', async ({ page }) => {
    const expected = { light: ['rgb(212, 42, 32)', 'rgb(124, 58, 237)'], dark: ['rgb(255, 107, 99)', 'rgb(180, 140, 255)'] };
    for (const mode of ['light', 'dark']) {
        await page.evaluate(value => localStorage.setItem('dailySpace.theme.v1', value), mode);
        await page.reload();
        await expect(page.locator('html')).toHaveAttribute('data-theme', mode);
        for (const index of [0, 2]) {
            const card = page.locator('#chain-line .node-card').nth(index);
            const colors = await card.evaluate(element => ({
                card: getComputedStyle(element).backgroundColor,
                trash: getComputedStyle(element.querySelector('.delete-button:not(.delete-through-button)')).color,
                through: getComputedStyle(element.querySelector('.delete-through-button')).color,
                edit: getComputedStyle(element.querySelector('.edit-button')).color
            }));
            expect([colors.trash, colors.through]).toEqual(expected[mode]);
            expect(colors.edit).not.toBe(colors.trash);
            expect(contrast(colors.trash, colors.card)).toBeGreaterThanOrEqual(3);
            expect(contrast(colors.through, colors.card)).toBeGreaterThanOrEqual(3);
        }
    }
});
