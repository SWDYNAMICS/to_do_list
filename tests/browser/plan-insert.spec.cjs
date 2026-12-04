const { test, expect } = require('@playwright/test');

const texts = ['씻기', '밥 먹기', '산책'];
const line = { id: 'line', head: 'n0', category: 'personal', name: '아침 루틴', nodes: texts.map((text, index) => ({
    id: `n${index}`, text, completed: false, next: index < texts.length - 1 ? `n${index + 1}` : null })) };
const savedTexts = page => page.evaluate(() => {
    const chain = JSON.parse(localStorage.getItem('linkedPlans.v3')).chains[0];
    return chain.nodes.map(node => node.text);
});

test.beforeEach(async ({ page }) => {
    await page.route('https://**', route => route.abort());
    await page.goto('/plan/');
    await page.evaluate(data => localStorage.setItem('linkedPlans.v3', JSON.stringify(data)),
        { version: 3, deletedChains: [], chains: [line] });
    await page.reload();
    await expect(page.locator('.node-title')).toHaveText(texts);
});

test('a + sits on every arrow between cards and inserts there; the tile after the last card appends', async ({ page }) => {
    const titles = page.locator('#chain-line .node-title');
    await expect(page.locator('#chain-line .node-actions .action-button')).toHaveCount(12);
    await expect(page.locator('#chain-line .node-insert')).toHaveCount(2);
    await expect(page.locator('#chain-line .plan-node.is-tail .node-insert')).toHaveCount(0);
    await expect(page.locator('#chain-line .plan-list > :last-child')).toHaveClass(/plan-append/);

    const between = page.getByRole('button', { name: '씻기 뒤에 계획 추가', exact: true });
    await between.click();
    await expect(between).toHaveAttribute('aria-expanded', 'true');
    const input = page.getByPlaceholder('사이에 넣을 계획');
    await expect(input).toBeFocused();
    await input.press('Escape');
    await expect(input).toHaveCount(0);
    await expect(page.getByRole('button', { name: '씻기 뒤에 계획 추가', exact: true })).toBeFocused();

    await page.getByRole('button', { name: '씻기 뒤에 계획 추가', exact: true }).click();
    await page.getByPlaceholder('사이에 넣을 계획').fill('물 마시기');
    await page.getByPlaceholder('사이에 넣을 계획').press('Enter');
    await expect(titles).toHaveText(['씻기', '물 마시기', '밥 먹기', '산책']);
    await expect(page.locator('#chain-line .node-card').nth(1)).toBeFocused();
    await expect(page.locator('#chain-line .node-insert')).toHaveCount(3);

    const append = page.getByRole('button', { name: '아침 루틴 끝에 계획 추가', exact: true });
    await append.click();
    const endInput = page.getByPlaceholder('끝에 이어 붙일 계획');
    await expect(endInput).toBeFocused();
    await expect(page.locator('#chain-line .plan-append.is-open .insert-form')).toHaveCount(1);
    await page.locator('.plan-append .insert-cancel').click();
    await expect(append).toBeFocused();
    await append.click();
    await endInput.fill('독서');
    await endInput.press('Enter');
    await expect(titles).toHaveText(['씻기', '물 마시기', '밥 먹기', '산책', '독서']);
    await expect(page.locator('#chain-line .plan-node.is-tail .node-title')).toHaveText('독서');
    expect(await savedTexts(page)).toEqual(['씻기', '물 마시기', '밥 먹기', '산책', '독서']);

    await page.reload();
    await expect(titles).toHaveText(['씻기', '물 마시기', '밥 먹기', '산책', '독서']);
});

test('on a desktop the + shows while pointing at its card, and moving to the end stops before the tile', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const plus = page.locator('#chain-line .node-insert').first();
    await page.mouse.move(5, 5);
    await expect(plus).toHaveCSS('opacity', '0');
    await page.locator('#chain-line .node-card').first().hover();
    await expect(plus).toHaveCSS('opacity', '1');
    const card = await page.locator('#chain-line .node-card').first().boundingBox();
    const next = await page.locator('#chain-line .node-card').nth(1).boundingBox();
    const box = await plus.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(card.x + card.width - box.width / 2);
    expect(box.x + box.width).toBeLessThanOrEqual(next.x + box.width / 2);

    await page.getByRole('button', { name: '씻기 순서 이동', exact: true }).press('End');
    await expect(page.locator('#chain-line .node-title')).toHaveText(['밥 먹기', '산책', '씻기']);
    await expect(page.locator('#chain-line .plan-list > :last-child')).toHaveClass(/plan-append/);
    expect(await savedTexts(page)).toEqual(['밥 먹기', '산책', '씻기']);
});

test.describe('on a touch phone', () => {
    test.use({ viewport: { width: 320, height: 800 }, hasTouch: true, isMobile: true });

    test('every + is visible, easy to tap and sits between the two cards it joins', async ({ page }) => {
        const pluses = page.locator('#chain-line .node-insert');
        await expect(pluses).toHaveCount(2);
        for (const plus of await pluses.all()) await expect(plus).toHaveCSS('opacity', '1');
        // Measure cards and buttons together once the web font has settled the card heights.
        const layout = await page.evaluate(async () => {
            await document.fonts.ready;
            const rect = element => element.getBoundingClientRect().toJSON();
            return {
                cards: [...document.querySelectorAll('#chain-line .node-card')].map(rect),
                pluses: [...document.querySelectorAll('#chain-line .node-insert')].map(rect),
                tile: rect(document.querySelector('#chain-line .plan-append-button')),
                fits: document.documentElement.scrollWidth <= innerWidth
            };
        });
        layout.pluses.forEach((box, index) => {
            expect(box.width).toBeGreaterThanOrEqual(32);
            expect(box.top).toBeGreaterThanOrEqual(layout.cards[index].bottom);
            expect(box.bottom).toBeLessThanOrEqual(layout.cards[index + 1].top);
            expect(box.right).toBeLessThanOrEqual(320);
        });
        expect(layout.tile.height).toBeGreaterThanOrEqual(44);
        expect(layout.tile.top).toBeGreaterThan(layout.cards[2].bottom);
        expect(layout.fits).toBe(true);
    });
});
