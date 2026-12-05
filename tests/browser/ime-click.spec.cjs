const { test, expect } = require('@playwright/test');

// On macOS the Korean input method can take a mouse click to commit the syllable it is still composing,
// so the page sees the composition end but no mousedown or click. These tests recreate that: the
// pointer moves onto a button, then the composition is committed with no mouse button or key event.
const line = { id: 'line', head: 'n0', category: 'personal', name: '아침 루틴', nodes: [
    { id: 'n0', text: '씻기', completed: false, next: 'n1' },
    { id: 'n1', text: '밥 먹기', completed: false, next: null }
] };

async function composeKorean(page, cdp, field, settled, composing) {
    await field.click();
    if (settled) await page.keyboard.insertText(settled);
    await cdp.send('Input.imeSetComposition', { text: composing, selectionStart: composing.length, selectionEnd: composing.length });
}

async function hover(page, locator) {
    const box = await locator.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
}

const commitByClickTakenByIme = (cdp, text) => cdp.send('Input.insertText', { text });

test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.route('https://**', route => route.abort());
    await page.goto('/plan/');
    await page.evaluate(data => localStorage.setItem('linkedPlans.v3', JSON.stringify(data)),
        { version: 3, deletedChains: [], chains: [line] });
    await page.reload();
    await expect(page.locator('.node-title')).toHaveText(['씻기', '밥 먹기']);
});

test('a click the input method spent finishing a syllable still presses 달기, 연결하기 and the new-line button once', async ({ page, context }) => {
    const cdp = await context.newCDPSession(page);

    await page.getByRole('button', { name: '씻기 아래에 메모 달기', exact: true }).click();
    await composeKorean(page, cdp, page.locator('.note-input'), '메', '모');
    await hover(page, page.locator('.note-submit'));
    await commitByClickTakenByIme(cdp, '모');
    await expect(page.locator('.node-note-text')).toHaveText(['메모']);
    await expect(page.locator('.note-form')).toHaveCount(0);

    await page.getByRole('button', { name: '씻기 뒤에 계획 추가', exact: true }).click();
    await composeKorean(page, cdp, page.getByPlaceholder('사이에 넣을 계획'), '물 마시', '기');
    await hover(page, page.locator('.insert-submit'));
    await commitByClickTakenByIme(cdp, '기');
    await expect(page.locator('#chain-line .node-title')).toHaveText(['씻기', '물 마시기', '밥 먹기']);
    await expect(page.locator('.insert-form')).toHaveCount(0);

    await composeKorean(page, cdp, page.locator('#planInput'), '저녁 산', '책');
    await hover(page, page.locator('#planForm button[type="submit"]'));
    await commitByClickTakenByIme(cdp, '책');
    await expect(page.locator('.chain-group')).toHaveCount(2);
    await expect(page.locator('.chain-group').first().locator('.node-title')).toHaveText('저녁 산책');
    await expect(page.locator('#planInput')).toHaveValue('');
});

test('the recovered click presses whichever form button the pointer is on, such as 취소', async ({ page, context }) => {
    const cdp = await context.newCDPSession(page);
    await page.getByRole('button', { name: '씻기 아래에 메모 달기', exact: true }).click();
    await composeKorean(page, cdp, page.locator('.note-input'), '메', '모');
    await hover(page, page.locator('.note-cancel'));
    await commitByClickTakenByIme(cdp, '모');
    await expect(page.locator('.note-form')).toHaveCount(0);
    await expect(page.locator('.node-note')).toHaveCount(0);
});

test('nothing is pressed when a key ends the syllable, when focus already left the field, or when the click reached the page', async ({ page, context }) => {
    const cdp = await context.newCDPSession(page);
    await page.getByRole('button', { name: '씻기 아래에 메모 달기', exact: true }).click();
    const input = page.locator('.note-input');

    // A key finishes the syllable while the pointer happens to rest on 달기.
    await composeKorean(page, cdp, input, '메', '모');
    await hover(page, page.locator('.note-submit'));
    await page.keyboard.down('Shift');
    await commitByClickTakenByIme(cdp, '모');
    await page.keyboard.up('Shift');
    await page.waitForTimeout(200);
    await expect(input).toHaveValue('메모');
    await expect(page.locator('.node-note')).toHaveCount(0);

    // Focus has already moved away when the syllable is committed.
    await input.fill('');
    await composeKorean(page, cdp, input, '메', '모');
    await hover(page, page.locator('.note-submit'));
    await input.evaluate(element => element.blur());
    await page.waitForTimeout(200);
    await expect(page.locator('.node-note')).toHaveCount(0);

    // A real click that reaches the page saves exactly one note.
    await input.fill('');
    await composeKorean(page, cdp, input, '메', '모');
    await hover(page, page.locator('.note-submit'));
    await page.mouse.down();
    await page.waitForTimeout(100);
    await page.mouse.up();
    await page.waitForTimeout(200);
    await expect(page.locator('.node-note-text')).toHaveText(['메모']);
});
