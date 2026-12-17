export const CONFIG = {
    username: 'jingakgm',
    repo: '80gyohwa',
    rootPath: 'books',
    spreadsDir: 'spreads',
    branch: 'main',
    categoriesCsv: './data/categories.csv',
    catalogCsv: './data/catalog.csv',
    visitorApiUrl: 'https://script.google.com/macros/s/AKfycbxgqGVaV-ktK0FUW1Qop9f_z5gxJIHW4xN3aejOYOENgEO-ho2DT6bIGfKWnGtgWOZT/exec'
     // Google Apps Script 웹 앱 URL 입력
};

export function naturalDescSort(a, b) {
    return b.name.localeCompare(a.name, 'ko', { numeric: true, sensitivity: 'base' });
}

export function naturalAscSort(a, b) {
    return a.name.localeCompare(b.name, 'ko', { numeric: true, sensitivity: 'base' });
}

export function encodeRelativePath(...segments) {
    return './' + segments.map(s => encodeURIComponent(s)).join('/');
}

export function buildContentsApiUrl(...segments) {
    const encoded = segments.map(s => encodeURIComponent(s)).join('/');
    return `https://api.github.com/repos/${CONFIG.username}/${CONFIG.repo}/contents/${encoded}?ref=${CONFIG.branch}`;
}

export function parseCSV(text) {
    const cleanText = text.replace(/^\uFEFF/, '').trim();
    if (!cleanText) return [];

    const rows = [];
    let current = '';
    let inQuotes = false;
    let row = [];

    for (let i = 0; i < cleanText.length; i++) {
        const ch = cleanText[i];
        const next = cleanText[i + 1];

        if (ch === '"' && inQuotes && next === '"') {
            current += '"';
            i++;
        } else if (ch === '"') {
            inQuotes = !inQuotes;
        } else if (ch === ',' && !inQuotes) {
            row.push(current.trim());
            current = '';
        } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
            if (ch === '\r' && next === '\n') i++;
            row.push(current.trim());
            if (row.some(cell => cell !== '')) rows.push(row);
            row = [];
            current = '';
        } else {
            current += ch;
        }
    }
    row.push(current.trim());
    if (row.some(cell => cell !== '')) rows.push(row);

    const headers = rows.shift();
    return rows.map(values => {
        const obj = {};
        headers.forEach((h, idx) => {
            obj[h] = values[idx] ?? '';
        });
        return obj;
    });
}