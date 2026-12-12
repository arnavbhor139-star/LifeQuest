const byId = (id) => document.getElementById(id);
const completingQuests = new Set();
let dashboardQuests = [];
let editingQuestId = null;
const unlockedAchievementIds = new Set();
const celebratedAchievementIds = new Set();
const currentPath = window.location?.pathname || '/';
const demoMode = currentPath === '/demo' || currentPath.startsWith('/demo/');
const apiBase = demoMode ? '/api/demo' : '/api';
const celebrationQueue = [];
let currentPlayerLevel = null;
let achievementBaselineReady = false;
let celebrationOpen = false;
let soundEnabled = false;
let soundContext;

async function api(path, options = {}) {
    const modePath = path.startsWith('/api/') ? `${apiBase}${path.slice(4)}` : path;
    const response = await fetch(modePath, {
        headers: { 'Content-Type': 'application/json', ...options.headers },
        ...options
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || `Request failed (${response.status})`);
    return data;
}

function setStatus(message, kind = '') {
    const status = byId('dashboard-status');
    status.textContent = message;
    status.className = `notice ${kind}`.trim();
}

function setupSound() {
    try {
        soundEnabled = localStorage.getItem('lifequest-sound-enabled') === 'true';
    } catch (error) {
        soundEnabled = false;
    }
    updateSoundButton();
    byId('sound-toggle').addEventListener('click', () => {
        soundEnabled = !soundEnabled;
        try { localStorage.setItem('lifequest-sound-enabled', String(soundEnabled)); } catch (error) { /* Preference remains available for this page. */ }
        updateSoundButton();
        if (soundEnabled) playTones([[740, 0, 0.12]]);
    });
}

function updateSoundButton() {
    const button = byId('sound-toggle');
    button.textContent = soundEnabled ? 'Sound On' : 'Sound Off';
    button.setAttribute('aria-pressed', String(soundEnabled));
    button.setAttribute('aria-label', soundEnabled ? 'Turn sound off' : 'Turn sound on');
}

function playTones(notes) {
    if (!soundEnabled) return;
    try {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) return;
        soundContext ||= new AudioContextClass();
        if (soundContext.state === 'suspended') soundContext.resume();
        const startAt = soundContext.currentTime;
        notes.forEach(([frequency, offset, duration]) => {
            const oscillator = soundContext.createOscillator();
            const gain = soundContext.createGain();
            oscillator.type = 'sine';
            oscillator.frequency.setValueAtTime(frequency, startAt + offset);
            gain.gain.setValueAtTime(0.0001, startAt + offset);
            gain.gain.exponentialRampToValueAtTime(0.09, startAt + offset + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.0001, startAt + offset + duration);
            oscillator.connect(gain);
            gain.connect(soundContext.destination);
            oscillator.start(startAt + offset);
            oscillator.stop(startAt + offset + duration + 0.02);
        });
    } catch (error) {
        console.warn('Sound playback is unavailable:', error);
    }
}

