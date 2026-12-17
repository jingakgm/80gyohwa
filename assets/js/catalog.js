import { CONFIG, encodeRelativePath, parseCSV } from './config.js';

const MARK_LABELS = {
    new: 'NEW',
    popular: '인기'
};

const MARK_PRIORITY = {
    NEW: 1,
    인기: 2
};

function getTodayKST() {
    const kst = new Date(Date.now() + 9 * 60 * 60 * 1000);
    return kst.toISOString().slice(0, 10);
}

function getActiveMarkLabel(mark, markPeriod) {
    const key = (mark || '').trim().toLowerCase();
    const label = MARK_LABELS[key];
    if (!label) return '';

    const period = (markPeriod || '').trim();
    if (!period) return label;

    const [start, end] = period.split('~').map(s => s.trim());
    const today = getTodayKST();

    if (start && today < start) return '';
    if (end && today > end) return '';
    return label;
}

export async function loadLibraryTree() {
    const cacheBust = `?t=${Date.now()}`;
    const [catRes, bookRes] = await Promise.all([
        fetch(`${CONFIG.categoriesCsv}${cacheBust}`),
        fetch(`${CONFIG.catalogCsv}${cacheBust}`)
    ]);

    if (!catRes.ok) throw new Error(`categories.csv 조회 실패 (HTTP ${catRes.status})`);
    if (!bookRes.ok) throw new Error(`catalog.csv 조회 실패 (HTTP ${bookRes.status})`);

    const rawCategories = parseCSV(await catRes.text());
    const rawBooks = parseCSV(await bookRes.text());

    return buildLibraryTree(rawCategories, rawBooks);
}

function buildLibraryTree(rawCategories, rawBooks) {
    const catMap = new Map();

    rawCategories
        .filter(c => (c.visible || 'Y').toUpperCase() === 'Y' && c.id)
        .forEach(c => {
            catMap.set(c.id, {
                id: c.id,
                parentId: c.parent_id || '',
                name: c.name || c.id,
                folder: c.folder || '',
                order: Number(c.order) || 9999,
                children: [],
                books: []
            });
        });

    function resolveCategoryFolder(cat) {
        const parentFolder = (cat.parentId && catMap.has(cat.parentId))
            ? resolveCategoryFolder(catMap.get(cat.parentId))
            : '';
        return [parentFolder, cat.folder].filter(Boolean).join('/');
    }

    catMap.forEach(cat => {
        cat.resolvedFolder = resolveCategoryFolder(cat);
    });

    rawBooks
        .filter(b => (b.visible || 'Y').toUpperCase() === 'Y' && b.category_id && catMap.has(b.category_id))
        .forEach(b => {
            const cat = catMap.get(b.category_id);
            const bookFolder = b.book_folder || b.title;
            const pathSegments = [
                ...cat.resolvedFolder.split('/').filter(Boolean),
                ...bookFolder.split('/').filter(Boolean)
            ];

            cat.books.push({
                categoryId: cat.id,
                categoryName: cat.name,
                title: b.title || bookFolder,
                pathSegments,
                order: Number(b.order) || 9999,
                pageCount: parseInt(b.page_count, 10) || 0,
                markLabel: getActiveMarkLabel(b.mark, b.mark_period),
                defaultThumb: encodeRelativePath(CONFIG.rootPath, ...pathSegments, 'thumbs', 'page-001.webp')
            });
        });

    const roots = [];
    catMap.forEach(cat => {
        cat.books.sort((a, b) => {
            const priorityA = MARK_PRIORITY[a.markLabel] ?? 3;
            const priorityB = MARK_PRIORITY[b.markLabel] ?? 3;
            if (priorityA !== priorityB) return priorityA - priorityB;
            return a.order - b.order;
        });

        if (cat.parentId && catMap.has(cat.parentId)) {
            catMap.get(cat.parentId).children.push(cat);
        } else {
            roots.push(cat);
        }
    });

    function sortAndPrune(nodes) {
        nodes.sort((a, b) => a.order - b.order);
        return nodes.filter(node => {
            node.children = sortAndPrune(node.children);
            return node.books.length > 0 || node.children.length > 0;
        });
    }

    return sortAndPrune(roots);
}