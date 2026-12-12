const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const initializeDatabase = require('../database/initializeDatabase');
const seedDemoData = require('../database/seedDemoData');
const realDatabase = require('../database/database');
const { createQuestRouter } = require('../routes/quests');
const { createPlayerRouter } = require('../routes/player');
const { createStreakRouter } = require('../routes/streaks');
const { createAchievementRouter } = require('../routes/achievements');
const { createStatisticsRouter } = require('../routes/statistics');

function invoke(router, routePath, method = 'get', params = {}) {
    const route = router.stack.find((layer) => layer.route?.path === routePath)?.route;
    assert.ok(route, `Route ${routePath} exists`);
    const handler = route.stack.find((layer) => layer.method === method).handle;
    const response = {
        statusCode: 200,
        body: undefined,
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; }
    };
    handler({ params }, response);
    return response;
}

function realSnapshot(database) {
    return {
        player: database.prepare('SELECT xp, level, current_streak, longest_streak FROM players WHERE id = 1').get(),
        completionCount: database.prepare('SELECT COUNT(*) AS count FROM player_quests WHERE player_id = 1').get().count,
        achievementCount: database.prepare('SELECT COUNT(*) AS count FROM player_achievements WHERE player_id = 1').get().count
    };
}

function createDemoApplication(database) {
    return {
        quests: createQuestRouter({ database, playerId: 1 }),
        player: createPlayerRouter({ database, playerId: 1 }),
        streaks: createStreakRouter({ database, playerId: 1 }),
        achievements: createAchievementRouter({ database, playerId: 1 }),
        statistics: createStatisticsRouter({ database, playerId: 1 })
    };
}

test('demo database provides sample statistics, history, and India-time chart series', (t) => {
    const demoDb = initializeDatabase(':memory:');
    seedDemoData(demoDb);
    t.after(() => demoDb.close());
    const app = createDemoApplication(demoDb);

    const profile = invoke(app.player, '/', 'get').body.player;
    const streaks = invoke(app.streaks, '/', 'get').body;
    const result = invoke(app.statistics, '/', 'get').body;
    assert.equal(profile.username, 'Alex');
    assert.equal(profile.totalXP, 450);
    assert.equal(profile.level, 5);
    assert.equal(streaks.currentStreak, 7);
    assert.equal(streaks.longestStreak, 12);
    assert.equal(result.stats.totalQuestsCompleted, 6);
    assert.equal(result.stats.dailyQuestsCompleted, 2);
    assert.equal(result.stats.weeklyQuestsCompleted, 4);
    assert.equal(result.stats.totalAchievementsUnlocked, 2);
    assert.equal(result.history[0].title, 'Digital Detox');
    assert.equal(result.history[0].xpEarned, 75);
    assert.equal(result.history[0].completedAt.endsWith('Z'), true);
    assert.equal(result.charts.xpByDay.length, 7);
    assert.equal(result.charts.dailyProgress.length, 7);
    assert.equal(result.charts.weeklyProgress.length, 8);
});

test('demo quest completion updates demo stats and leaves the real database unchanged', (t) => {
    const realBefore = realSnapshot(realDatabase);
    const demoDb = initializeDatabase(':memory:');
    seedDemoData(demoDb);
    t.after(() => demoDb.close());
    const app = createDemoApplication(demoDb);
    const demoQuest = demoDb.prepare("SELECT id FROM quests WHERE title = 'Demo Level Surge'").get();

    const completion = invoke(app.quests, '/:id/complete', 'post', { id: String(demoQuest.id) });
    assert.equal(completion.statusCode, 200);
    assert.equal(completion.body.previousLevel, 5);
    assert.equal(completion.body.player.totalXP, 700);
    assert.equal(completion.body.player.level, 8);

    const stats = invoke(app.statistics, '/', 'get').body.stats;
    const achievements = invoke(app.achievements, '/', 'get').body;
    assert.equal(stats.totalXP, 700);
    assert.equal(stats.level, 8);
    assert.equal(stats.weeklyQuestsCompleted, 5);
    assert.equal(stats.totalAchievementsUnlocked, 3);
    assert.equal(achievements.unlockedCount, 3);
    assert.deepEqual(realSnapshot(realDatabase), realBefore);
});

test('demo player and completion history persist when the demo database is reopened', (t) => {
    const tempRoot = path.resolve(os.tmpdir());
    const tempDir = fs.mkdtempSync(path.join(tempRoot, 'lifequest-demo-phase4-'));
    const databasePath = path.join(tempDir, 'lifequest-demo.db');
    let demoDb = initializeDatabase(databasePath);
    seedDemoData(demoDb);
    const app = createDemoApplication(demoDb);
    const demoQuest = demoDb.prepare("SELECT id FROM quests WHERE title = 'Demo Level Surge'").get();
    invoke(app.quests, '/:id/complete', 'post', { id: String(demoQuest.id) });
    demoDb.close();

    try {
        demoDb = initializeDatabase(databasePath);
        seedDemoData(demoDb);
        const persisted = realSnapshot(demoDb);
        assert.equal(persisted.player.xp, 700);
        assert.equal(persisted.player.level, 8);
        assert.equal(persisted.completionCount, 7);
    } finally {
        if (demoDb.open) demoDb.close();
        const resolvedTemp = path.resolve(tempDir);
        assert.ok(resolvedTemp.startsWith(`${tempRoot}${path.sep}`));
        fs.rmSync(resolvedTemp, { recursive: true, force: true });
    }
});
