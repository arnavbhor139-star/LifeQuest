const test = require('node:test');
const assert = require('node:assert/strict');
const initializeDatabase = require('../database/initializeDatabase');
const { createStreakRouter } = require('../routes/streaks');
const { createStatisticsRouter } = require('../routes/statistics');

function call(router) {
    const handler = router.stack.find((layer) => layer.route?.path === '/').route.stack[0].handle;
    const response = { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
    handler({}, response);
    return response;
}

test('streak reads preserve today/yesterday streaks and report missed streaks as zero', (t) => {
    const database = initializeDatabase(':memory:');
    t.after(() => database.close());
    database.prepare(`INSERT INTO players (id,username,email,password,xp,level,current_streak,longest_streak,last_active_date) VALUES (1,'Test','streak@test','none',250,3,4,9,'2026-06-02')`).run();
    const now = () => new Date('2026-06-03T06:30:00.000Z'); // 12:00 in India, June 3.
    let result = call(createStreakRouter({ database, playerId: 1, now }));
    assert.equal(result.body.currentStreak, 4);
    assert.equal(result.body.longestStreak, 9);
    assert.equal(call(createStatisticsRouter({ database, playerId: 1, now })).body.stats.currentStreak, 4);

    database.prepare("UPDATE players SET last_active_date='2026-05-31', current_streak=4 WHERE id=1").run();
    result = call(createStreakRouter({ database, playerId: 1, now }));
    assert.equal(result.body.currentStreak, 0);
    assert.equal(result.body.longestStreak, 9);
    assert.equal(call(createStatisticsRouter({ database, playerId: 1, now })).body.stats.currentStreak, 0);
    assert.equal(database.prepare('SELECT current_streak,longest_streak FROM players WHERE id=1').get().longest_streak, 9);
});