function renderQuests(quests, targetId) {
    const target = byId(targetId);
    const selectedFrequency = byId('quest-filter').value;
    const query = byId('quest-search').value.trim().toLocaleLowerCase();
    const category = byId('category-filter').value;
    const difficulty = byId('difficulty-filter').value;
    const items = quests.filter((quest) => {
        const daily = quest.frequency.toLowerCase() === 'daily';
        const frequencyMatch = selectedFrequency === 'all' || selectedFrequency === 'custom'
            || selectedFrequency === 'completed' || selectedFrequency === 'available'
            || (selectedFrequency === 'daily' && daily) || (selectedFrequency === 'weekly' && !daily);
        const statusMatch = selectedFrequency === 'completed' ? quest.status === 'COMPLETED'
            : selectedFrequency === 'available' ? quest.status === 'AVAILABLE' : true;
        return (targetId === 'daily-quests' ? daily : !daily) && frequencyMatch && statusMatch
            && (selectedFrequency !== 'custom' || quest.isCustom)
            && (category === 'all' || quest.category === category)
            && (difficulty === 'all' || quest.difficulty === difficulty)
            && (!query || `${quest.title} ${quest.description}`.toLocaleLowerCase().includes(query));
    });
    if (!items.length) {
        target.innerHTML = '<p class="empty-state">No quests in this category yet.</p>';
        return;
    }
    target.replaceChildren(...items.map((quest) => {
        const card = document.createElement('article');
        card.className = `quest-card${quest.completed ? ' is-complete' : ''}`;
        card.dataset.status = quest.status || (quest.completed ? 'COMPLETED' : 'AVAILABLE');
        card.dataset.questId = quest.id;
        const title = document.createElement('h4');
        title.textContent = quest.title;
        const description = document.createElement('p');
        description.textContent = quest.description;
        const meta = document.createElement('div');
        meta.className = 'quest-meta';
        const frequency = document.createElement('span');
        frequency.className = 'quest-frequency';
        frequency.textContent = quest.frequency;
        const categoryBadge = document.createElement('span');
        categoryBadge.className = `category-badge category-${slug(quest.category)}`;
        categoryBadge.textContent = `${categoryIcon(quest.category)} ${quest.category}`;
        const reward = document.createElement('strong');
        reward.textContent = `+${quest.xp_reward} XP`;
        meta.append(frequency, categoryBadge, reward);
        const badges = document.createElement('div');
        badges.className = 'quest-badges';
        const difficulty = document.createElement('span');
        difficulty.className = `difficulty-badge difficulty-${slug(quest.difficulty || 'Medium')}`;
        const rarity = { Easy: 'Common', Medium: 'Uncommon', Hard: 'Rare', Legendary: 'Legendary' }[quest.difficulty || 'Medium'];
        difficulty.textContent = `${quest.difficulty || 'Medium'} · ${rarity}`;
        badges.append(difficulty);
        if (quest.isCustom) {
            const custom = document.createElement('span'); custom.className = 'custom-badge'; custom.textContent = 'CUSTOM'; badges.append(custom);
        }
        if (quest.deadline) { const due = document.createElement('span'); due.className = 'deadline-badge'; due.textContent = `Due ${quest.deadline}`; badges.append(due); }
        const status = document.createElement('span');
        status.className = 'status-badge';
        status.textContent = quest.status === 'LOCKED' ? 'LOCKED' : quest.status === 'COMPLETED' ? 'COMPLETED' : 'AVAILABLE';
        badges.append(status);
        const button = document.createElement('button');
        button.className = 'complete-button';
        button.type = 'button';
        button.disabled = quest.status !== 'AVAILABLE';
        button.textContent = quest.status === 'COMPLETED' ? 'COMPLETED' : quest.status === 'LOCKED' ? 'DEADLINE PASSED' : 'Complete Quest';
        button.addEventListener('click', () => completeQuest(quest.id, button));
        card.append(title, description, badges, meta);
        if (quest.isCustom) {
            const actions = document.createElement('div'); actions.className = 'custom-quest-actions';
            const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'text-action'; edit.textContent = 'Edit'; edit.addEventListener('click', () => openQuestModal(quest));
            const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'text-action danger-action'; remove.textContent = 'Delete'; remove.addEventListener('click', () => deleteQuest(quest.id, remove));
            actions.append(edit, remove); card.append(actions);
        }
        card.append(button);
        return card;
    }));
}

function slug(value) { return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, ''); }
function categoryIcon(category) {
    return { Health: '✚', Education: '⌘', Fitness: '⚡', Environment: '❋', Productivity: '◈', Social: '✦', 'Personal Development': '⬆' }[category] || '✧';
}

