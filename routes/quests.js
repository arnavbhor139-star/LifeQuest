const express = require('express');
const db = require('../database/database');

const PLAYER_ID = 1;
const INDIA_TIME_ZONE = 'Asia/Kolkata';
const INDIA_OFFSET_MINUTES = 330;
const CATEGORIES = ['Health', 'Education', 'Fitness', 'Environment', 'Productivity', 'Social', 'Personal Development'];
const DIFFICULTIES = ['Easy', 'Medium', 'Hard', 'Legendary'];
const XP_LIMITS = { Easy: [10, 50], Medium: [20, 100], Hard: [50, 200], Legendary: [100, 500] };

function indiaDate(date) {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: INDIA_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
    const fields = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    return `${fields.year}-${fields.month}-${fields.day}`;
}
function shiftDate(date, days) {
    const shifted = new Date(`${date}T00:00:00.000Z`);
    shifted.setUTCDate(shifted.getUTCDate() + days);
    return shifted.toISOString().slice(0, 10);
}
function utcSqlTimestamp(indiaLocalDate) {
    const ms = Date.parse(`${indiaLocalDate}T00:00:00.000Z`);
    return new Date(ms - INDIA_OFFSET_MINUTES * 60_000).toISOString().slice(0, 19).replace('T', ' ');
}
function periodFor(frequency, now) {
    const today = indiaDate(now);
    const weekday = new Date(`${today}T00:00:00.000Z`).getUTCDay();
    const mondayOffset = (weekday + 6) % 7;
    const weeklyStart = shiftDate(today, -mondayOffset);
    const isDaily = String(frequency).toLowerCase() === 'daily';
    const localStart = isDaily ? today : weeklyStart;
    const localEnd = shiftDate(localStart, isDaily ? 1 : 7);
    return { start: utcSqlTimestamp(localStart), end: utcSqlTimestamp(localEnd), localStart, localEnd };
}
function playerPayload(player) {
    const xpProgress = player.xp % 100;
    return { id: player.id, username: player.username, level: player.level, totalXP: player.xp, xpProgress, xpForNextLevel: 100, nextLevelAtXP: player.level * 100, xpRemaining: 100 - xpProgress };
}
function validateQuest(input, { partial = false, existing = {} } = {}) {
    const normalized = { ...input };
    if (normalized.xpReward !== undefined && normalized.xp_reward === undefined) normalized.xp_reward = normalized.xpReward;
    const data = { ...existing, ...normalized };
    const errors = [];
    const title = typeof data.title === 'string' ? data.title.trim() : '';
    const description = typeof data.description === 'string' ? data.description.trim() : '';
    if ((!partial || normalized.title !== undefined) && (title.length < 3 || title.length > 80)) errors.push('Title must be 3–80 characters');
    if ((!partial || normalized.description !== undefined) && (description.length < 5 || description.length > 500)) errors.push('Description must be 5–500 characters');
    if ((!partial || normalized.category !== undefined) && !CATEGORIES.includes(data.category)) errors.push(`Category must be one of: ${CATEGORIES.join(', ')}`);
    if ((!partial || normalized.difficulty !== undefined) && !DIFFICULTIES.includes(data.difficulty)) errors.push(`Difficulty must be one of: ${DIFFICULTIES.join(', ')}`);
    if ((!partial || normalized.frequency !== undefined) && !['Daily', 'Weekly'].includes(data.frequency)) errors.push('Frequency must be Daily or Weekly');
    const reward = Number(data.xp_reward ?? data.xpReward);
    const limits = XP_LIMITS[data.difficulty];
    if ((!partial || normalized.xpReward !== undefined || normalized.xp_reward !== undefined || normalized.difficulty !== undefined) && (!Number.isInteger(reward) || !limits || reward < limits[0] || reward > limits[1])) {
        errors.push(`XP reward for ${data.difficulty || 'the selected difficulty'} must be a whole number within its allowed range`);
    }
    const deadline = data.deadline === '' || data.deadline == null ? null : data.deadline;
    if ((!partial || normalized.deadline !== undefined) && deadline !== null && (typeof deadline !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(deadline) || Number.isNaN(Date.parse(`${deadline}T00:00:00.000Z`)) || new Date(`${deadline}T00:00:00.000Z`).toISOString().slice(0, 10) !== deadline)) {
        errors.push('Deadline must be a valid date in YYYY-MM-DD format');
    }
    return { errors, value: { title, description, category: data.category, difficulty: data.difficulty, xp_reward: reward, frequency: data.frequency, deadline } };
}
function validId(raw) {
    const id = Number(raw);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function createQuestRouter({ database = db, playerId = PLAYER_ID, now = () => new Date() } = {}) {
    const router = express.Router();

    router.get('/', (req, res) => {
        try {
            const current = now();
            const daily = periodFor('daily', current);
            const weekly = periodFor('weekly', current);
            const today = indiaDate(current);
            const quests = database.prepare(`
                SELECT q.*,
                    CASE WHEN EXISTS (
                        SELECT 1 FROM player_quests pq
                        WHERE pq.player_id = ? AND pq.quest_id = q.id
                        AND ((lower(COALESCE(pq.completion_frequency, q.frequency)) = 'daily' AND pq.completed_at >= ? AND pq.completed_at < ?)
                          OR (lower(COALESCE(pq.completion_frequency, q.frequency)) = 'weekly' AND pq.completed_at >= ? AND pq.completed_at < ?))
                    ) THEN 1 ELSE 0 END AS completed
                FROM quests q
                WHERE q.is_active = 1 AND (q.is_custom = 0 OR q.owner_player_id = ?)
                ORDER BY CASE WHEN lower(q.frequency) = 'daily' THEN 0 ELSE 1 END, q.id
            `).all(playerId, daily.start, daily.end, weekly.start, weekly.end, playerId).map((quest) => {
                const completed = Boolean(quest.completed);
                const locked = quest.deadline && quest.deadline < today;
                const status = completed ? 'COMPLETED' : locked ? 'LOCKED' : 'AVAILABLE';
                return { ...quest, isCustom: Boolean(quest.is_custom), completed, status, period_start: quest.frequency.toLowerCase() === 'daily' ? daily.localStart : weekly.localStart, period_end: quest.frequency.toLowerCase() === 'daily' ? daily.localEnd : weekly.localEnd };
            });
            res.status(200).json({ message: 'Quests retrieved successfully!', quests });
        } catch (error) {
            console.error('Quest retrieval error:', error);
            res.status(500).json({ message: 'Unable to retrieve quests' });
        }
    });

    router.post('/', (req, res) => {
        const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
        const { errors, value } = validateQuest(body);
        if (errors.length) return res.status(400).json({ message: errors[0], errors });
        if (value.deadline && value.deadline < indiaDate(now())) return res.status(400).json({ message: 'Deadline cannot be before today in Asia/Kolkata' });
        try {
            const result = database.prepare(`
                INSERT INTO quests (title, description, xp_reward, category, frequency, owner_player_id, is_custom, difficulty, deadline)
                VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
            `).run(value.title, value.description, value.xp_reward, value.category, value.frequency, playerId, value.difficulty, value.deadline);
            const quest = database.prepare('SELECT * FROM quests WHERE id = ?').get(result.lastInsertRowid);
            return res.status(201).json({ message: 'Custom quest created', quest: { ...quest, isCustom: true, completed: false, status: 'AVAILABLE' } });
        } catch (error) {
            console.error('Quest creation error:', error);
            return res.status(500).json({ message: 'Unable to create quest' });
        }
    });

    router.patch('/:id', (req, res) => {
        const id = validId(req.params.id);
        if (!id) return res.status(400).json({ message: 'Invalid quest ID' });
        try {
            const existing = database.prepare('SELECT * FROM quests WHERE id = ? AND is_active = 1').get(id);
            if (!existing) return res.status(404).json({ message: 'Quest not found' });
            if (!existing.is_custom || existing.owner_player_id !== playerId) return res.status(403).json({ message: 'Predefined quests cannot be edited' });
            const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
            const { errors, value } = validateQuest(body, { partial: true, existing });
            if (errors.length) return res.status(400).json({ message: errors[0], errors });
            if (value.deadline && value.deadline < indiaDate(now())) return res.status(400).json({ message: 'Deadline cannot be before today in Asia/Kolkata' });
            database.prepare(`UPDATE quests SET title=?, description=?, xp_reward=?, category=?, frequency=?, difficulty=?, deadline=? WHERE id=? AND is_custom=1 AND owner_player_id=?`)
                .run(value.title, value.description, value.xp_reward, value.category, value.frequency, value.difficulty, value.deadline, id, playerId);
            return res.status(200).json({ message: 'Custom quest updated', quest: { ...database.prepare('SELECT * FROM quests WHERE id = ?').get(id), isCustom: true } });
        } catch (error) {
            console.error('Quest update error:', error);
            return res.status(500).json({ message: 'Unable to update quest' });
        }
    });

    router.delete('/:id', (req, res) => {
        const id = validId(req.params.id);
        if (!id) return res.status(400).json({ message: 'Invalid quest ID' });
        try {
            const existing = database.prepare('SELECT * FROM quests WHERE id = ? AND is_active = 1').get(id);
            if (!existing) return res.status(404).json({ message: 'Quest not found' });
            if (!existing.is_custom || existing.owner_player_id !== playerId) return res.status(403).json({ message: 'Predefined quests cannot be deleted' });
            database.prepare('UPDATE quests SET is_active = 0 WHERE id = ? AND is_custom = 1 AND owner_player_id = ?').run(id, playerId);
            return res.status(200).json({ message: 'Custom quest archived; completion history was preserved' });
        } catch (error) {
            console.error('Quest deletion error:', error);
            return res.status(500).json({ message: 'Unable to delete quest' });
        }
    });

    router.post('/:id/complete', (req, res) => {
        const questId = validId(req.params.id);
        if (!questId) return res.status(400).json({ message: 'Invalid quest ID' });
        try {
            const quest = database.prepare('SELECT * FROM quests WHERE id = ? AND is_active = 1 AND (is_custom = 0 OR owner_player_id = ?)').get(questId, playerId);
            if (!quest) return res.status(404).json({ message: 'Quest not found' });
            if (!['daily', 'weekly'].includes(String(quest.frequency).toLowerCase())) return res.status(422).json({ message: 'Quest frequency must be Daily or Weekly' });
            const completedAt = now();
            const today = indiaDate(completedAt);
            if (quest.deadline && quest.deadline < today) return res.status(410).json({ message: 'Quest deadline has passed' });
            const period = periodFor(quest.frequency, completedAt);
            const result = database.transaction(() => {
                const player = database.prepare('SELECT id, username, xp, level, current_streak, longest_streak, last_active_date FROM players WHERE id = ?').get(playerId);
                if (!player) return { playerMissing: true };
                const daily = periodFor('Daily', completedAt);
                const weekly = periodFor('Weekly', completedAt);
                const existing = database.prepare(`SELECT id FROM player_quests WHERE player_id=? AND quest_id=? AND ((lower(COALESCE(completion_frequency, ?))='daily' AND completed_at>=? AND completed_at<?) OR (lower(COALESCE(completion_frequency, ?))='weekly' AND completed_at>=? AND completed_at<?)) LIMIT 1`)
                    .get(playerId, questId, quest.frequency, daily.start, daily.end, quest.frequency, weekly.start, weekly.end);
                if (existing) return { alreadyCompleted: true };
                database.prepare(`INSERT INTO player_quests (player_id, quest_id, completed_at, xp_earned, completion_title, completion_category, completion_frequency) VALUES (?, ?, strftime('%Y-%m-%d %H:%M:%S', ?), ?, ?, ?, ?)`)
                    .run(playerId, questId, completedAt.toISOString(), quest.xp_reward, quest.title, quest.category, quest.frequency);
                const yesterday = shiftDate(today, -1);
                let currentStreak = player.current_streak || 0;
                if (player.last_active_date !== today) currentStreak = player.last_active_date === yesterday ? currentStreak + 1 : 1;
                const longestStreak = Math.max(player.longest_streak || 0, currentStreak);
                const totalXP = player.xp + quest.xp_reward;
                const level = Math.floor(totalXP / 100) + 1;
                database.prepare('UPDATE players SET xp=?, level=?, current_streak=?, longest_streak=?, last_active_date=? WHERE id=?').run(totalXP, level, currentStreak, longestStreak, today, playerId);
                database.prepare('INSERT OR IGNORE INTO player_achievements (player_id, achievement_id) SELECT ?, id FROM achievements WHERE xp_requirement <= ?').run(playerId, totalXP);
                return { alreadyCompleted: false, earnedXP: quest.xp_reward, previousLevel: player.level, player: playerPayload({ ...player, xp: totalXP, level }), streak: { currentStreak, longestStreak, lastActiveDate: today }, quest: { id: quest.id, status: 'COMPLETED', periodStart: period.localStart, periodEnd: period.localEnd } };
            })();
            if (result.playerMissing) return res.status(404).json({ message: 'Player not found' });
            if (result.alreadyCompleted) return res.status(409).json({ code: 'QUEST_ALREADY_COMPLETED', message: 'Quest already completed during this period' });
            return res.status(200).json({ message: 'Quest completed successfully!', ...result });
        } catch (error) {
            console.error('Quest completion error:', error);
            return res.status(500).json({ message: 'Unable to complete quest' });
        }
    });
    return router;
}

module.exports = createQuestRouter();
module.exports.createQuestRouter = createQuestRouter;
module.exports.periodFor = periodFor;
module.exports.validateQuest = validateQuest;
module.exports.CATEGORIES = CATEGORIES;
module.exports.DIFFICULTIES = DIFFICULTIES;
module.exports.XP_LIMITS = XP_LIMITS;
