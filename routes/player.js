
const express = require('express');
const db = require('../database/database');

const PLAYER_ID = 1;

function createPlayerRouter({ database = db, playerId = PLAYER_ID } = {}) {
const router = express.Router();

// GET: Retrieve player profile
router.get('/', (req, res) => {
    try {
        const player = database.prepare(`
            SELECT id, username, xp, level
            FROM players
            WHERE id = ?
        `).get(playerId);

        if (!player) {
            return res.status(404).json({
                message: 'Player not found'
            });
        }

        const nextLevelAtXP = player.level * 100;
        const xpForNextLevel = 100;
        const xpProgress = player.xp % 100;

        res.status(200).json({
            message: 'Player profile retrieved successfully!',
            player: {
                id: player.id,
                username: player.username,
                level: player.level,
                totalXP: player.xp,
                xpProgress: xpProgress,
                xpForNextLevel: xpForNextLevel,
                nextLevelAtXP: nextLevelAtXP,
                xpRemaining: 100 - xpProgress
            }
        });

    } catch (error) {
        console.error('Player profile error:', error);

        res.status(500).json({
            message: 'Unable to retrieve player profile'
        });
    }
});

return router;
}

module.exports = createPlayerRouter();
module.exports.createPlayerRouter = createPlayerRouter;
