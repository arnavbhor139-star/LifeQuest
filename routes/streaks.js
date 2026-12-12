
const express = require('express');
const db = require('../database/database');

const PLAYER_ID = 1;
const TIME_ZONE = 'Asia/Kolkata';

function localDate(date) {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(date);
    const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    return `${values.year}-${values.month}-${values.day}`;
}

function shiftDate(date, days) {
    const shifted = new Date(`${date}T00:00:00.000Z`);
    shifted.setUTCDate(shifted.getUTCDate() + days);
    return shifted.toISOString().slice(0, 10);
}

function createStreakRouter({ database = db, playerId = PLAYER_ID, now = () => new Date() } = {}) {
const router = express.Router();

// GET: Retrieve player streak information
router.get('/', (req, res) => {
    try {
        const player = database.prepare(`
            SELECT current_streak, longest_streak, last_active_date
            FROM players
            WHERE id = ?
        `).get(playerId);

        if (!player) {
            return res.status(404).json({
                message: 'Player not found'
            });
        }

        const today = localDate(now());
        const yesterday = shiftDate(today, -1);
        const currentStreak = player.last_active_date === today || player.last_active_date === yesterday
            ? player.current_streak || 0
            : 0;

        res.status(200).json({
            message: 'Streak retrieved successfully!',
            currentStreak,
            longestStreak: player.longest_streak,
            lastActiveDate: player.last_active_date
        });

    } catch (error) {
        console.error('Streak error:', error);

        res.status(500).json({
            message: 'Unable to retrieve streak'
        });
    }
});

return router;
}

module.exports = createStreakRouter();
module.exports.createStreakRouter = createStreakRouter;
module.exports.localDate = localDate;