function renderAchievements(achievements, newlyUnlocked = new Set()) {
    const container = byId('achievements');
    if (!achievements.length) {
        container.innerHTML = '<p class="empty-state">Your achievements will appear here.</p>';
        return;
    }
    container.replaceChildren(...achievements.map((achievement) => {
        const card = document.createElement('article');
        card.className = `achievement-card${achievement.unlocked ? ' is-unlocked' : ''}${newlyUnlocked.has(achievement.id) ? ' is-newly-unlocked' : ''}`;
        card.dataset.achievementId = achievement.id;
        const icon = document.createElement('span');
        icon.className = 'achievement-icon';
        icon.textContent = achievement.icon;
        const body = document.createElement('div');
        const title = document.createElement('h4');
        title.textContent = achievement.title;
        const description = document.createElement('p');
        description.textContent = achievement.unlocked ? achievement.description : `${achievement.xp_requirement} XP required`;
        body.append(title, description);
        card.append(icon, body);
        return card;
    }));
}

function updatePlayer(player, { animate = false } = {}) {
    currentPlayerLevel = player.level;
    const xpRemaining = Number.isFinite(player.xpRemaining) ? player.xpRemaining : 100 - player.xpProgress;
    const nextLevelAtXP = Number.isFinite(player.nextLevelAtXP) ? player.nextLevelAtXP : player.level * 100;
    byId('username').textContent = player.username;
    byId('player-level').textContent = `Level ${player.level}`;
    byId('xp-text').textContent = `${player.xpProgress} / 100 XP`;
    byId('xp-detail').textContent = `${xpRemaining} XP remaining · Next level at ${nextLevelAtXP} total XP`;
    const fill = byId('xp-fill');
    fill.parentElement.setAttribute('aria-valuenow', String(player.xpProgress));
    fill.style.width = `${Math.min(100, player.xpProgress)}%`;
    byId('total-xp').textContent = `${player.totalXP} XP`;
    if (animate) {
        fill.classList.remove('xp-energized');
        void fill.offsetWidth;
        fill.classList.add('xp-energized');
    }
}

function updateStreak(streakData) {
    byId('current-streak').textContent = `${streakData.currentStreak} ${streakData.currentStreak === 1 ? 'Day' : 'Days'}`;
    byId('longest-streak').textContent = `${streakData.longestStreak} ${streakData.longestStreak === 1 ? 'Day' : 'Days'}`;
}

function showXpReward(amount) {
    const reward = document.createElement('span');
    reward.className = 'xp-reward-float';
    reward.setAttribute('aria-label', `Earned ${amount} XP`);
    reward.textContent = `+${amount} XP`;
    byId('xp-section').append(reward);
    reward.addEventListener('animationend', () => reward.remove(), { once: true });
}

function updateQuestCard(button) {
    const card = button.closest('.quest-card');
    card.classList.add('is-complete', 'quest-just-completed');
    card.dataset.status = 'COMPLETED';
    button.disabled = true;
    button.textContent = 'COMPLETED';
}

function renderStatistics(stats) {
    const entries = [
        ['Total XP earned', `${stats.totalXP} XP`],
        ['Current level', `Level ${stats.level}`],
        ['Quests completed', stats.totalQuestsCompleted],
        ['Daily quests completed', stats.dailyQuestsCompleted],
        ['Weekly quests completed', stats.weeklyQuestsCompleted],
        ['Current streak', `${stats.currentStreak} days`],
        ['Longest streak', `${stats.longestStreak} days`],
        ['Achievements unlocked', stats.totalAchievementsUnlocked]
    ];
    byId('statistics-grid').replaceChildren(...entries.map(([label, value]) => {
        const card = document.createElement('article');
        card.className = 'statistic-card';
        const heading = document.createElement('h3');
        heading.textContent = label;
        const number = document.createElement('p');
        number.textContent = String(value);
        card.append(heading, number);
        return card;
    }));
}

function renderPersonalQuestStats(stats = {}) {
    const entries = [
        ['Custom quests created', stats.totalCreated ?? 0],
        ['Custom quests completed', stats.customQuestsCompleted ?? 0],
        ['Most completed category', stats.mostCompletedCategory || '—'],
        ['Custom XP earned', `${stats.xpEarned ?? 0} XP`],
        ['Completion rate', `${stats.completionRate ?? 0}%`]
    ];
    byId('personal-quest-stats').replaceChildren(...entries.map(([label, value]) => {
        const card = document.createElement('article'); card.className = 'statistic-card personal-stat-card';
        const heading = document.createElement('h3'); heading.textContent = label;
        const number = document.createElement('p'); number.textContent = String(value);
        card.append(heading, number); return card;
    }));
}

