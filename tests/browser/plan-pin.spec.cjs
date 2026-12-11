const { test, expect } = require('@playwright/test');

const node = (id, text, next) => ({ id, text, completed: false, notes: [], next });
const line = (id, name, texts) => ({
    id, head: `${id}-0`, category: 'personal', createdAt: '2026-12-01T09:00:00.000Z', name,
    nodes: texts.map((text, index) => node(`${id}-${index}`, text, index < texts.length - 1 ? `${id}-${index + 1}` : null))
});

// Stored order, newest first: 장보기, 글쓰기, then an unnamed line shown as 라인 03.
const plans = {
    version: 3,
    chains: [line('shop', '장보기', ['우유', '계란']), line('blog', '글쓰기', ['초안']), line('move', '', ['견적 받기'])],
    deletedChains: []
};

const titles = page => page.locator('.chain-title');
const stored = page => page.evaluate(() => JSON.parse(localStorage.getItem('linkedPlans.v3')));

test.beforeEach(async ({ page }) => {
    await page.route('https://**', route => route.abort());
    await page.goto('/plan/');
    await page.evaluate(data => {
        localStorage.setItem('linkedPlans.v3', JSON.stringify(data));
        localStorage.removeItem('linkedPlans.activeCategory.v1');
    }, plans);
    await page.reload();
    await expect(titles(page)).toHaveText(['장보기', '글쓰기', '라인 03']);
});

test('a pinned line moves to the top, the latest pin first, and returns to its place when unpinned', async ({ page }) => {
    const pinMove = page.locator('#pin-move');
    await expect(pinMove).toHaveAttribute('aria-pressed', 'false');
    await expect(pinMove).toHaveAccessibleName('라인 03 맨 위에 고정');

    // Focus follows the line to the top, and an unnamed line keeps its number.
    await pinMove.click();
    await expect(titles(page)).toHaveText(['라인 03', '장보기', '글쓰기']);
    await expect(pinMove).toHaveAttribute('aria-pressed', 'true');
    await expect(pinMove).toBeFocused();
    await expect(page.locator('#chain-move')).toHaveClass(/is-pinned/);
    await expect(page.locator('#liveMessage')).toHaveText('‘라인 03’ 라인을 맨 위에 고정했습니다.');

    await page.locator('#pin-blog').click();
    await expect(titles(page)).toHaveText(['글쓰기', '라인 03', '장보기']);

    await page.reload();
    await expect(titles(page)).toHaveText(['글쓰기', '라인 03', '장보기']);
    const pins = Object.fromEntries((await stored(page)).chains.map(chain => [chain.id, chain.pinnedAt ?? null]));
    expect(pins.shop).toBeNull();
    expect(Date.parse(pins.blog)).toBeGreaterThan(Date.parse(pins.move));

    await page.locator('#pin-blog').click();
    await expect(titles(page)).toHaveText(['라인 03', '장보기', '글쓰기']);
    await expect(page.locator('#pin-blog')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#pin-blog')).toBeFocused();
    expect((await stored(page)).chains.find(chain => chain.id === 'blog').pinnedAt).toBeUndefined();
});

test('deleting a pinned line moves focus to the line now shown in its place', async ({ page }) => {
    await page.locator('#pin-move').click();
    await expect(titles(page)).toHaveText(['라인 03', '장보기', '글쓰기']);
    await page.getByRole('button', { name: '라인 03 전체 삭제' }).click();
    await expect(titles(page)).toHaveText(['장보기', '글쓰기']);
    await expect(page.locator('#chain-shop')).toBeFocused();
});

test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test('the pin fits the line heading without scrolling sideways', async ({ page }) => {
        await page.locator('#pin-blog').click();
        await expect(titles(page)).toHaveText(['글쓰기', '장보기', '라인 03']);
        const box = await page.locator('#pin-blog').boundingBox();
        expect(box.width).toBeGreaterThanOrEqual(40);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
});
