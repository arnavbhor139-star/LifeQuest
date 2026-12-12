const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname, '..', 'public', 'script.js'), 'utf8');

class FakeElement {
    constructor(tag = 'div') {
        this.tagName = tag;
        this.children = [];
        this.attributes = {};
        this.dataset = {};
        this.style = { setProperty() {} };
        this.listeners = {};
        this.classes = new Set();
        this.classList = {
            add: (...names) => names.forEach((name) => this.classes.add(name)),
            remove: (...names) => names.forEach((name) => this.classes.delete(name)),
            toggle: (name, force) => {
                const shouldAdd = force === undefined ? !this.classes.has(name) : force;
                if (shouldAdd) this.classes.add(name); else this.classes.delete(name);
                return shouldAdd;
            },
            contains: (name) => this.classes.has(name)
        };
        this.textContent = '';
        this.hidden = false;
        this.disabled = false;
        this.parentElement = null;
    }
    set className(value) { this.classes = new Set(String(value).split(/\s+/).filter(Boolean)); }
    get className() { return [...this.classes].join(' '); }
    setAttribute(name, value) { this.attributes[name] = String(value); }
    append(...items) { for (const item of items) { item.parentElement = this; this.children.push(item); } }
    replaceChildren(...items) { this.children = []; this.append(...items); }
    addEventListener(name, listener) { this.listeners[name] = listener; }
    closest(selector) { return selector === '.quest-card' ? this.card : null; }
    focus() {}
    get offsetWidth() { return 100; }
}

function createHarness({ initialPlayer, resultPlayer, previousLevel, earnedXP, achievementUnlock = false, initialAchievementUnlocked = false, pathname = '/', questTitle = 'Demo Quest', questDescription = 'Earn some XP', networkFailure = false }) {
    const ids = [
        'dashboard-status', 'demo-banner', 'mode-link', 'sound-toggle', 'username', 'player-level', 'xp-text', 'xp-detail', 'xp-fill', 'xp-section',
        'total-xp', 'current-streak', 'longest-streak', 'daily-quests', 'weekly-quests', 'achievements',
        'statistics-grid', 'personal-quest-stats', 'quest-filter', 'category-filter', 'difficulty-filter', 'quest-search', 'daily-heading', 'weekly-heading',
        'create-quest-button', 'quest-modal-close', 'quest-cancel', 'quest-form', 'quest-difficulty', 'quest-form-error', 'quest-modal', 'quest-modal-title', 'quest-save', 'xp-range-hint',
        'chart-xp', 'chart-activity', 'chart-daily', 'chart-weekly', 'progress-history',
        'celebration-overlay', 'celebration-particles', 'celebration-icon', 'celebration-eyebrow',
        'celebration-title', 'celebration-detail', 'celebration-copy', 'celebration-continue'
    ];
    const elements = Object.fromEntries(ids.map((id) => [id, new FakeElement()]));
    elements['quest-filter'].value = 'all'; elements['category-filter'].value = 'all'; elements['difficulty-filter'].value = 'all'; elements['quest-search'].value = '';
    elements['celebration-overlay'].hidden = true;
    elements['xp-fill'].parentElement = new FakeElement('div');
    const panel = new FakeElement('section');
    elements['celebration-overlay'].querySelector = () => panel;
    const document = {
        getElementById(id) { return elements[id]; },
        createElement(tag) { return new FakeElement(tag); },
        createElementNS(namespace, tag) { return new FakeElement(tag); },
        addEventListener() {}
    };

    let completed = false;
    const quest = { id: 12, title: questTitle, description: questDescription, xp_reward: earnedXP, category: 'Fitness', difficulty: 'Hard', frequency: 'Daily', completed: false, status: 'AVAILABLE', isCustom: true };
    const response = (data) => ({ ok: true, async json() { return data; } });
    const requestedUrls = [];
    const context = vm.createContext({
        document,
        window: { location: { pathname } },
        console: { error() {}, warn() {} },
        fetch: async (url, options = {}) => {
            requestedUrls.push(url);
            if (networkFailure) throw new Error('Network unavailable');
            const apiPath = url.startsWith('/api/demo/') ? url.replace('/api/demo', '/api') : url;
            if (apiPath.includes('/complete') && options.method === 'POST') {
                completed = true;
                return response({
                    earnedXP,
                    previousLevel,
                    player: resultPlayer,
                    streak: { currentStreak: 1, longestStreak: 3 },
                    quest: { id: 12, status: 'COMPLETED' }
                });
            }
            if (apiPath === '/api/player') return response({ player: completed ? resultPlayer : initialPlayer });
            if (apiPath === '/api/quests') return response({ quests: [
                { ...quest, completed, status: completed ? 'COMPLETED' : 'AVAILABLE' },
                { id: 13, title: 'Study Plan', description: 'Review notes', xp_reward: 20, category: 'Education', difficulty: 'Easy', frequency: 'Daily', completed: false, status: 'AVAILABLE', isCustom: true },
                { id: 14, title: 'System Fitness', description: 'A system mission', xp_reward: 20, category: 'Fitness', difficulty: 'Hard', frequency: 'Daily', completed: false, status: 'AVAILABLE', isCustom: false }
            ] });
            if (apiPath === '/api/streaks') return response({ currentStreak: 1, longestStreak: 3 });
            if (apiPath === '/api/achievements') return response({ achievements: [{ id: 3, title: 'Rising Star', description: 'Earn 500 XP', icon: '🚀', xp_requirement: 500, unlocked: completed ? achievementUnlock : initialAchievementUnlocked }] });
            if (apiPath === '/api/statistics') return response({
                stats: { totalXP: 10, level: 1, totalQuestsCompleted: Number(completed), dailyQuestsCompleted: Number(completed), weeklyQuestsCompleted: 0, currentStreak: 1, longestStreak: 3, totalAchievementsUnlocked: Number(achievementUnlock && completed) },
                history: [],
                charts: Object.fromEntries(['xpByDay', 'questsByDay', 'dailyProgress', 'weeklyProgress'].map((key) => [key, [{ period: '2026-06-03', label: '06-03', value: completed ? 1 : 0 }]]))
            });
            throw new Error(`Unexpected request ${url}`);
        },
        Set, Number, Math, Promise, URLSearchParams
    });
    vm.runInContext(script, context, { filename: 'public/script.js' });
    return { context, elements, requestedUrls };
}