function svgElement(name, attributes = {}) {
    const element = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
    return element;
}

function renderBarChart(containerId, series, description, accent = '#35e7ff') {
    const container = byId(containerId);
    if (!series?.length) {
        container.textContent = 'No chart data available.';
        return;
    }
    const width = 640;
    const height = 230;
    const margin = { top: 16, right: 16, bottom: 38, left: 40 };
    const plotWidth = width - margin.left - margin.right;
    const plotHeight = height - margin.top - margin.bottom;
    const maximum = Math.max(1, ...series.map((point) => Number(point.value) || 0));
    const svg = svgElement('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': description, preserveAspectRatio: 'xMidYMid meet' });
    const title = svgElement('title');
    title.textContent = description;
    svg.append(title);

    for (let tick = 0; tick <= 3; tick += 1) {
        const value = Math.round(maximum * tick / 3);
        const y = margin.top + plotHeight - (plotHeight * tick / 3);
        svg.append(svgElement('line', { x1: margin.left, y1: y, x2: width - margin.right, y2: y, class: 'chart-gridline' }));
        const axis = svgElement('text', { x: margin.left - 8, y: y + 4, 'text-anchor': 'end', class: 'chart-axis-label' });
        axis.textContent = String(value);
        svg.append(axis);
    }

    const slotWidth = plotWidth / series.length;
    const barWidth = Math.min(34, slotWidth * 0.58);
    series.forEach((point, index) => {
        const value = Math.max(0, Number(point.value) || 0);
        const barHeight = value ? Math.max(2, plotHeight * value / maximum) : 0;
        const x = margin.left + index * slotWidth + (slotWidth - barWidth) / 2;
        const y = margin.top + plotHeight - barHeight;
        const bar = svgElement('rect', { x, y, width: barWidth, height: barHeight, rx: 5, fill: accent, class: 'chart-bar' });
        const tooltip = svgElement('title');
        tooltip.textContent = `${point.label}: ${value}`;
        bar.append(tooltip);
        svg.append(bar);
        const label = svgElement('text', { x: margin.left + index * slotWidth + slotWidth / 2, y: height - 12, 'text-anchor': 'middle', class: 'chart-axis-label' });
        label.textContent = point.label;
        svg.append(label);
    });
    container.replaceChildren(svg);
}

function renderCharts(charts) {
    renderBarChart('chart-xp', charts.xpByDay, 'XP earned per day over the last seven India calendar days', '#35e7ff');
    renderBarChart('chart-activity', charts.questsByDay, 'Quest completions per day over the last seven India calendar days', '#a78bfa');
    renderBarChart('chart-daily', charts.dailyProgress, 'Daily quest completions per day over the last seven India calendar days', '#60e6a8');
    renderBarChart('chart-weekly', charts.weeklyProgress, 'Weekly quest completions by Monday-start week', '#f2c66d');
}

function renderHistory(history) {
    const list = byId('progress-history');
    if (!history.length) {
        list.replaceChildren(Object.assign(document.createElement('li'), { className: 'empty-state', textContent: 'No quest completions yet. Your activity will appear here.' }));
        return;
    }
    list.replaceChildren(...history.map((activity) => {
        const item = document.createElement('li');
        item.className = 'history-item';
        const main = document.createElement('div');
        main.className = 'history-main';
        const title = document.createElement('h3');
        title.textContent = activity.title;
        const detail = document.createElement('p');
        const date = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(activity.completedAt));
        detail.textContent = `${activity.frequency} · ${activity.category} · ${date} IST`;
        main.append(title, detail);
        const reward = document.createElement('strong');
        reward.className = 'history-reward';
        reward.textContent = `+${activity.xpEarned} XP`;
        item.append(main, reward);
        return item;
    }));
}

