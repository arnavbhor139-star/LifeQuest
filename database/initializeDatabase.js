const Database = require('better-sqlite3');

function initializeDatabase(filename) {
    const db = new Database(filename);

    db.exec(`
        CREATE TABLE IF NOT EXISTS players (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT NOT NULL,
            email TEXT UNIQUE NOT NULL,
            password TEXT NOT NULL,
            xp INTEGER DEFAULT 0,
            level INTEGER DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS quests (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            description TEXT NOT NULL,
            xp_reward INTEGER NOT NULL,
            category TEXT NOT NULL,
            frequency TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS achievements (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            description TEXT NOT NULL,
            xp_requirement INTEGER NOT NULL,
            icon TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS player_achievements (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            player_id INTEGER NOT NULL,
            achievement_id INTEGER NOT NULL,
            unlocked_at TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (player_id) REFERENCES players(id),
            FOREIGN KEY (achievement_id) REFERENCES achievements(id),
            UNIQUE(player_id, achievement_id)
        );

        CREATE TABLE IF NOT EXISTS player_quests (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            player_id INTEGER NOT NULL,
            quest_id INTEGER NOT NULL,
            completed_at TEXT DEFAULT CURRENT_TIMESTAMP,
            xp_earned INTEGER,
            FOREIGN KEY (player_id) REFERENCES players(id),
            FOREIGN KEY (quest_id) REFERENCES quests(id),
            UNIQUE(player_id, quest_id, completed_at)
        );
    `);

    const playerColumns = new Set(db.prepare('PRAGMA table_info(players)').all().map((column) => column.name));
    for (const [name, definition] of [
        ['current_streak', 'INTEGER DEFAULT 0'],
        ['longest_streak', 'INTEGER DEFAULT 0'],
        ['last_active_date', 'TEXT']
    ]) {
        if (!playerColumns.has(name)) db.exec(`ALTER TABLE players ADD COLUMN ${name} ${definition}`);
    }

    const completionColumns = new Set(db.prepare('PRAGMA table_info(player_quests)').all().map((column) => column.name));
    if (!completionColumns.has('xp_earned')) {
        db.exec('ALTER TABLE player_quests ADD COLUMN xp_earned INTEGER');
    }
    db.exec(`
        UPDATE player_quests
        SET xp_earned = (
            SELECT xp_reward FROM quests WHERE quests.id = player_quests.quest_id
        )
        WHERE xp_earned IS NULL
    `);

    const questColumns = new Set(db.prepare('PRAGMA table_info(quests)').all().map((column) => column.name));
    for (const [name, definition] of [
        ['owner_player_id', 'INTEGER'], ['is_custom', 'INTEGER NOT NULL DEFAULT 0'],
        ['is_active', 'INTEGER NOT NULL DEFAULT 1'], ['difficulty', "TEXT NOT NULL DEFAULT 'Medium'"],
        ['deadline', 'TEXT']
    ]) {
        if (!questColumns.has(name)) db.exec(`ALTER TABLE quests ADD COLUMN ${name} ${definition}`);
    }
    const historyColumns = new Set(db.prepare('PRAGMA table_info(player_quests)').all().map((column) => column.name));
    for (const [name, definition] of [
        ['completion_title', 'TEXT'], ['completion_category', 'TEXT'], ['completion_frequency', 'TEXT']
    ]) {
        if (!historyColumns.has(name)) db.exec(`ALTER TABLE player_quests ADD COLUMN ${name} ${definition}`);
    }
    db.exec(`
        UPDATE player_quests SET
            completion_title = COALESCE(completion_title, (SELECT title FROM quests WHERE id = quest_id)),
            completion_category = COALESCE(completion_category, (SELECT category FROM quests WHERE id = quest_id)),
            completion_frequency = COALESCE(completion_frequency, (SELECT frequency FROM quests WHERE id = quest_id))
        WHERE completion_title IS NULL OR completion_category IS NULL OR completion_frequency IS NULL
    `);

    const achievementCount = db.prepare('SELECT COUNT(*) AS count FROM achievements').get().count;
    if (achievementCount === 0) {
        const insert = db.prepare(`
            INSERT INTO achievements (title, description, xp_requirement, icon)
            VALUES (?, ?, ?, ?)
        `);
        const achievements = [
            ['First Steps', 'Earn your first 50 XP', 50, '🌱'],
            ['Getting Started', 'Earn 100 XP', 100, '⭐'],
            ['Rising Star', 'Earn 500 XP', 500, '🚀'],
            ['Legendary', 'Earn 1000 XP', 1000, '🏆'],
            ['Quest Master', 'Earn 2000 XP', 2000, '👑']
        ];
        db.transaction(() => achievements.forEach((achievement) => insert.run(...achievement)))();
    }

    const questCount = db.prepare('SELECT COUNT(*) AS count FROM quests').get().count;
    if (questCount === 0) {
        const insert = db.prepare(`
            INSERT INTO quests (title, description, xp_reward, category, frequency)
            VALUES (?, ?, ?, ?, ?)
        `);
        const quests = [
            ['Morning Workout', 'Complete 30 minutes of exercise', 50, 'Health', 'Daily'],
            ['Read a Book', 'Read for at least 20 minutes', 30, 'Education', 'Daily'],
            ['Learn Coding', 'Practice programming for 45 minutes', 50, 'Education', 'Daily'],
            ['Drink Water', 'Maintain healthy hydration throughout the day', 20, 'Health', 'Daily'],
            ['Help Someone', 'Perform one helpful act for another person', 30, 'Social', 'Daily'],
            ['Go for a Walk', 'Take a 20-minute walk outdoors', 30, 'Health', 'Daily'],
            ['Clean Your Space', 'Organise your study or work area', 20, 'Lifestyle', 'Daily'],
            ['Plant a Tree', 'Plant or care for a plant', 100, 'Environment', 'Weekly'],
            ['Digital Detox', 'Spend two hours away from entertainment screens', 75, 'Lifestyle', 'Weekly'],
            ['Learn Something New', 'Complete one new learning activity', 100, 'Education', 'Weekly']
        ];
        db.transaction(() => quests.forEach((quest) => insert.run(...quest)))();
    }

    return db;
}

module.exports = initializeDatabase;
