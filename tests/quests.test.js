const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { createQuestRouter } = require('../routes/quests');
const { createPlayerRouter } = require('../routes/player');

function setup(nowValue = '2026-06-03T06:30:00.000Z', startingXP = 90) {
    const database = new Database(':memory:');
    database.exec(`
        CREATE TABLE players (
            id INTEGER PRIMARY KEY, username TEXT, xp INTEGER, level INTEGER,
            current_streak INTEGER DEFAULT 0, longest_streak INTEGER DEFAULT 0,
            last_active_date TEXT
        );
        CREATE TABLE quests (
            id INTEGER PRIMARY KEY, title TEXT, description TEXT, xp_reward INTEGER,
            category TEXT, frequency TEXT, owner_player_id INTEGER, is_custom INTEGER DEFAULT 0,
            is_active INTEGER DEFAULT 1, difficulty TEXT DEFAULT 'Medium', deadline TEXT
        );
        CREATE TABLE player_quests (
            id INTEGER PRIMARY KEY AUTOINCREMENT, player_id INTEGER NOT NULL,
            quest_id INTEGER NOT NULL, completed_at TEXT DEFAULT CURRENT_TIMESTAMP, xp_earned INTEGER,
            completion_title TEXT, completion_category TEXT, completion_frequency TEXT
        );
        CREATE TABLE achievements (id INTEGER PRIMARY KEY, xp_requirement INTEGER NOT NULL);
        CREATE TABLE player_achievements (id INTEGER PRIMARY KEY AUTOINCREMENT, player_id INTEGER, achievement_id INTEGER, UNIQUE(player_id, achievement_id));
        INSERT INTO achievements VALUES (1, 50), (2, 100), (3, 500);
        INSERT INTO quests (id,title,description,xp_reward,category,frequency) VALUES
            (1, 'Daily One', 'First daily', 30, 'Health', 'Daily'),
            (2, 'Daily Two', 'Second daily', 20, 'Learning', 'Daily'),
            (3, 'Weekly One', 'Weekly challenge', 100, 'Focus', 'Weekly');
    `);
    database.prepare('INSERT INTO players (id, username, xp, level) VALUES (1, ?, ?, ?)')
        .run('Tester', startingXP, Math.floor(startingXP / 100) + 1);
    let instant = new Date(nowValue);
    const router = createQuestRouter({ database, playerId: 1, now: () => new Date(instant) });
    const getHandler = router.stack.find((layer) => layer.route?.path === '/').route.stack[0].handle;
    const completeHandler = router.stack.find((layer) => layer.route?.path === '/:id/complete').route.stack[0].handle;
    const profileRouter = createPlayerRouter({ database, playerId: 1 });
    const profileHandler = profileRouter.stack.find((layer) => layer.route?.path === '/').route.stack[0].handle;

    function invoke(handler, params = {}) {
        const response = {
            statusCode: 200,
            body: undefined,
            status(code) { this.statusCode = code; return this; },
            json(body) { this.body = body; return this; }
        };
        handler({ params }, response);
        return response;
    }

    return {
        database,
        setNow(value) { instant = new Date(value); },
        getQuests() { return invoke(getHandler); },
        getProfile() { return invoke(profileHandler); },
        complete(id) { return invoke(completeHandler, { id: String(id) }); }
    };
}