async function loadDashboard({ quiet = false, celebrateNewAchievements = false } = {}) {
    byId('demo-banner').hidden = !demoMode;
    const modeLink = byId('mode-link');
    modeLink.href = demoMode ? '/' : '/demo/';
    modeLink.textContent = demoMode ? 'Real LifeQuest' : 'Try Demo';
    if (!quiet) setStatus('Loading your profile and quests…', 'loading');
    try {
        const [profileData, questData, streakData, achievementData, statisticsData] = await Promise.all([
            api('/api/player'), api('/api/quests'), api('/api/streaks'), api('/api/achievements'), api('/api/statistics')
        ]);
        updatePlayer(profileData.player);
        updateStreak(streakData);
        dashboardQuests = questData.quests;
        renderQuests(questData.quests, 'daily-quests');
        renderQuests(questData.quests, 'weekly-quests');
        renderStatistics(statisticsData.stats);
        renderPersonalQuestStats(statisticsData.stats.customQuestStats);
        renderCharts(statisticsData.charts);
        renderHistory(statisticsData.history);

        const newlyUnlocked = new Set();
        if (achievementBaselineReady && celebrateNewAchievements) {
            for (const achievement of achievementData.achievements) {
                if (achievement.unlocked && !unlockedAchievementIds.has(achievement.id) && !celebratedAchievementIds.has(achievement.id)) {
                    newlyUnlocked.add(achievement.id);
                    celebratedAchievementIds.add(achievement.id);
                }
            }
        }
        renderAchievements(achievementData.achievements, newlyUnlocked);
        for (const achievement of achievementData.achievements) {
            if (achievement.unlocked) unlockedAchievementIds.add(achievement.id);
        }
        if (!achievementBaselineReady) achievementBaselineReady = true;

        for (const achievement of achievementData.achievements) {
            if (newlyUnlocked.has(achievement.id)) {
                queueCelebration({ type: 'achievement', achievement });
            }
        }
        if (!quiet) setStatus(demoMode
            ? 'Demo ready · Progress is saved in the separate demo database.'
            : 'All systems online · Progress saved to your LifeQuest profile.', 'success');
    } catch (error) {
        console.error('Dashboard loading failed:', error);
        setStatus(quiet
            ? 'Quest saved, but some dashboard data could not refresh. Reload to retry.'
            : `${error.message}. Check that the LifeQuest server is running, then reload.`, 'error');
        ['daily-quests', 'weekly-quests', 'achievements'].forEach((id) => {
            byId(id).innerHTML = '<p class="empty-state">Unable to load data. Please try again.</p>';
        });
        byId('statistics-grid').innerHTML = '<p class="empty-state">Statistics are temporarily unavailable.</p>';
        byId('personal-quest-stats').innerHTML = '<p class="empty-state">Custom quest statistics are temporarily unavailable.</p>';
        byId('progress-history').innerHTML = '<li class="empty-state">Progress history is temporarily unavailable.</li>';
        ['chart-xp', 'chart-activity', 'chart-daily', 'chart-weekly'].forEach((id) => {
            byId(id).textContent = 'Chart data is temporarily unavailable.';
        });
    }
}

