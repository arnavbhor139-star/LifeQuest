const express = require('express');
const db = require('../database/database');

const PLAYER_ID = 1;
const TIME_ZONE = 'Asia/Kolkata';

function localDate(date) {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(date);
    const fields = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    return `${fields.year}-${fields.month}-${fields.day}`;
}

function shiftDate(date, days) {
    const shifted = new Date(`${date}T00:00:00.000Z`);
    shifted.setUTCDate(shifted.getUTCDate() + days);
    return shifted.toISOString().slice(0, 10);
}

function mondayOf(date) {
    const weekday = new Date(`${date}T00:00:00.000Z`).getUTCDay();
    return shiftDate(date, -((weekday + 6) % 7));
}

function seriesWithZeros(dates, values, key, labelFormatter) {
    const byDate = new Map(values.map((item) => [item.period, item]));
    return dates.map((period) => ({
        period,
        label: labelFormatter(period),
        value: byDate.get(period)?.[key] || 0
    }));
}

function createStatisticsRouter({ database = db, playerId = PLAYER_ID, now = () => new Date() } = {}) {
    const router = express.Router();

    router.get('/', (req, res) => {
        try {
            const player = database.prepare(`
                SELECT id, username, xp, level, current_streak, longest_streak, last_active_date
                FROM players WHERE id = ?
            `).get(playerId);
            if (!player) return res.status(404).json({ message: 'Player not found' });
            const today = localDate(now());
            const yesterday = shiftDate(today, -1);
            const currentStreak = player.last_active_date === today || player.last_active_date === yesterday
                ? player.current_streak || 0
                : 0;

            // Keep the achievement count in sync even when this endpoint wins the
            // race against the dashboard's separate achievements request.
            database.prepare(`
                INSERT OR IGNORE INTO player_achievements (player_id, achievement_id)
                SELECT ?, id FROM achievements WHERE xp_requirement <= ?
            `).run(playerId, player.xp);

            const counts = database.prepare(`
                SELECT COUNT(*) AS totalQuestsCompleted,
                    SUM(CASE WHEN lower(COALESCE(pq.completion_frequency, q.frequency)) = 'daily' THEN 1 ELSE 0 END) AS dailyQuestsCompleted,
                    SUM(CASE WHEN lower(COALESCE(pq.completion_frequency, q.frequency)) = 'weekly' THEN 1 ELSE 0 END) AS weeklyQuestsCompleted
                FROM player_quests pq
                JOIN quests q ON q.id = pq.quest_id
                WHERE pq.player_id = ?
            `).get(playerId);
            const unlockedCount = database.prepare(`
                SELECT COUNT(*) AS count FROM player_achievements WHERE player_id = ?
            `).get(playerId).count;

            const customQuestStats = database.prepare(`
                WITH custom_quests AS (
                    SELECT id FROM quests WHERE is_custom = 1 AND owner_player_id = ?
                ), custom_completions AS (
                    SELECT pq.quest_id, COALESCE(pq.xp_earned, q.xp_reward) AS xp,
                        COALESCE(pq.completion_category, q.category) AS category
                    FROM player_quests pq JOIN quests q ON q.id = pq.quest_id
                    WHERE pq.player_id = ? AND q.is_custom = 1 AND q.owner_player_id = ?
                )
                SELECT (SELECT COUNT(*) FROM custom_quests) AS totalCreated,
                    (SELECT COUNT(DISTINCT quest_id) FROM custom_completions) AS customQuestsCompleted,
                    (SELECT COALESCE(SUM(xp), 0) FROM custom_completions) AS xpEarned,
                    (SELECT category FROM custom_completions GROUP BY category ORDER BY COUNT(*) DESC, category LIMIT 1) AS mostCompletedCategory
            `).get(playerId, playerId, playerId);
            customQuestStats.completionRate = customQuestStats.totalCreated
                ? Math.round(customQuestStats.customQuestsCompleted / customQuestStats.totalCreated * 100)
                : 0;

            const history = database.prepare(`
                SELECT pq.id, COALESCE(pq.completion_title, q.title) AS title,
                    COALESCE(pq.completion_category, q.category) AS category,
                    COALESCE(pq.completion_frequency, q.frequency) AS frequency,
                    COALESCE(pq.xp_earned, q.xp_reward) AS xpEarned,
                    replace(pq.completed_at, ' ', 'T') || 'Z' AS completedAt
                FROM player_quests pq
                JOIN quests q ON q.id = pq.quest_id
                WHERE pq.player_id = ?
                ORDER BY pq.completed_at DESC, pq.id DESC
                LIMIT 20
            `).all(playerId);

            const dayPeriods = Array.from({ length: 7 }, (_, index) => shiftDate(today, index - 6));
            const firstDay = dayPeriods[0];
            const dayExpr = "date(datetime(pq.completed_at, '+330 minutes'))";
            const dailyRows = database.prepare(`
                SELECT ${dayExpr} AS period,
                    SUM(COALESCE(pq.xp_earned, q.xp_reward)) AS xp,
                    COUNT(*) AS quests,
                    SUM(CASE WHEN lower(COALESCE(pq.completion_frequency, q.frequency)) = 'daily' THEN 1 ELSE 0 END) AS dailyQuests
                FROM player_quests pq JOIN quests q ON q.id = pq.quest_id
                WHERE pq.player_id = ? AND ${dayExpr} BETWEEN ? AND ?
                GROUP BY period ORDER BY period
            `).all(playerId, firstDay, today);

            const thisMonday = mondayOf(today);
            const weekPeriods = Array.from({ length: 8 }, (_, index) => shiftDate(thisMonday, (index - 7) * 7));
            const firstWeek = weekPeriods[0];
            const weeklyRows = database.prepare(`
                WITH local_records AS (
                    SELECT COALESCE(pq.completion_frequency, q.frequency) AS frequency, COALESCE(pq.xp_earned, q.xp_reward) AS xp,
                        date(datetime(pq.completed_at, '+330 minutes')) AS local_day
                    FROM player_quests pq JOIN quests q ON q.id = pq.quest_id
                    WHERE pq.player_id = ?
                ), weeks AS (
                    SELECT frequency, xp,
                        date(local_day, '-' || ((CAST(strftime('%w', local_day) AS INTEGER) + 6) % 7) || ' days') AS period
                    FROM local_records
                )
                SELECT period, COUNT(*) AS quests,
                    SUM(CASE WHEN lower(frequency) = 'weekly' THEN 1 ELSE 0 END) AS weeklyQuests,
                    SUM(xp) AS xp
                FROM weeks WHERE period BETWEEN ? AND ?
                GROUP BY period ORDER BY period
            `).all(playerId, firstWeek, thisMonday);

            const dayLabel = (period) => period.slice(5);
            const weekLabel = (period) => period.slice(5);
            res.status(200).json({
                message: 'Player statistics retrieved successfully!',
                player: { username: player.username, totalXP: player.xp, level: player.level },
                stats: {
                    totalXP: player.xp,
                    level: player.level,
                    totalQuestsCompleted: counts.totalQuestsCompleted || 0,
                    dailyQuestsCompleted: counts.dailyQuestsCompleted || 0,
                    weeklyQuestsCompleted: counts.weeklyQuestsCompleted || 0,
                    currentStreak,
                    longestStreak: player.longest_streak || 0,
                    totalAchievementsUnlocked: unlockedCount,
                    customQuestStats
                },
                history,
                charts: {
                    xpByDay: seriesWithZeros(dayPeriods, dailyRows, 'xp', dayLabel),
                    questsByDay: seriesWithZeros(dayPeriods, dailyRows, 'quests', dayLabel),
                    dailyProgress: seriesWithZeros(dayPeriods, dailyRows, 'dailyQuests', dayLabel),
                    weeklyProgress: seriesWithZeros(weekPeriods, weeklyRows, 'weeklyQuests', weekLabel)
                }
            });
        } catch (error) {
            console.error('Statistics error:', error);
            res.status(500).json({ message: 'Unable to retrieve player statistics' });
        }
    });

    return router;
}

module.exports = createStatisticsRouter();
module.exports.createStatisticsRouter = createStatisticsRouter;
module.exports.localDate = localDate;
