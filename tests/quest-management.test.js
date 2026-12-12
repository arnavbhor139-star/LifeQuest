const test = require('node:test');
const assert = require('node:assert/strict');
const initializeDatabase = require('../database/initializeDatabase');
const seedDemoData = require('../database/seedDemoData');
const { createQuestRouter } = require('../routes/quests');
const { createStatisticsRouter } = require('../routes/statistics');

function fixture() {
    const db = initializeDatabase(':memory:');
    db.prepare(`INSERT INTO players (id, username, email, password, xp, level) VALUES (1,'Tester','tester@local','none',0,1)`).run();
    let instant = new Date('2026-06-03T06:30:00.000Z');
    const fixedNow = () => new Date(instant);
    const quests = createQuestRouter({ database: db, playerId: 1, now: fixedNow });
    const statistics = createStatisticsRouter({ database: db, playerId: 1, now: fixedNow });
    return { db, quests, statistics, setNow(value) { instant = new Date(value); } };
}
function invoke(router, path, method = 'get', { params = {}, body = {} } = {}) {
    const route = router.stack.find((layer) => layer.route?.path === path && layer.route.methods[method])?.route;
    assert.ok(route, `${method.toUpperCase()} ${path} is registered`);
    const handler = route.stack.find((layer) => layer.method === method).handle;
    const response = { statusCode: 200, body: undefined, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
    handler({ params, body }, response);
    return response;
}
const custom = (overrides = {}) => ({
    title: 'Evening Stretch', description: 'Stretch for ten minutes after studying.', category: 'Fitness',
    difficulty: 'Easy', xpReward: 20, frequency: 'Daily', deadline: '2026-06-10', ...overrides
});

test('custom quest create, edit, completion, duplicate protection, delete and personal statistics', (t) => {
    const app = fixture(); t.after(() => app.db.close());
    const created = invoke(app.quests, '/', 'post', { body: custom() });
    assert.equal(created.statusCode, 201);
    const id = created.body.quest.id;
    assert.equal(created.body.quest.isCustom, true);
    assert.equal(invoke(app.quests, '/', 'get').body.quests.some((quest) => quest.id === id), true);

    assert.equal(invoke(app.quests, '/:id', 'patch', { params: { id }, body: { title: 'Updated Evening Stretch', difficulty: 'Medium', xpReward: 50 } }).statusCode, 200);
    const completion = invoke(app.quests, '/:id/complete', 'post', { params: { id } });
    assert.equal(completion.statusCode, 200);
    assert.equal(completion.body.earnedXP, 50);
    assert.equal(completion.body.player.totalXP, 50);
    assert.equal(invoke(app.quests, '/:id/complete', 'post', { params: { id } }).statusCode, 409);
    assert.equal(app.db.prepare('SELECT xp FROM players WHERE id=1').get().xp, 50);

    // A later edit must not rewrite what was earned or what the history called it.
    invoke(app.quests, '/:id', 'patch', { params: { id }, body: { title: 'New Name After Completion', xpReward: 60 } });
    assert.equal(invoke(app.quests, '/:id', 'delete', { params: { id } }).statusCode, 200);
    assert.equal(invoke(app.quests, '/', 'get').body.quests.some((quest) => quest.id === id), false);
    const saved = app.db.prepare('SELECT completion_title, xp_earned FROM player_quests WHERE quest_id=?').get(id);
    assert.equal(saved.completion_title, 'Updated Evening Stretch');
    assert.equal(saved.xp_earned, 50);
    const personal = invoke(app.statistics, '/', 'get').body.stats.customQuestStats;
    assert.deepEqual({ totalCreated: personal.totalCreated, customQuestsCompleted: personal.customQuestsCompleted, xpEarned: personal.xpEarned, mostCompletedCategory: personal.mostCompletedCategory, completionRate: personal.completionRate }, {
        totalCreated: 1, customQuestsCompleted: 1, xpEarned: 50, mostCompletedCategory: 'Fitness', completionRate: 100
    });
});

test('backend rejects invalid quest fields and protects predefined system quests', (t) => {
    const app = fixture(); t.after(() => app.db.close());
    assert.equal(invoke(app.quests, '/', 'post', { body: custom({ title: 'x' }) }).statusCode, 400);
    assert.equal(invoke(app.quests, '/', 'post', { body: custom({ xpReward: 5000 }) }).statusCode, 400);
    assert.equal(invoke(app.quests, '/', 'post', { body: custom({ category: 'Hacking' }) }).statusCode, 400);
    assert.equal(invoke(app.quests, '/', 'post', { body: custom({ difficulty: 'Legendary', xpReward: 50 }) }).statusCode, 400);
    assert.equal(invoke(app.quests, '/', 'post', { body: custom({ deadline: '2026-02-31' }) }).statusCode, 400);
    assert.equal(invoke(app.quests, '/:id', 'patch', { params: { id: 1 }, body: { title: 'Changed system quest' } }).statusCode, 403);
    assert.equal(invoke(app.quests, '/:id', 'delete', { params: { id: 1 } }).statusCode, 403);
    assert.equal(invoke(app.quests, '/', 'get').body.quests.find((quest) => quest.id === 1).title, 'Morning Workout');
});

test('custom quests stay inside the database connection selected for each mode', (t) => {
    const real = fixture();
    const demoDb = initializeDatabase(':memory:'); seedDemoData(demoDb);
    const demo = createQuestRouter({ database: demoDb, playerId: 1, now: () => new Date('2026-06-03T06:30:00.000Z') });
    t.after(() => { real.db.close(); demoDb.close(); });
    const demoCreate = invoke(demo, '/', 'post', { body: custom({ title: 'Demo-only mission' }) });
    assert.equal(demoCreate.statusCode, 201);
    assert.equal(demoDb.prepare("SELECT COUNT(*) n FROM quests WHERE title='Demo-only mission'").get().n, 1);
    assert.equal(real.db.prepare("SELECT COUNT(*) n FROM quests WHERE title='Demo-only mission'").get().n, 0);

    const realCreate = invoke(real.quests, '/', 'post', { body: custom({ title: 'Real-only mission' }) });
    assert.equal(realCreate.statusCode, 201);
    assert.equal(real.db.prepare("SELECT COUNT(*) n FROM quests WHERE title='Real-only mission'").get().n, 1);
    assert.equal(demoDb.prepare("SELECT COUNT(*) n FROM quests WHERE title='Real-only mission'").get().n, 0);
});

test('custom weekly quests lock for the current India week and reopen in the next week', (t) => {
    const app = fixture(); t.after(() => app.db.close());
    const created = invoke(app.quests, '/', 'post', { body: custom({ title: 'Weekly Review', difficulty: 'Hard', xpReward: 100, frequency: 'Weekly', deadline: null }) });
    const id = created.body.quest.id;
    assert.equal(created.statusCode, 201);
    assert.equal(invoke(app.quests, '/:id/complete', 'post', { params: { id } }).statusCode, 200);
    assert.equal(invoke(app.quests, '/:id/complete', 'post', { params: { id } }).statusCode, 409);
    app.setNow('2026-06-07T18:30:00.000Z'); // Monday at midnight in India.
    assert.equal(invoke(app.quests, '/', 'get').body.quests.find((quest) => quest.id === id).status, 'AVAILABLE');
    assert.equal(invoke(app.quests, '/:id/complete', 'post', { params: { id } }).statusCode, 200);
    assert.equal(app.db.prepare('SELECT xp FROM players WHERE id=1').get().xp, 200);
});