const difficultyRewards = { Easy: { value: 20, min: 10, max: 50 }, Medium: { value: 50, min: 20, max: 100 }, Hard: { value: 100, min: 50, max: 200 }, Legendary: { value: 200, min: 100, max: 500 } };
function updateRewardLimits(preserveValue = false) {
    const difficulty = byId('quest-difficulty').value;
    const reward = document.querySelector('#quest-form [name="xpReward"]');
    const config = difficultyRewards[difficulty];
    reward.min = String(config.min); reward.max = String(config.max);
    byId('xp-range-hint').textContent = `Suggested: ${config.value} XP · allowed ${config.min}–${config.max}`;
    if (!preserveValue || !reward.value || Number(reward.value) < config.min || Number(reward.value) > config.max) reward.value = String(config.value);
}
function openQuestModal(quest = null) {
    editingQuestId = quest?.id ?? null;
    const form = byId('quest-form'); form.reset();
    byId('quest-modal-title').textContent = quest ? 'Edit Custom Quest' : 'Create a Quest';
    byId('quest-save').textContent = quest ? 'Save Changes' : 'Create Quest';
    const formValues = quest ? { title: quest.title, description: quest.description, category: quest.category, difficulty: quest.difficulty || 'Medium', xpReward: quest.xp_reward, frequency: quest.frequency, deadline: quest.deadline || '' } : { difficulty: 'Medium' };
    for (const [key, value] of Object.entries(formValues)) if (form.elements.namedItem(key)) form.elements.namedItem(key).value = value;
    updateRewardLimits(Boolean(quest));
    const deadlineField = form.elements.namedItem('deadline');
    const todayParts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const today = Object.fromEntries(todayParts.map(({ type, value }) => [type, value]));
    deadlineField.min = `${today.year}-${today.month}-${today.day}`;
    byId('quest-form-error').hidden = true;
    byId('quest-modal').hidden = false;
    document.body.classList.add('modal-open');
    form.elements.namedItem('title').focus();
}
function closeQuestModal() {
    byId('quest-modal').hidden = true;
    document.body.classList.remove('modal-open');
    editingQuestId = null;
}
async function saveQuest(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = byId('quest-save'); const error = byId('quest-form-error');
    const payload = Object.fromEntries(new FormData(form).entries());
    payload.xpReward = Number(payload.xpReward);
    if (!payload.deadline) payload.deadline = null;
    submit.disabled = true; submit.textContent = editingQuestId ? 'Saving…' : 'Creating…'; error.hidden = true;
    try {
        const path = editingQuestId ? `/api/quests/${editingQuestId}` : '/api/quests';
        await api(path, { method: editingQuestId ? 'PATCH' : 'POST', body: JSON.stringify(payload) });
        closeQuestModal();
        setStatus(editingQuestId ? 'Custom quest updated.' : 'Custom quest created and added to your board.', 'success');
        await loadDashboard({ quiet: true });
    } catch (requestError) {
        error.textContent = requestError.message || 'Unable to save quest.'; error.hidden = false;
    } finally {
        submit.disabled = false; submit.textContent = editingQuestId ? 'Save Changes' : 'Create Quest';
    }
}
async function deleteQuest(id, button) {
    if (!window.confirm('Delete this custom quest? Its completion history will stay in your progress record.')) return;
    button.disabled = true;
    try {
        await api(`/api/quests/${id}`, { method: 'DELETE' });
        setStatus('Custom quest deleted. Its history has been preserved.', 'success');
        await loadDashboard({ quiet: true });
    } catch (error) {
        setStatus(error.message, 'error'); button.disabled = false;
    }
}
function applyQuestFilters() {
    renderQuests(dashboardQuests, 'daily-quests');
    renderQuests(dashboardQuests, 'weekly-quests');
    const filter = byId('quest-filter').value;
    byId('daily-heading').hidden = filter === 'weekly';
    byId('daily-quests').hidden = filter === 'weekly';
    byId('weekly-heading').hidden = filter === 'daily';
    byId('weekly-quests').hidden = filter === 'daily';
}

function makeParticles() {
    const container = byId('celebration-particles');
    container.replaceChildren();
    for (let index = 0; index < 26; index += 1) {
        const particle = document.createElement('i');
        particle.style.setProperty('--particle-x', `${Math.random() * 100}%`);
        particle.style.setProperty('--particle-delay', `${Math.random() * 0.8}s`);
        particle.style.setProperty('--particle-duration', `${1.5 + Math.random() * 1.5}s`);
        container.append(particle);
    }
}

function queueCelebration(celebration) {
    celebrationQueue.push(celebration);
    showNextCelebration();
}