test('daily quests award once, update player totals, and remain completed after retrieval', (t) => {
    const app = setup();
    t.after(() => app.database.close());

    assert.equal(app.getQuests().body.quests.find((quest) => quest.id === 1).status, 'AVAILABLE');
    const first = app.complete(1);
    assert.equal(first.statusCode, 200);
    assert.equal(first.body.earnedXP, 30);
    assert.equal(first.body.player.totalXP, 120);
    assert.equal(first.body.player.level, 2);
    assert.equal(first.body.previousLevel, 1);
    assert.equal(first.body.player.xpProgress, 20);
    assert.equal(first.body.player.xpForNextLevel, 100);
    assert.equal(first.body.player.nextLevelAtXP, 200);
    assert.equal(first.body.streak.currentStreak, 1);
    assert.equal(app.getProfile().body.player.totalXP, 120);
    assert.equal(app.getProfile().body.player.level, 2);
    assert.equal(app.getQuests().body.quests.find((quest) => quest.id === 1).status, 'COMPLETED');

    const duplicate = app.complete(1);
    assert.equal(duplicate.statusCode, 409);
    assert.equal(app.database.prepare('SELECT xp FROM players WHERE id = 1').get().xp, 120);

    assert.equal(app.complete(2).statusCode, 200);
    assert.equal(app.database.prepare('SELECT xp FROM players WHERE id = 1').get().xp, 140);
});

test('completion response distinguishes no level-up from crossing multiple levels', (t) => {
    const ordinary = setup('2026-06-03T06:30:00.000Z', 50);
    t.after(() => ordinary.database.close());
    const noLevel = ordinary.complete(2);
    assert.equal(noLevel.body.previousLevel, 1);
    assert.equal(noLevel.body.player.level, 1);

    const multiLevel = setup('2026-06-03T06:30:00.000Z', 90);
    t.after(() => multiLevel.database.close());
    multiLevel.database.prepare('UPDATE quests SET xp_reward = 350 WHERE id = 1').run();
    const multiple = multiLevel.complete(1);
    assert.equal(multiple.body.previousLevel, 1);
    assert.equal(multiple.body.player.level, 5);
    assert.equal(multiple.body.player.totalXP, 440);
});

test('daily and weekly periods use Asia/Kolkata calendar boundaries', (t) => {
    // 19:00 UTC is already 00:30 the next day in India; this instant is Monday there.
    const app = setup('2026-06-07T19:00:00.000Z');
    t.after(() => app.database.close());

    const daily = app.getQuests().body.quests.find((quest) => quest.id === 1);
    const weekly = app.getQuests().body.quests.find((quest) => quest.id === 3);
    assert.equal(daily.period_start, '2026-06-08');
    assert.equal(weekly.period_start, '2026-06-08');
    assert.equal(app.complete(1).statusCode, 200);
    assert.equal(app.complete(3).statusCode, 200);

    app.setNow('2026-06-08T18:30:00.000Z'); // Tuesday 00:00 India; same Monday-start week.
    assert.equal(app.getQuests().body.quests.find((quest) => quest.id === 1).status, 'AVAILABLE');
    assert.equal(app.getQuests().body.quests.find((quest) => quest.id === 3).status, 'COMPLETED');
    assert.equal(app.complete(3).statusCode, 409);

    app.setNow('2026-06-14T18:30:00.000Z'); // Monday 00:00 India; next weekly period.
    assert.equal(app.getQuests().body.quests.find((quest) => quest.id === 3).status, 'AVAILABLE');
    assert.equal(app.complete(3).statusCode, 200);
});

test('completion validates IDs, missing quests, and reports storage errors safely', (t) => {
    const app = setup();
    t.after(() => app.database.close());

    assert.equal(app.complete('abc').statusCode, 400);
    assert.equal(app.complete(900).statusCode, 404);

    const brokenDb = {
        prepare() { throw new Error('simulated storage failure'); }
    };
    const brokenRouter = createQuestRouter({ database: brokenDb, now: () => new Date('2026-06-03T06:30:00.000Z') });
    const brokenHandler = brokenRouter.stack.find((layer) => layer.route?.path === '/:id/complete').route.stack[0].handle;
    const response = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
    const originalConsoleError = console.error;
    console.error = () => {};
    try {
        brokenHandler({ params: { id: '1' } }, response);
    } finally {
        console.error = originalConsoleError;
    }
    assert.equal(response.statusCode, 500);
    assert.equal(response.body.message, 'Unable to complete quest');
});
