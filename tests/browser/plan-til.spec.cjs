const { test, expect } = require('@playwright/test');

const plans = { version: 3, deletedChains: [], chains: [
    { id: 'line', head: 'a', category: 'personal', name: '리액트 공부', nodes: [
        { id: 'a', text: 'useEffect 정리', completed: true, next: 'b', notes: [
            { id: 'n1', text: '의존성 배열이 비면 처음 한 번만 실행' },
            { id: 'n2', text: 'cleanup은\n다음 실행 전에 호출' }
        ] },
        { id: 'b', text: '공식 문서 읽기', completed: false, next: 'c' },
        { id: 'c', text: '커스텀 훅 만들기', completed: false, next: null, notes: [{ id: 'n3', text: '이름은 use로 시작' }] }
    ] },
    { id: 'plain', head: 'p', category: 'personal', name: '메모 없는 라인', nodes: [
        { id: 'p', text: '산책', completed: false, next: null }
    ] }
] };
// An existing TIL record, so the category field can suggest and reuse "React".
const existingTil = { version: 3, records: [{ id: 'old', title: '예전 기록', category: 'React', date: '2026-12-01', location: 'desk', content: '내용' }] };

const tilRecords = page => page.evaluate(() => JSON.parse(localStorage.getItem('learningRecords') || '{"records":[]}').records);
const openButton = page => page.getByRole('button', { name: '리액트 공부 TIL로 보내기', exact: true });

async function start(page) {
    await page.clock.install({ time: new Date('2026-12-05T10:00:00') });
    await page.route('https://**', route => route.abort());
    await page.goto('/plan/');
    await page.evaluate(([plans, til]) => {
        localStorage.clear();
        localStorage.setItem('linkedPlans.v3', JSON.stringify(plans));
        localStorage.setItem('learningRecords', JSON.stringify(til));
    }, [plans, existingTil]);
    await page.reload();
    await expect(page.locator('.chain-group')).toHaveCount(2);
}

test('a line posts its chosen elements and their notes to the TIL desk as one record, then marks them sent', async ({ page }) => {
    await start(page);
    // Only a line with notes offers it.
    await expect(page.getByRole('button', { name: '메모 없는 라인 TIL로 보내기' })).toHaveCount(0);
    await openButton(page).click();
    await expect(openButton(page)).toHaveAttribute('aria-expanded', 'true');

    // Elements with notes come ticked; the title starts as the line name.
    const panel = page.locator('.til-form');
    const picks = panel.locator('.til-item input');
    await expect(panel.locator('.til-item-text')).toHaveText(['useEffect 정리', '공식 문서 읽기', '커스텀 훅 만들기']);
    await expect(panel.locator('.til-item-meta')).toHaveText(['메모 2개', '메모 없음', '메모 1개']);
    await expect(picks.nth(0)).toBeFocused();
    expect(await picks.evaluateAll(inputs => inputs.map(input => input.checked))).toEqual([true, false, true]);
    await expect(panel.locator('.til-title-input')).toHaveValue('리액트 공부');
    await expect(panel.locator('.til-submit')).toHaveText('데스크에 올리기 · 2개');
    await picks.nth(1).check();
    await expect(panel.locator('.til-submit')).toHaveText('데스크에 올리기 · 3개');
    await expect(panel.locator('.til-category-options option')).toHaveCount(1);
    await expect(panel.locator('.til-category-options option')).toHaveAttribute('value', 'React');

    // Choices survive a redraw of the board (here: checking an element off).
    await panel.locator('.til-title-input').fill('React 훅 정리');
    await panel.locator('.til-category-input').fill('  react ');
    await page.locator('#toggle-line--b').check();
    await expect(page.locator('.til-title-input')).toHaveValue('React 훅 정리');
    await expect(page.locator('.til-submit')).toHaveText('데스크에 올리기 · 3개');
    await page.locator('.til-submit').click();

    await expect(page.locator('.til-form')).toHaveCount(0);
    const notice = page.locator('.til-notice');
    await expect(notice).toContainText('‘React 훅 정리’ 기록을 TIL 데스크에 올렸습니다.');
    await expect(notice).toBeFocused();
    await expect(page.locator('#liveMessage')).toHaveText('‘React 훅 정리’ 기록을 TIL 데스크에 올렸습니다.');
    const records = await tilRecords(page);
    expect(records.map(record => record.id)).toHaveLength(2);
    expect(records[0]).toMatchObject({
        title: 'React 훅 정리', category: 'React', date: '2026-12-05', location: 'desk', contentFormat: 'tiptap-v1', review: null
    });
    expect(records[0].richContent.content.map(block => block.type)).toEqual(['heading', 'bulletList', 'heading', 'heading', 'bulletList']);
    await expect(notice.getByRole('link', { name: 'TIL에서 다듬기' })).toHaveAttribute('href', `../learning/?edit=${records[0].id}`);

    // Sent notes are tagged, and stay tagged after a reload.
    await expect(page.locator('.node-note .node-note-til')).toHaveCount(3);
    await page.reload();
    await expect(page.locator('.node-note-til')).toHaveCount(3);
    await expect(page.locator('.til-notice')).toHaveCount(0);

    // Next time nothing is ticked, so the same notes are not posted twice by accident.
    await openButton(page).click();
    await expect(page.locator('.til-item input:checked')).toHaveCount(0);
    await expect(page.locator('.til-item-meta')).toHaveText(['메모 2개 · TIL 보냄', '메모 없음', '메모 1개 · TIL 보냄']);
    await expect(page.locator('.til-form-help')).toContainText('모두 TIL로 보냈어요');
    await page.locator('.til-submit').click();
    await expect(page.locator('.til-error')).toHaveText('보낼 요소를 하나 이상 골라 주세요.');
    await expect(page.locator('.til-item input').first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('.til-form')).toHaveCount(0);
    await expect(openButton(page)).toBeFocused();
    expect(await tilRecords(page)).toHaveLength(2);

    // A new note puts its element back in the default choice.
    await page.getByRole('button', { name: '커스텀 훅 만들기 아래에 메모 달기', exact: true }).click();
    await page.locator('.note-input').fill('최상위에서만 호출');
    await page.locator('.note-input').press('Enter');
    await openButton(page).click();
    await expect(page.locator('.til-item-meta').nth(2)).toHaveText('메모 2개 · 새 메모 1개');
    expect(await page.locator('.til-item input').evaluateAll(inputs => inputs.map(input => input.checked))).toEqual([false, false, true]);

    // Opening another form closes the panel.
    await page.getByRole('button', { name: '공식 문서 읽기 아래에 메모 달기', exact: true }).click();
    await expect(page.locator('.til-form')).toHaveCount(0);
});