function showNextCelebration() {
    if (celebrationOpen || celebrationQueue.length === 0) return;
    const celebration = celebrationQueue.shift();
    const overlay = byId('celebration-overlay');
    const panel = overlay.querySelector('.celebration-panel');
    panel.classList.toggle('achievement-mode', celebration.type === 'achievement');
    if (celebration.type === 'level') {
        byId('celebration-eyebrow').textContent = 'PLAYER LEVEL INCREASED';
        byId('celebration-title').textContent = 'LEVEL UP!';
        byId('celebration-icon').textContent = '⬆';
        byId('celebration-detail').textContent = `LEVEL ${celebration.previousLevel}  →  LEVEL ${celebration.newLevel}`;
        const gained = celebration.newLevel - celebration.previousLevel;
        byId('celebration-copy').textContent = gained > 1
            ? `You gained ${gained} levels in one quest. Your journey continues!`
            : 'Your journey continues. Keep growing!';
        playTones([[520, 0, 0.16], [660, 0.12, 0.16], [880, 0.24, 0.32]]);
    } else {
        const { achievement } = celebration;
        byId('celebration-eyebrow').textContent = 'NEW ACHIEVEMENT';
        byId('celebration-title').textContent = achievement.title;
        byId('celebration-icon').textContent = achievement.icon;
        byId('celebration-detail').textContent = achievement.description;
        byId('celebration-copy').textContent = 'A new milestone added to your legend.';
        playTones([[620, 0, 0.13], [780, 0.11, 0.13], [980, 0.22, 0.26]]);
    }
    makeParticles();
    overlay.hidden = false;
    celebrationOpen = true;
    byId('celebration-continue').focus();
}

function closeCelebration() {
    if (!celebrationOpen) return;
    byId('celebration-overlay').hidden = true;
    celebrationOpen = false;
    showNextCelebration();
}

async function completeQuest(questId, button) {
    if (completingQuests.has(questId) || button.disabled) return;
    completingQuests.add(questId);
    button.disabled = true;
    button.textContent = 'Saving…';
    try {
        const result = await api(`/api/quests/${questId}/complete`, { method: 'POST' });
        if (!Number.isFinite(result.earnedXP) || !result.player || !result.streak || result.quest?.status !== 'COMPLETED') {
            throw new Error('The server returned an incomplete completion response');
        }
        const previousLevel = Number.isFinite(result.previousLevel) ? result.previousLevel : currentPlayerLevel;
        updateQuestCard(button);
        updatePlayer(result.player, { animate: true });
        updateStreak(result.streak);
        showXpReward(result.earnedXP);
        playTones([[460, 0, 0.09], [720, 0.08, 0.18]]);
        setStatus(`Quest complete! +${result.earnedXP} XP earned.`, 'success');
        if (Number.isFinite(previousLevel) && result.player.level > previousLevel) {
            queueCelebration({ type: 'level', previousLevel, newLevel: result.player.level });
        }
        await loadDashboard({ quiet: true, celebrateNewAchievements: true });
    } catch (error) {
        setStatus(error.message, 'error');
        button.disabled = false;
        button.textContent = 'Complete Quest';
        await loadDashboard({ quiet: true });
    } finally {
        completingQuests.delete(questId);
    }
}

document.addEventListener('DOMContentLoaded', () => {
    setupSound();
    byId('create-quest-button').addEventListener('click', () => openQuestModal());
    byId('quest-modal-close').addEventListener('click', closeQuestModal);
    byId('quest-cancel').addEventListener('click', closeQuestModal);
    byId('quest-form').addEventListener('submit', saveQuest);
    byId('quest-difficulty').addEventListener('change', () => updateRewardLimits(true));
    byId('quest-modal').addEventListener('click', (event) => { if (event.target === byId('quest-modal')) closeQuestModal(); });
    ['quest-search', 'quest-filter', 'category-filter', 'difficulty-filter'].forEach((id) => byId(id).addEventListener(id === 'quest-search' ? 'input' : 'change', applyQuestFilters));
    byId('celebration-continue').addEventListener('click', closeCelebration);
    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && celebrationOpen) closeCelebration();
        else if (event.key === 'Escape' && !byId('quest-modal').hidden) closeQuestModal();
    });
    loadDashboard();
});
