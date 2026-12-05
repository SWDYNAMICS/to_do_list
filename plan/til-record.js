// Turns chosen elements of a plan line, with their notes, into one record for the TIL desk.
// The record has the same shape the TIL page saves (learning/learning.js addRecord).
(function initializePlanTilRecord() {
    // The TIL form's own limits.
    const TITLE_MAX_LENGTH = 80;
    const CATEGORY_MAX_LENGTH = 30;

    // Lines of a note stay lines inside one paragraph, as the TIL editor keeps pasted plain text.
    function inline(text) {
        return text.split(/\r?\n/).flatMap((line, index) => [
            ...(index ? [{ type: 'hardBreak' }] : []),
            ...(line ? [{ type: 'text', text: line }] : [])
        ]);
    }

    // An element is worth sending while it has a note that has not been to TIL yet.
    const hasUnsentNote = node => (node.notes || []).some(note => !note.tilAt);

    // Each element becomes a small heading with its notes listed below it, in line order.
    function buildRecord({ id, title, category = '', date, nodes }) {
        const blocks = nodes.flatMap(node => {
            const notes = node.notes || [];
            return [
                { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: node.text }] },
                ...(notes.length ? [{
                    type: 'bulletList',
                    content: notes.map(note => ({ type: 'listItem', content: [{ type: 'paragraph', content: inline(note.text) }] }))
                }] : [])
            ];
        });
        return {
            id,
            title: title.trim().slice(0, TITLE_MAX_LENGTH),
            category: category.slice(0, CATEGORY_MAX_LENGTH),
            date,
            location: 'desk', // TilRecordData.LOCATION.DESK
            content: nodes.flatMap(node => [node.text, ...(node.notes || []).map(note => note.text)]).join('\n\n'),
            contentFormat: 'tiptap-v1',
            richContent: { type: 'doc', content: blocks },
            review: null
        };
    }

    window.PlanTilRecord = Object.freeze({ TITLE_MAX_LENGTH, CATEGORY_MAX_LENGTH, hasUnsentNote, buildRecord });
})();
