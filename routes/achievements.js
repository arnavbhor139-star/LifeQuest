
const express = require('express');
const db = require('../database/database');

const PLAYER_ID = 1;

function createAchievementRouter({ database = db, playerId = PLAYER_ID } = {}) {
const router = express.Router();

// GET: Retrieve player achievements
router.get('/', (req, res) => {
    try {
        const player = database.prepare(`
            SELECT xp, level
            FROM players
            WHERE id = ?
        `).get(playerId);

        if (!player) {
            return res.status(404).json({
                message: 'Player not found'
            });
        }

        const achievements = database.prepare(`
            SELECT
                a.id,
                a.title,
                a.description,
                a.xp_requirement,
                a.icon,
                CASE
                    WHEN pa.id IS NOT NULL THEN 1
                    ELSE 0
                END AS unlocked
            FROM achievements a
            LEFT JOIN player_achievements pa
                ON a.id = pa.achievement_id
                AND pa.player_id = ?
            ORDER BY a.xp_requirement ASC
        `).all(playerId);

        // Automatically unlock eligible achievements
        const unlockAchievement = database.prepare(`
            INSERT OR IGNORE INTO player_achievements
            (player_id, achievement_id)
            SELECT ?, id
            FROM achievements
            WHERE xp_requirement <= ?
        `);

        unlockAchievement.run(playerId, player.xp);

        // Retrieve updated achievement status
        const updatedAchievements = database.prepare(`
            SELECT
                a.id,
                a.title,
                a.description,
                a.xp_requirement,
                a.icon,
                CASE
                    WHEN pa.id IS NOT NULL THEN 1
                    ELSE 0
                END AS unlocked
            FROM achievements a
            LEFT JOIN player_achievements pa
                ON a.id = pa.achievement_id
                AND pa.player_id = ?
            ORDER BY a.xp_requirement ASC
        `).all(playerId);

        res.status(200).json({
            message: 'Achievements retrieved successfully!',
            totalAchievements: updatedAchievements.length,
            unlockedCount: updatedAchievements.filter(a => a.unlocked === 1).length,
            achievements: updatedAchievements
        });

    } catch (error) {
        console.error('Achievement error:', error);

        res.status(500).json({
            message: 'Unable to retrieve achievements'
        });
    }
});

return router;
}

module.exports = createAchievementRouter();
module.exports.createAchievementRouter = createAchievementRouter;
