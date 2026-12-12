const DEMO_QUESTS = [
    ['Design Sprint', 'Turn an idea into a small, focused project.', 45, 'Creation', 'Daily'],
    ['Demo Level Surge', 'A presentation challenge with a large XP reward to show multi-level progression.', 250, 'Showcase', 'Weekly']
];

function indiaDate(date) {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(date);
    const fields = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    return `${fields.year}-${fields.month}-${fields.day}`;
}

function shiftDate(date, days) {
    const value = new Date(`${date}T00:00:00.000Z`);
    value.setUTCDate(value.getUTCDate() + days);
    return value.toISOString().slice(0, 10);
}

function utcSqlTimestamp(indiaLocalDate, hour = 12) {
    const localTime = `${indiaLocalDate}T${String(hour).padStart(2, '0')}:00:00+05:30`;
    return new Date(localTime).toISOString().slice(0, 19).replace('T', ' ');
}

function seedDemoData(db) {
    const addQuest = db.prepare(`
        INSERT INTO quests (title, description, xp_reward, category, frequency)
        SELECT ?, ?, ?, ?, ?
        WHERE NOT EXISTS (SELECT 1 FROM quests WHERE title = ?)
    `);
    for (const quest of DEMO_QUESTS) addQuest.run(...quest, quest[0]);

    const existingPlayer = db.prepare('SELECT id FROM players WHERE id = 1').get();
    if (!existingPlayer) {
        db.prepare(`
            INSERT INTO players
                (id, username, email, password, xp, level, current_streak, longest_streak, last_active_date)
            VALUES (1, 'Alex', 'alex-demo@lifequest.local', 'demo-no-login', 450, 5, 7, 12, ?)
        `).run(indiaDate(new Date()));
    }

    const player = db.prepare('SELECT id, xp FROM players WHERE id = 1').get();
    const historyCount = db.prepare('SELECT COUNT(*) AS count FROM player_quests WHERE player_id = 1').get().count;
    if (historyCount === 0 && player.xp === 450) {
        const today = indiaDate(new Date());
        const weekday = new Date(`${today}T00:00:00.000Z`).getUTCDay();
        const mondayOffset = (weekday + 6) % 7;
        const thisMonday = shiftDate(today, -mondayOffset);
        const now = new Date();
        const questIds = Object.fromEntries(
            db.prepare('SELECT id, title FROM quests').all().map((quest) => [quest.title, quest.id])
        );
        const samples = [
            ['Morning Workout', null, 0],
            ['Learn Coding', shiftDate(today, -1), 8],
            ['Digital Detox', null, 1],
            ['Digital Detox', shiftDate(thisMonday, -4), 13],
            ['Plant a Tree', shiftDate(thisMonday, -11), 12],
            ['Learn Something New', shiftDate(thisMonday, -18), 11]
        ];
        const insertCompletion = db.prepare(`
            INSERT INTO player_quests (player_id, quest_id, completed_at, xp_earned)
            SELECT 1, id, ?, xp_reward FROM quests WHERE title = ?
        `);
        db.transaction(() => {
            for (const [title, date, hour] of samples) {
                const completedAt = date
                    ? utcSqlTimestamp(date, hour)
                    : new Date(now.getTime() - (1 - hour) * 60_000).toISOString().slice(0, 19).replace('T', ' ');
                insertCompletion.run(completedAt, title);
            }
        })();
    }

    const playerXP = db.prepare('SELECT xp FROM players WHERE id = 1').get()?.xp ?? 0;
    db.prepare(`
        INSERT OR IGNORE INTO player_achievements (player_id, achievement_id)
        SELECT 1, id FROM achievements WHERE xp_requirement <= ?
    `).run(playerXP);
}

module.exports = seedDemoData;