test('quest XP animates and one successful reward queues level then achievement celebrations', async () => {
    const { context, elements } = createHarness({
        initialPlayer: { username: 'Tester', level: 5, totalXP: 490, xpProgress: 90, xpForNextLevel: 100, nextLevelAtXP: 500, xpRemaining: 10 },
        resultPlayer: { username: 'Tester', level: 8, totalXP: 790, xpProgress: 90, xpForNextLevel: 100, nextLevelAtXP: 800, xpRemaining: 10 },
        previousLevel: 5,
        earnedXP: 300,
        achievementUnlock: true
    });

    await context.loadDashboard();
    const card = elements['daily-quests'].children[0];
    const button = card.children.at(-1);
    button.card = card;
    await context.completeQuest(12, button);

    assert.equal(button.disabled, true);
    assert.equal(button.textContent, 'COMPLETED');
    assert.equal(card.classList.contains('quest-just-completed'), true);
    assert.equal(elements['total-xp'].textContent, '790 XP');
    assert.equal(elements['xp-fill'].style.width, '90%');
    assert.equal(elements['xp-fill'].classList.contains('xp-energized'), true);
    assert.equal(elements['xp-section'].children.some((child) => child.textContent === '+300 XP'), true);
    assert.equal(elements['celebration-overlay'].hidden, false);
    assert.equal(elements['celebration-title'].textContent, 'LEVEL UP!');
    assert.equal(elements['celebration-detail'].textContent, 'LEVEL 5  →  LEVEL 8');
    assert.equal(elements.achievements.children[0].classList.contains('is-newly-unlocked'), true);

    context.closeCelebration();
    assert.equal(elements['celebration-title'].textContent, 'Rising Star');
    assert.equal(elements['celebration-icon'].textContent, '🚀');
    await context.loadDashboard({ quiet: true, celebrateNewAchievements: true });
    context.closeCelebration();
    assert.equal(elements['celebration-overlay'].hidden, true);
});

