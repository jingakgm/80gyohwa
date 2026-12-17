import { CONFIG } from './config.js';
import { renderSkeletons, fetchLibraryData } from './library.js';
import { setupViewerEvents } from './viewer.js';

function initTheme() {
    const savedTheme = localStorage.getItem('kyohwa-theme') || 'light';
    applyTheme(savedTheme);

    document.querySelectorAll('.theme-toggle-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const isDark = document.documentElement.classList.contains('dark');
            applyTheme(isDark ? 'light' : 'dark');
        });
    });
}

function applyTheme(theme) {
    const isDark = theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);

    document.querySelectorAll('.theme-icon').forEach(icon => {
        icon.setAttribute('data-lucide', isDark ? 'sun' : 'moon');
    });

    localStorage.setItem('kyohwa-theme', theme);
    if (window.lucide) window.lucide.createIcons();
}

async function sha256Hex(text) {
    const data = new TextEncoder().encode(text);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hashBuffer))
        .map(b => b.toString(16).padStart(2, '0'))
        .join('');
}

async function initVisitorCounter() {
    if (!CONFIG.visitorApiUrl) return;

    const todayEl = document.getElementById('todayVisitors');
    const totalEl = document.getElementById('totalVisitors');
    if (!todayEl || !totalEl) return;

    try {
        let ipHash = '';
        try {
            const ipRes = await fetch('https://api.ipify.org?format=json');
            if (ipRes.ok) {
                const { ip } = await ipRes.json();
                ipHash = await sha256Hex(ip);
            }
        } catch (e) {
            console.warn('IP lookup skipped:', e);
        }

        const query = ipHash ? `?ipHash=${encodeURIComponent(ipHash)}` : '';
        const res = await fetch(`${CONFIG.visitorApiUrl}${query}`);
        if (!res.ok) return;

        const data = await res.json();
        todayEl.textContent = Number(data.today ?? 0).toLocaleString('ko-KR');
        totalEl.textContent = Number(data.total ?? 0).toLocaleString('ko-KR');
    } catch (error) {
        console.warn('Visitor Counter Error:', error);
    }
}

let deferredPrompt = null;

function setupPWA() {
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('./sw.js').catch(err => console.log('SW failed', err));
    }

    const installBtn = document.getElementById('installBtn');
    if (!installBtn) return;

    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferredPrompt = e;
        installBtn.classList.remove('hidden');
    });

    installBtn.addEventListener('click', async () => {
        if (!deferredPrompt) return;
        deferredPrompt.prompt();
        const { outcome } = await deferredPrompt.userChoice;
        if (outcome === 'accepted') installBtn.classList.add('hidden');
        deferredPrompt = null;
    });
}

document.addEventListener('DOMContentLoaded', () => {
    renderSkeletons();
    initTheme();
    if (window.lucide) window.lucide.createIcons();
    setupPWA();
    setupViewerEvents();
    fetchLibraryData();
    initVisitorCounter();
});