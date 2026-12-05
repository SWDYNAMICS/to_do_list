// Korean input on macOS: while the last syllable is still being composed (underlined), a mouse click
// can be used up committing that syllable and never reach the page, so a form button needs a second
// click. If a composition ends with no key pressed, the field still focused and the pointer resting on
// one of that field's form buttons, the click was meant for that button, so press it.
(function recoverImeClicks() {
    const mouse = window.matchMedia?.('(hover: hover) and (pointer: fine)');
    // A key that ends a syllable (Space, Enter, an arrow…) arrives within a few ms of compositionend,
    // before it in Chrome and after it in Safari.
    const KEY_WINDOW_MS = 50;
    let lastKeyAt = -Infinity;

    document.addEventListener('keydown', () => { lastKeyAt = performance.now(); }, true);

    document.addEventListener('compositionend', event => {
        const field = event.target;
        const form = field?.form;
        if (!form || !mouse?.matches) return;
        const endedAt = performance.now();
        window.setTimeout(() => {
            if (lastKeyAt >= endedAt - KEY_WINDOW_MS) return;
            // If the click did reach the page, focus has already left the field and the click handles itself.
            if (!field.isConnected || document.activeElement !== field || !document.hasFocus()) return;
            const button = [...form.querySelectorAll('button')].find(item => !item.disabled && item.matches(':hover'));
            button?.click();
        }, KEY_WINDOW_MS);
    }, true);
})();