test('a reward without a level change does not open the level-up overlay', async () => {
    const { context, elements } = createHarness({
        initialPlayer: { username: 'Tester', level: 1, totalXP: 50, xpProgress: 50, xpForNextLevel: 100, nextLevelAtXP: 100, xpRemaining: 50 },
        resultPlayer: { username: 'Tester', level: 1, totalXP: 70, xpProgress: 70, xpForNextLevel: 100, nextLevelAtXP: 100, xpRemaining: 30 },
        previousLevel: 1,
        earnedXP: 20
    });
    await context.loadDashboard();
    const button = elements['daily-quests'].children[0].children.at(-1);
    button.card = elements['daily-quests'].children[0];
    await context.completeQuest(12, button);
    assert.equal(elements['celebration-overlay'].hidden, true);
    assert.equal(elements['total-xp'].textContent, '70 XP');
});

test('initial dashboard load seeds achievements without replaying old unlocks', async () => {
    const { context, elements } = createHarness({
        initialPlayer: { username: 'Tester', level: 5, totalXP: 500, xpProgress: 0, xpForNextLevel: 100, nextLevelAtXP: 500, xpRemaining: 100 },
        resultPlayer: { username: 'Tester', level: 5, totalXP: 500, xpProgress: 0, xpForNextLevel: 100, nextLevelAtXP: 500, xpRemaining: 100 },
        previousLevel: 5,
        earnedXP: 20,
        achievementUnlock: true,
        initialAchievementUnlocked: true
    });
    await context.loadDashboard();
    assert.equal(elements['celebration-overlay'].hidden, true);
    assert.equal(elements.achievements.children[0].classList.contains('is-newly-unlocked'), false);
});

test('demo page routes all dashboard reads through demo API paths', async () => {
    const { context, elements, requestedUrls } = createHarness({
        initialPlayer: { username: 'Alex', level: 5, totalXP: 450, xpProgress: 50, xpForNextLevel: 100, nextLevelAtXP: 500, xpRemaining: 50 },
        resultPlayer: {},
        earnedXP: 0,
        pathname: '/demo/'
    });
    await context.loadDashboard();
    assert.equal(elements['demo-banner'].hidden, false);
    assert.equal(elements['mode-link'].href, '/');
    assert.equal(elements['mode-link'].textContent, 'Real LifeQuest');
    assert.equal(requestedUrls.length, 5);
    assert.equal(requestedUrls.every((url) => url.startsWith('/api/demo/')), true);
});

test('quest search, custom, category and difficulty filters combine', async () => {
    const { context, elements } = createHarness({
        initialPlayer: { username: 'Tester', level: 1, totalXP: 0, xpProgress: 0, xpForNextLevel: 100, nextLevelAtXP: 100, xpRemaining: 100 },
        resultPlayer: {}, earnedXP: 0
    });
    await context.loadDashboard();
    elements['quest-filter'].value = 'custom';
    elements['category-filter'].value = 'Fitness';
    elements['difficulty-filter'].value = 'Hard';
    elements['quest-search'].value = 'demo';
    context.applyQuestFilters();
    assert.equal(elements['daily-quests'].children.length, 1);
    assert.equal(elements['daily-quests'].children[0].children[0].textContent, 'Demo Quest');
    assert.equal(elements['weekly-quests'].hidden, false);
});

test('custom quest text is rendered as text rather than executable HTML', async () => {
    const unsafeLookingText = '<img src=x onerror=alert(1)>';
    const { context, elements } = createHarness({
        initialPlayer: { username: 'Tester', level: 1, totalXP: 0, xpProgress: 0, xpForNextLevel: 100, nextLevelAtXP: 100, xpRemaining: 100 },
        resultPlayer: {}, earnedXP: 0, questTitle: unsafeLookingText
    });
    await context.loadDashboard();
    const card = elements['daily-quests'].children[0];
    assert.equal(card.children[0].textContent, unsafeLookingText);
    assert.equal(card.children.some((child) => child.tagName === 'img'), false);
});

test('dashboard shows a recoverable network error state', async () => {
    const { context, elements } = createHarness({
        initialPlayer: {}, resultPlayer: {}, earnedXP: 0, networkFailure: true
    });
    await context.loadDashboard();
    assert.match(elements['dashboard-status'].textContent, /Network unavailable/);
    assert.match(elements['daily-quests'].innerHTML, /Unable to load data/);
    assert.match(elements['statistics-grid'].innerHTML, /temporarily unavailable/);
});