test('the posted record sits on the TIL desk with headings and notes, and its link opens it in the editor', async ({ page }) => {
    await start(page);
    await openButton(page).click();
    await page.locator('.til-submit').click();
    await page.locator('.til-notice-link').click();
    await expect(page).toHaveURL(/\/learning\/\?edit=/);
    await expect(page.locator('#learningTitle')).toHaveValue('리액트 공부');

    const card = page.locator('.record-card').filter({ has: page.locator('.record-title', { hasText: '리액트 공부' }) });
    await expect(card.locator('.record-content h3')).toHaveText(['useEffect 정리', '커스텀 훅 만들기']);
    await expect(card.locator('.record-content li')).toHaveCount(3);
    await expect(card.locator('.record-content li').first()).toHaveText('의존성 배열이 비면 처음 한 번만 실행');
    await expect(card.locator('.record-content li').nth(1).locator('br')).toHaveCount(1);
});

test('signed in, the record goes to the account and a failed save keeps the panel for another try', async ({ page }) => {
    // The fake server from sync.spec: kept in localStorage under testCloud:<key>.
    await page.addInitScript(() => {
        const read = key => JSON.parse(localStorage.getItem(`testCloud:${key}`) || 'null');
        const write = (key, data) => localStorage.setItem(`testCloud:${key}`, JSON.stringify(data));
        Object.defineProperty(window, 'AppBackend', {
            configurable: true,
            set(backend) {
                Object.defineProperty(window, 'AppBackend', { configurable: true, value: {
                    ...backend,
                    loadUserData: async (key, data) => {
                        if (read(key) === null) write(key, data);
                        return { data: read(key), user: { id: 'test-user' }, mode: 'cloud' };
                    },
                    saveUserData: async (key, data) => { write(key, data); return true; },
                    hasPendingSave: () => false,
                    mutateUserData: async (key, mutate) => {
                        const failures = Number(localStorage.getItem('testCloud:fail') || 0);
                        if (failures > 0) {
                            localStorage.setItem('testCloud:fail', String(failures - 1));
                            throw new Error('network down');
                        }
                        const data = await mutate(read(key));
                        write(key, data);
                        return data;
                    }
                } });
            }
        });
    });
    await page.route('https://**', route => route.abort());
    await page.goto('/plan/');
    await page.evaluate(([plans, til]) => {
        localStorage.clear();
        localStorage.setItem('testCloud:plans', JSON.stringify(plans));
        localStorage.setItem('testCloud:learning', JSON.stringify(til));
    }, [plans, existingTil]);
    await page.reload();
    await expect(page.locator('.chain-group')).toHaveCount(2);
    const cloudTil = () => page.evaluate(() => JSON.parse(localStorage.getItem('testCloud:learning')).records);

    await openButton(page).click();
    await page.locator('.til-title-input').fill('클라우드 TIL');
    await page.evaluate(() => localStorage.setItem('testCloud:fail', '1'));
    await page.locator('.til-submit').click();
    await expect(page.locator('.til-error')).toHaveText('TIL에 올리지 못했습니다. 잠시 후 다시 시도해 주세요.');
    await expect(page.locator('.til-submit')).toBeEnabled();
    await expect(page.locator('.til-title-input')).toHaveValue('클라우드 TIL');
    await expect(page.locator('.node-note-til')).toHaveCount(0);
    expect(await cloudTil(page)).toHaveLength(1);

    await page.locator('.til-submit').click();
    await expect(page.locator('.til-notice')).toBeVisible();
    const records = await cloudTil(page);
    expect(records.map(record => record.title)).toEqual(['클라우드 TIL', '예전 기록']);
    expect(records[0].location).toBe('desk');
    await expect(page.locator('.node-note-til')).toHaveCount(3);
});
