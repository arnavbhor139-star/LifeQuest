function seedDevelopmentPlayer(database) {
    const existing = database.prepare('SELECT id FROM players WHERE id = 1').get();
    if (existing) return false;

    database.prepare(`
        INSERT INTO players
            (id, username, email, password, xp, level, current_streak, longest_streak)
        VALUES (1, 'Player', 'player-one@lifequest.local', 'development-no-login', 0, 1, 0, 0)
    `).run();
    return true;
}

module.exports = seedDevelopmentPlayer;
